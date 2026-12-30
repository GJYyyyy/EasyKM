const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut, screen, dialog, autoUpdater, shell, clipboard } = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { createEasyKM } = require('./main/initEasyKM')
const { createBaseScripts } = require('./main/baseScript')
const { createSettings } = require('./main/settings')
const { parseHotkey, HOTKEY_HELP } = require('./main/hotkey')
const { createCustomScripts } = require('./main/customScripts')
const { createRecorder, RECORDING_MODES, filterClipboardCommands } = require('./main/recorder')
const { createLogServer } = require('./main/logServer')
const { createCommandDialog } = require('./main/commandDialog')
const { createControlServer } = require('./main/controlServer')
const { createControlHandler } = require('./main/controlHandler')
const cli = require('./main/cli')
const { launchProgram, isProgramRunning } = require('./main/launchProgram')
const { isAdmin } = require('./main/adminStatus')
const singleInstance = require('./main/singleInstance')
const { startInstallerWatcher } = require('./main/installerWatcher')
const { createUpdater } = require('./main/updater')
const installLocation = require('./main/installLocation')
const { createBackendManager } = require('./main/backendPolicy')
const feedback = require('./main/feedback')

// 测试/调试隔离：在 Electron 读取 userData 之前改写到指定目录，避免测试实例触碰
// 正式脚本与设置；正常启动不设置该环境变量，行为保持不变。
// 隔离模式下单实例互斥只在隔离目录内生效，不会关闭机器上正在运行的正式实例。
const userDataIsolated = !!(process.env.EASYKM_USER_DATA_DIR && String(process.env.EASYKM_USER_DATA_DIR).trim());
if (userDataIsolated) {
    try {
        const dir = path.resolve(String(process.env.EASYKM_USER_DATA_DIR).trim());
        fs.mkdirSync(dir, { recursive: true });
        app.setPath('userData', dir);
    } catch (err) {
        console.error('[easykm] apply EASYKM_USER_DATA_DIR failed:', err.message || err);
    }
}

// 判断是否是 Squirrel 安装器的启动事件，如果是，则退出应用程序
if (require('electron-squirrel-startup')) {
    app.quit();
} else if (cli.isCliInvocation(process.argv)) {
    // CLI 模式：不创建窗口/托盘/热键/引擎，只执行命令并退出。
    // （需要操作运行中实例的命令由 cli.js 通过本机控制接口转发。）
    // CLI 进程自身不需要 Chromium 持久化数据：把自身 userData 指向进程级临时目录，
    // 避免触碰正式实例的 userData（缓存/文件锁），并发 CLI 也不再互相争用；
    // 默认目标 userData 仍按原值交给 runCliMain，隔离/正式目录语义不变。
    const cliDefaultUserData = app.getPath('userData');
    let cliRuntimeDir = '';
    try {
        const os = require('node:os');
        cliRuntimeDir = path.join(os.tmpdir(), `EasyKM-cli-${process.pid}`);
        fs.mkdirSync(cliRuntimeDir, { recursive: true });
        app.setPath('userData', cliRuntimeDir);
    } catch (_) { cliRuntimeDir = ''; }
    app.whenReady().then(async () => {
        let code = 1;
        try {
            code = await cli.runCliMain(process.argv, { userDataDir: cliDefaultUserData });
        } catch (err) {
            try {
                process.stdout.write(JSON.stringify({ ok: false, error: (err && err.message) || String(err) }, null, 2) + '\n');
            } catch (_) { /* ignore */ }
            code = 1;
        }
        try { if (cliRuntimeDir) fs.rmSync(cliRuntimeDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        app.exit(Number.isInteger(code) ? code : 1);
    });
} else {
    Menu.setApplicationMenu(null); // 隐藏菜单栏

    const logServer = createLogServer();
    const controlServer = createControlServer();
    const easykm = createEasyKM({ onLog: (entry) => logServer.push(entry) });
    const settings = createSettings();
    const customScripts = createCustomScripts({ getConfiguredDir: () => settings.get().scriptsDir });
    // 应用内更新（仅 Squirrel 安装版）：状态变化推送给设置页并刷新托盘菜单。
    const updater = createUpdater({
        app,
        autoUpdater,
        shell,
        // Squirrel 首次安装完成后的首次启动会短暂锁住文件，此时检查更新会失败，
        // 因此该次启动不做自动检查；用户仍可在设置页手动检查。
        autoCheck: !process.argv.includes('--squirrel-firstrun'),
        onStateChange: (state) => {
            broadcast('update:state', state);
            refreshTrayMenu();
        },
        onBeforeInstall: () => prepareForQuit(),
    });
    // 启动时清掉上次异常退出可能遗留的临时图片（被脚本引用的图片已随脚本保存到脚本图片目录）。
    customScripts.cleanupTempImages();
    const recorder = createRecorder();
    // 登录启动项带 --hidden 参数启动时静默驻留托盘，不显示主窗口也不弹启动提示。
    const AUTOSTART_HIDDEN_ARG = '--hidden';
    const launchedHidden = process.argv.includes(AUTOSTART_HIDDEN_ARG);
    let recordingActive = false;
    let recordingPending = null;
    let recordingModalActive = false;
    let lastScriptResult = null;
    let isQuitting = false;
    let quitReason = '';
    let instanceLockPath = null;
    let stopShutdownListener = null;
    let stopInstallerWatcher = null;
    let startupNoticeDelivered = false;
    easykm.onNativeEvent('record', (event) => recorder.push(event));
    // gbil 硬件插拔事件：脚本运行中一般忽略（结束后统一对账），
    // 例外是 gbil 后端运行中硬件被拔出时暂停脚本并询问是否切到 Win32 继续。
    easykm.onNativeEvent('hardware', (event) => {
        backendManager.handleHardwareEvent(event);
    });

    // 统一退出清理入口：正常退出、安装更新重启以及开始安装器检测退出时都会走这里。
    // 必须在 autoUpdater.quitAndInstall() 之前调用（该调用会直接关闭窗口，
    // 不一定先触发 before-quit，而且主窗口的 close 事件需要 isQuitting 放行）。
    let shutdownPrepared = false;
    function prepareForQuit() {
        if (shutdownPrepared) return;
        shutdownPrepared = true;
        isQuitting = true; // 让窗口 close 事件放行，窗口正常销毁
        updater.stop();
        customScripts.stopWatch();
        if (stopInstallerWatcher) {
            stopInstallerWatcher();
            stopInstallerWatcher = null;
        }
        if (stopShutdownListener) {
            stopShutdownListener();
            stopShutdownListener = null;
        }
        scripts.stopCurrent('silent');
        if (recordingActive) {
            recorder.cancel();
            easykm.invokeNative('stopRecording').catch(() => {});
        }
        easykm.shutdownNative();
        // 退出时清空仍为临时的图片目录（被脚本引用并保存的图片已在脚本图片目录）。
        customScripts.cleanupTempImages();
        controlServer.stop().catch(() => {});
        logServer.stop().catch(() => {});
    }

    // 统一退出入口：托盘退出、其它实例请求退出、检测到安装程序时都走这里，
    // 触发 before-quit 完成脚本停止、按键释放与 native 关闭。
    function requestAppQuit(reason) {
        if (isQuitting) return;
        isQuitting = true;
        quitReason = reason || '';
        console.log(`[app] quitting: ${quitReason || 'quit'}`);
        app.quit();
    }

    // 轮询其它新版本实例写入的优雅退出请求（跨管理员/普通权限也能通过文件生效）。
    function startShutdownRequestListener() {
        const userDataDir = app.getPath('userData');
        let handledSig = '';
        const timer = setInterval(() => {
            if (isQuitting) return;
            const req = singleInstance.readShutdownRequest(userDataDir);
            if (!req || !Array.isArray(req.targets) || !req.targets.includes(process.pid)) return;
            const sig = `${req.ts}:${req.requesterPid}`;
            if (handledSig === sig) return;
            handledSig = sig;
            singleInstance.clearShutdownRequest(userDataDir);
            requestAppQuit('shutdown-request');
        }, 250);
        if (typeof timer.unref === 'function') timer.unref();
        stopShutdownListener = () => clearInterval(timer);
    }

    // 主进程 → 渲染层的统一广播入口
    function broadcast(channel, payload) {
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send(channel, payload);
        }
    }

    // 脚本交互只属于主窗口。设置窗口需要同步运行态和设置，但不应该
    // 显示脚本命令弹窗、结束提示或“没有选中脚本”之类的运行提示。
    function broadcastToMainWindow(channel, payload) {
        const win = mainWindow;
        if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    }

    function hideMainWindowForScript() {
        if (settings.get().hideWindowOnRun) hideMainWindow();
    }

    function currentInstallInfo() {
        return installLocation.detectInstallInfo({ app });
    }

    function currentSettingsPayload() {
        return {
            ok: true,
            settings: settings.get(),
            hotkeys: { ...hotkeys },
            backend: easykm.getBackendInfo(),
            scriptRunning: scripts.isRunning(),
            hotkeyOptions: {
                modifiers: settings.HOTKEY_MODIFIERS,
                keys: settings.HOTKEY_KEYS,
                help: settings.HOTKEY_HELP,
            },
            isAdmin: isAdmin(),
            isPackaged: app.isPackaged,
            scriptsDir: customScripts.getDirInfo(),
            installLocation: currentInstallInfo(),
            logUrls: logServer.urls(),
        };
    }

    async function getSettingsPayload() {
        try { await easykm.waitForReady(3000); } catch (_) { /* 使用当前已知信息 */ }
        return currentSettingsPayload();
    }

    // 反馈表单只附带非敏感诊断信息；脚本内容、文件路径、日志一律不采集。
    function currentFeedbackDiagnostics() {
        const s = settings.get();
        const info = easykm.getBackendInfo() || {};
        const install = currentInstallInfo();
        const installType = !app.isPackaged
            ? 'dev'
            : (install && install.isSquirrel ? 'install' : 'portable');
        return feedback.buildDiagnostics({
            appVersion: app.getVersion(),
            os: `Windows ${os.release()} (${process.arch})`,
            installType,
            backend: info.backend,
            hardware: !!info.hardware,
            backendPreference: s.backend,
            ocrEngine: s.ocrEngine,
            imageMatchEngine: s.imageMatchEngine,
        });
    }

    function openFeedbackDialog() {
        if (isQuitting) return;
        showMainWindow();
        const win = mainWindow;
        if (!win || win.isDestroyed()) return;
        const send = () => {
            if (!win.isDestroyed()) win.webContents.send('feedback:open');
        };
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
        else send();
    }

    function buildFeedbackFromForm(form) {
        return feedback.buildFeedbackIssue(form || {}, {
            appVersion: app.getVersion(),
            diagnosticsText: currentFeedbackDiagnostics(),
        });
    }

    // 本地控制接口的运行时快照（CLI app status / doctor 使用）。
    function getRuntimeState() {
        return {
            recording: {
                active: !!recordingActive,
                pending: !!recordingPending,
                modalActive: !!recordingModalActive,
            },
            window: {
                main: !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
                settings: !!(settingsWindow && !settingsWindow.isDestroyed() && settingsWindow.isVisible()),
                picker: !!(colorPickerWindow && !colorPickerWindow.isDestroyed() && colorPickerWindow.isVisible()),
            },
            hotkeys: { ...hotkeys },
            lastRun: lastScriptResult,
        };
    }

    function getControlPort() {
        try { return controlServer.getState().port || 0; } catch (_) { return 0; }
    }

    // 控制接口改动脚本/选择后通知渲染层刷新（与页面内操作保持同一份界面状态）。
    function broadcastScriptsChanged() {
        broadcast('scripts:changed', {});
    }

    // 监听脚本目录内 JSON 文件的外部修改（非应用自身保存）：实时刷新界面，损坏时上报。
    function startScriptsFileWatcher() {
        customScripts.startWatch((changes) => {
            if (!changes || !changes.length) return;
            broadcast('scripts:external-changed', { changes });
        });
    }

    function broadcastSelectionChanged(selected) {
        broadcast('selection:changed', {
            selected: selected === undefined ? scripts.getSelectedScript() : selected,
        });
    }

    function broadcastSettingsChanged() {
        broadcast('settings:changed', {
            settings: settings.get(),
            hotkeys: { ...hotkeys },
            backend: easykm.getBackendInfo(),
            scriptRunning: scripts.isRunning(),
            isAdmin: isAdmin(),
            isPackaged: app.isPackaged,
            scriptsDir: customScripts.getDirInfo(),
            installLocation: currentInstallInfo(),
            logUrls: logServer.urls(),
        });
    }

    // 脚本弹窗命令：执行到 showInfo/showConfirm/showInput 时显示窗口并等待渲染层响应。
    const commandDialog = createCommandDialog({
        broadcast: broadcastToMainWindow,
        showWindow: () => showMainWindow(),
        hideWindow: () => {
            if (settings.get().hideWindowOnRun && scripts.isRunning()) hideMainWindow();
        },
    });

    // 脚本运行态变化要广播给渲染层：设置页在脚本运行时表单只读。
    const scripts = createBaseScripts(easykm, (running) => {
        broadcast('script-running-changed', running);
        refreshTrayMenu();
        // 脚本运行中不调整后端；结束后延迟对账，必要时降级或提示切换 gbil。
        backendManager.notifyRunningChanged(running);
    }, customScripts, {
        getMaxRuntimeMs: () => {
            const hours = Number(settings.get().maxRuntimeHours);
            return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 3600 * 1000) : 0;
        },
        getOcrEngine: () => settings.get().ocrEngine,
        getImageMatchEngine: () => settings.get().imageMatchEngine,
        requestDialog: commandDialog.request,
        cancelDialog: commandDialog.cancelAll,
        launchProgram,
        isProgramRunning,
        onCountdownChanged: (payload) => {
            if (payload) {
                showMainWindow();
                broadcastToMainWindow('script:countdown', payload);
                return;
            }
            broadcastToMainWindow('script:countdown', null);
            if (scripts.isRunning()) hideMainWindowForScript();
        },
        onFinished: (status, error) => {
            lastScriptResult = {
                status,
                error: String(error || ''),
                finishedAt: Date.now(),
            };
            if (!mainWindow || mainWindow.isDestroyed()) return;
            if (!mainWindow.isVisible()) showMainWindow();
            mainWindow.webContents.send('script:finished', {
                status,
                message: String(error || ''),
            });
        },
    });

    // gbil 硬件插拔 / 脚本结束后的后端协调（只在脚本之外切换后端）。
    const backendManager = createBackendManager({
        easykm,
        settings,
        isScriptRunning: () => scripts.isRunning(),
        broadcastSettingsChanged: () => broadcastSettingsChanged(),
        promptSwitch: (payload) => {
            // 只提示主窗口（设置窗口不承载脚本结束类弹窗）。
            showMainWindow();
            broadcastToMainWindow('backend:switch-prompt', payload);
        },
        // 脚本以 gbil 运行中硬件被拔出：暂停脚本并弹窗询问是否切到 Win32 继续。
        promptGbilLost: (payload) => {
            showMainWindow();
            broadcastToMainWindow('backend:gbil-lost-prompt', payload);
        },
        cancelGbilLostPrompt: () => {
            broadcastToMainWindow('backend:gbil-lost-cancelled');
        },
        pauseScript: () => scripts.pauseCurrent(),
        resumeScript: () => scripts.resumeCurrent(),
        stopScript: () => scripts.stopCurrent('stopped'),
        stopScriptWithError: (error) => scripts.stopCurrent('error', error),
    });

    // 没有选中脚本时尝试启动：通知渲染层给出可见提示
    function notifyStartRejected() {
        broadcastToMainWindow('start-rejected', '没有脚本被选中！');
    }

    // 页面按钮、全局快捷键和托盘菜单共用同一套启停逻辑，避免三处行为分叉。
    function startSelectedScript() {
        if (recordingActive || recordingPending) return { started: false, reason: 'recording' };
        const ret = scripts.startSelected();
        // 有启动等待时由倒计时回调负责显示窗口，并在等待结束后按设置隐藏。
        if (ret && ret.started && Number(ret.delayMs) === 0) hideMainWindowForScript();
        if (ret && ret.started === false && ret.reason === 'no script selected') {
            notifyStartRejected();
        }
        return ret;
    }

    function stopCurrentScript() {
        return scripts.stopCurrent();
    }

    // 基础脚本 IPC
    ipcMain.handle('setSelectedScript', async (_event, kind) => {
        try {
            const result = scripts.setSelectedScript(kind);
            refreshTrayMenu();
            return { ok: true, ...result };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 只保存参数不启动：页面参数变化时调用，使按钮启动与快捷键启动使用同一份配置
    ipcMain.handle('configureScript', async (_event, kind, params) => {
        try {
            return { ok: true, ...scripts.configureScript(kind, params) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 页面按钮：与启动/停止快捷键走完全相同的后台逻辑
    ipcMain.handle('startSelected', async () => {
        try {
            const ret = startSelectedScript();
            return { ok: true, ...ret };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('stopCurrent', async () => ({
        ok: true,
        stopped: stopCurrentScript(),
    }));

    // 脚本弹窗响应：渲染层确定/取消后在这里唤醒等待中的命令。
    ipcMain.handle('command-dialog:respond', async (_event, id, payload) => {
        try {
            return { ok: true, ...commandDialog.respond(String(id || ''), payload || {}) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // ── 手动取色窗口 IPC ────────────────────────────────
    // 坐标与颜色在同一次采样里读取，保证指向同一时刻的同一像素。
    // 坐标走 native getmousex/getmousey，与 getpixel 的坐标系统一（不混用 Electron 的 DPI 虚拟化坐标）。
    // 截屏由设置页配置的全局快捷键驱动，不再依赖鼠标按键轮询。
    ipcMain.handle('picker:sample', async () => {
        try {
            const [x, y] = await Promise.all([
                easykm.invokeNative('getmousex'),
                easykm.invokeNative('getmousey'),
            ]);
            // 实时态同时带上当前目标窗口信息（基点随窗口移动实时更新）。
            let windowInfo = null;
            let windowError = '';
            if (pickerTargetHwnd) {
                const info = await getPickerWindowInfo(pickerTargetHwnd);
                if (info && info.ok !== false) {
                    windowInfo = pickerWindowPayload(info);
                } else {
                    windowError = (info && info.error) || '目标窗口不存在或已关闭';
                }
            }
            const raw = await easykm.getPixelColor(x, y);
            if (raw && raw.ok === false) {
                return { ok: false, error: raw.error || '取色失败', x, y, window: windowInfo, windowError };
            }
            const color = raw && typeof raw.r === 'number'
                ? { r: raw.r, g: raw.g, b: raw.b, a: Number.isInteger(raw.a) ? raw.a : 255 }
                : null;
            if (!color) return { ok: false, error: '取色结果格式异常', x, y, window: windowInfo, windowError };
            return { ok: true, x, y, color, window: windowInfo, windowError };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    });

    // 目标窗口：列表 / 查询 / 选择 / 控制（原生窗口枚举与控制能力）。
    ipcMain.handle('picker:listWindows', async () => {
        try {
            const raw = await easykm.invokeNative('listwindows');
            if (raw && raw.ok === false) return { ok: false, error: raw.error || '获取窗口列表失败' };
            return { ok: true, windows: Array.isArray(raw && raw.windows) ? raw.windows : [] };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    });

    ipcMain.handle('picker:windowInfo', async () => {
        if (!pickerTargetHwnd) return { ok: true, window: null };
        const info = await getPickerWindowInfo(pickerTargetHwnd);
        if (!info || info.ok === false) {
            return { ok: false, error: (info && info.error) || '目标窗口不存在或已关闭', window: null };
        }
        return { ok: true, window: pickerWindowPayload(info) };
    });

    ipcMain.handle('picker:setTarget', async (_event, hwnd) => {
        const next = Number(hwnd) || 0;
        const changed = next !== pickerTargetHwnd;
        pickerTargetHwnd = next;
        // 切换目标后旧快照与新目标不一致，退出截屏态回到实时取色。
        if (changed) await releasePickerCapture(true);
        if (!next) return { ok: true, window: null };
        const info = await getPickerWindowInfo(next);
        if (!info || info.ok === false) {
            pickerTargetHwnd = 0;
            return { ok: false, error: (info && info.error) || '目标窗口不存在或已关闭', window: null };
        }
        return { ok: true, window: pickerWindowPayload(info) };
    });

    ipcMain.handle('picker:windowAction', async (_event, action, payload) => {
        const target = Number(payload && payload.hwnd) || pickerTargetHwnd;
        return await windowActionForHwnd(target, action, payload);
    });

    // 窗口控制：取色页与本地控制接口共用。target 为 0 时回退到取色窗口当前目标。
    async function windowActionForHwnd(hwnd, action, payload = {}) {
        const target = Number(hwnd) || pickerTargetHwnd;
        if (!target) return { ok: false, error: '未选择目标窗口' };
        try {
            let ret = null;
            if (action === 'activate') {
                ret = await easykm.invokeNative('windowactivate', { hwnd: target });
            } else if (action === 'move') {
                ret = await easykm.invokeNative('windowmove', {
                    hwnd: target,
                    x: Math.round(Number(payload && payload.x) || 0),
                    y: Math.round(Number(payload && payload.y) || 0),
                });
            } else if (action === 'minimize' || action === 'maximize' || action === 'restore') {
                ret = await easykm.invokeNative('windowstate', { hwnd: target, state: action });
            } else if (action === 'close') {
                ret = await easykm.invokeNative('windowclose', { hwnd: target });
            } else {
                return { ok: false, error: '不支持的窗口操作' };
            }
            if (ret && ret.ok === false) return { ok: false, error: ret.error || '窗口操作失败' };
            return { ...(ret || {}), ok: true };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    ipcMain.handle('picker:open', async () => {
        showColorPickerWindow();
        return { ok: true };
    });

    // 未截屏时整体视图的占位区域需要按真实屏幕比例撑开，避免打开窗口时
    // 下方大片空白、截屏后布局再跳动。优先用 native 的物理像素虚拟桌面尺寸
    // （与截屏位图同一坐标系）；失败时回退到 Electron 的 DIP 显示信息。
    async function getScreenInfo() {
        try {
            const nativeInfo = await easykm.invokeNative('getvirtualscreen');
            if (
                nativeInfo &&
                nativeInfo.ok !== false &&
                nativeInfo.width > 0 &&
                nativeInfo.height > 0
            ) {
                return {
                    ok: true,
                    width: nativeInfo.width,
                    height: nativeInfo.height,
                    originX: nativeInfo.originX || 0,
                    originY: nativeInfo.originY || 0,
                };
            }
        } catch (err) {
            console.error('[picker] getvirtualscreen failed:', err.message || err);
        }
        try {
            const displays = screen.getAllDisplays();
            if (!displays.length) return { ok: false, error: '未检测到显示器' };
            const left = Math.min(...displays.map((d) => d.bounds.x));
            const top = Math.min(...displays.map((d) => d.bounds.y));
            const right = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width));
            const bottom = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height));
            return { ok: true, width: right - left, height: bottom - top };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    ipcMain.handle('picker:screenInfo', async () => await getScreenInfo());

    // 截屏：每次调用都重新抓一次全屏到内存，不保留上一次的快照。
    ipcMain.handle('picker:capture', async () => {
        await capturePickerScreen();
        return { ok: true };
    });
    // 取区域取图片：把当前定格截屏中指定区域（物理像素、含两端点）裁成 PNG 存入临时图片目录，
    // 返回图片对象文件名（如 img_xxx.png）；脚本保存时被引用到的临时图片会自动移入脚本图片目录。
    ipcMain.handle('picker:saveRegionImage', async (_event, payload) => {
        try {
            const p = payload && typeof payload === 'object' ? payload : {};
            const nums = [p.x1, p.y1, p.x2, p.y2].map((value) => Number(value));
            if (nums.some((value) => !Number.isInteger(value))) {
                return { ok: false, error: '区域坐标必须是整数' };
            }
            const region = {
                x1: Math.min(nums[0], nums[2]),
                y1: Math.min(nums[1], nums[3]),
                x2: Math.max(nums[0], nums[2]),
                y2: Math.max(nums[1], nums[3]),
            };
            if (!pickerCaptured || !pickerSnapshot) {
                return { ok: false, error: '请先截屏后再取区域图片' };
            }
            if (region.x1 < pickerSnapshot.originX || region.y1 < pickerSnapshot.originY
                || region.x2 >= pickerSnapshot.originX + pickerSnapshot.width
                || region.y2 >= pickerSnapshot.originY + pickerSnapshot.height) {
                return { ok: false, error: '区域超出当前截屏画面范围' };
            }
            if (typeof customScripts.allocateTempImagePath !== 'function') {
                return { ok: false, error: '临时图片目录不可用' };
            }
            const alloc = customScripts.allocateTempImagePath();
            const ret = await easykm.invokeNative('frozenregiontopng', { ...region, file: alloc.path });
            if (ret && ret.ok === false) {
                try { if (fs.existsSync(alloc.path)) fs.unlinkSync(alloc.path); } catch (_) { /* ignore */ }
                return { ok: false, error: ret.error || '区域截图保存失败' };
            }
            return {
                ok: true,
                name: alloc.name,
                imageObject: { imgName: alloc.name },
                imageObjectText: JSON.stringify({ imgName: alloc.name }),
            };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    });
    // 截屏态下移动虚拟准星（不移动真实鼠标，避免触发 hover）。
    // 方向键由取色窗口自身 keydown 触发（失焦即失效），这里只负责执行移动。
    ipcMain.handle('picker:nudge', async (_event, dx, dy) => {
        pickerNudgeAction(Number(dx) || 0, Number(dy) || 0);
        return { ok: true };
    });
    // 点击整体视图直接把准星定位到对应屏幕坐标。
    ipcMain.handle('picker:moveTo', async (_event, x, y) => {
        pickerMoveTo(Number(x), Number(y));
        return { ok: true };
    });

    // ── 自定义脚本 IPC ──────────────────────────────────
    ipcMain.handle('customScripts:list', () => ({
        ok: true,
        scripts: customScripts.list(),
    }));

    ipcMain.handle('customScripts:create', async (_event, name) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能新增脚本' };
        try {
            return { ok: true, script: customScripts.create(name) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('customScripts:update', async (_event, id, patch) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能修改脚本' };
        try {
            return { ok: true, script: customScripts.update(id, patch || {}) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('customScripts:remove', async (_event, id) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能删除脚本' };
        try {
            return { ok: true, ...customScripts.remove(id) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 命令/条件编辑器：当前脚本可用图片对象（已保存图片 + 仍为临时的图片）。
    ipcMain.handle('customScripts:list-images', async (_event, id) => {
        try {
            return { ok: true, images: customScripts.listImagesForEditor(String(id || '')) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 命令摘要中图片对象悬停预览：解析图片文件并返回 data URL。
    ipcMain.handle('customScripts:read-image', async (_event, id, name) => {
        try {
            return customScripts.readImageForPreview(String(id || ''), String(name || ''));
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // ── 脚本导入 / 导出 ──────────────────────────────────
    function dialogWindowFor(event) {
        return BrowserWindow.fromWebContents(event.sender) || mainWindow || null;
    }

    function ensureFileExtension(filePath, ext) {
        return filePath.toLowerCase().endsWith(ext) ? filePath : `${filePath}${ext}`;
    }

    function exportTimestamp(date = new Date()) {
        const pad = (value) => String(value).padStart(2, '0');
        return [
            date.getFullYear(),
            pad(date.getMonth() + 1),
            pad(date.getDate()),
            '-',
            pad(date.getHours()),
            pad(date.getMinutes()),
            pad(date.getSeconds()),
        ].join('');
    }

    ipcMain.handle('scripts:export-selected', async (event, ids) => {
        try {
            if (!Array.isArray(ids) || !ids.length) return { ok: false, error: '请选择要导出的脚本' };
            const uniqueIds = [];
            const seen = new Set();
            for (const id of ids) {
                if (typeof id !== 'string' || !id || seen.has(id)) continue;
                seen.add(id);
                uniqueIds.push(id);
            }
            if (!uniqueIds.length) return { ok: false, error: '请选择要导出的脚本' };
            const targets = [];
            for (const id of uniqueIds) {
                const record = customScripts.get(id);
                if (!record) return { ok: false, error: '所选脚本不存在，请刷新脚本列表后重试' };
                targets.push(record);
            }
            const multiple = targets.length > 1;
            const win = dialogWindowFor(event);
            // 单个脚本与多选导出统一使用 zip（含脚本图片文件夹）。
            const options = multiple
                ? {
                    title: '导出所选脚本',
                    defaultPath: path.join(app.getPath('documents'), `EasyKM-scripts-${exportTimestamp()}.zip`),
                    filters: [{ name: 'EasyKM 备份 (*.zip)', extensions: ['zip'] }],
                }
                : {
                    title: '导出脚本',
                    defaultPath: path.join(app.getPath('documents'), `${targets[0].name}.zip`),
                    filters: [{ name: 'EasyKM 脚本 (*.zip)', extensions: ['zip'] }],
                };
            const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
            if (result.canceled || !result.filePath) return { ok: true, canceled: true };
            const filePath = ensureFileExtension(result.filePath, '.zip');
            const exported = customScripts.exportScriptsToZip(uniqueIds, filePath);
            return { ok: true, ...exported, count: uniqueIds.length };
        } catch (err) {
            return { ok: false, error: `导出脚本失败：${err.message || err}` };
        }
    });

    ipcMain.handle('scripts:pick-import', async (event) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能导入脚本' };
        try {
            const win = dialogWindowFor(event);
            const options = {
                title: '导入脚本',
                properties: ['openFile', 'multiSelections'],
                filters: [{ name: 'EasyKM 脚本或备份', extensions: ['json', 'zip'] }],
            };
            const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
            if (result.canceled || !result.filePaths?.length) return { ok: true, canceled: true };
            return customScripts.prepareImport(result.filePaths);
        } catch (err) {
            return { ok: false, error: `导入脚本失败：${err.message || err}` };
        }
    });

    ipcMain.handle('scripts:import-paths', async (_event, paths) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能导入脚本' };
        return customScripts.prepareImport(paths);
    });

    ipcMain.handle('scripts:commit-import', async (_event, importId, decision) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能导入脚本' };
        return customScripts.commitImport(importId, decision);
    });

    // 非管理员启动提示只在主窗口首次加载时消费一次（每次进程启动提示一次）。
    // 随系统登录静默启动（--hidden）时不弹提示，避免后台启动时打扰用户。
    // 开发模式不弹提示：默认保持 VSCode/终端赋予的权限，避免提权重启导致调试器断链。
    ipcMain.handle('app:startup-notice', async () => {
        if (startupNoticeDelivered) return { ok: true, notAdmin: false };
        startupNoticeDelivered = true;
        if (launchedHidden || !app.isPackaged) return { ok: true, notAdmin: false };
        return { ok: true, notAdmin: !isAdmin() };
    });

    // 以管理员模式重启：UAC 通过后新实例会通过单实例协调接管并关闭当前实例；
    // 取消 UAC 或启动失败时当前实例继续运行，由渲染层提示失败原因。
    async function restartAsAdmin() {
        if (!app.isPackaged) return { ok: false, error: '开发模式不支持以管理员模式重启' };
        if (isAdmin()) return { ok: true, alreadyAdmin: true };
        const ok = singleInstance.launchElevatedInstance({
            isPackaged: app.isPackaged,
            appRoot: app.getAppPath(),
        });
        if (!ok) return { ok: false, error: '已取消管理员授权，或无法以管理员模式启动' };
        return { ok: true };
    }

    ipcMain.handle('app:restart-as-admin', async () => await restartAsAdmin());

    // ── 应用内更新 ────────────────────────────────────────
    function installUpdate() {
        const st = updater.getState();
        if (!st.supported) {
            return { ok: false, error: '当前版本不支持应用内更新', state: st };
        }
        if (st.status !== 'downloaded') {
            return { ok: false, error: '更新尚未下载完成', state: st };
        }
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中，请先停止脚本再重启更新', state: st };
        }
        if (recordingActive || recordingPending) {
            return { ok: false, error: '录制中，请先停止录制再重启更新', state: st };
        }
        return updater.install();
    }

    ipcMain.handle('update:getState', () => updater.getState());
    ipcMain.handle('update:check', () => updater.check());
    ipcMain.handle('update:install', () => installUpdate());
    ipcMain.handle('update:openReleases', async () => await updater.openReleasesPage());

    // ── 「使用AI」：返回给 AI 的提示词（应用状态 + 随应用打包的 Skill 位置）──
    function resolveSkillPaths() {
        const candidates = [];
        if (process.resourcesPath) {
            // extraResource 打包目录名可能是 resources/skills/easykm 或 resources/easykm
            candidates.push(path.join(process.resourcesPath, 'skills', 'easykm'));
            candidates.push(path.join(process.resourcesPath, 'easykm'));
        }
        try { candidates.push(path.join(app.getAppPath(), 'skills', 'easykm')); } catch (_) { /* ignore */ }
        const dir = candidates.find((p) => p && fs.existsSync(path.join(p, 'SKILL.md'))) || candidates[0] || '';
        return {
            dir,
            agentEntry: path.join(dir, 'SKILL.md'),
            agentReferencesDir: path.join(dir, 'references'),
            singleFile: path.join(dir, 'SKILL-standalone.md'),
        };
    }

    function buildAiPrompt() {
        const skill = resolveSkillPaths();
        const install = currentInstallInfo();
        const dirInfo = customScripts.getDirInfo();
        const selected = scripts.getSelectedScript();
        let currentScript = '未选择脚本';
        if (selected && typeof selected === 'object' && selected.type === 'custom' && selected.id) {
            const rec = customScripts.get(selected.id);
            const name = rec && !rec.broken ? rec.name : selected.id;
            currentScript = `${name}（脚本 ID：${selected.id}，文件：${path.join(dirInfo.currentDir, `${selected.id}.json`)}）`;
        }
        const lines = [
            '请帮我编写或修改 EasyKM 自动化脚本。开始前请先阅读 EasyKM 的 Skill 文档，严格按照其中的命令格式与约束生成脚本。',
            '',
            '【本应用状态】',
            `- EasyKM 版本：${app.getVersion()}`,
            `- 安装目录：${install.currentDir || path.dirname(process.execPath)}`,
            `- 程序路径：${process.execPath}`,
            `- 脚本目录：${dirInfo.currentDir}`,
            `- 用户数据目录：${app.getPath('userData')}`,
            `- 当前选中脚本：${currentScript}`,
            '',
            '【Skill 文档位置】',
            `- 如果你是支持 Agent Skill、可以读取本地文件或执行命令的 Agent：入口文件为 ${skill.agentEntry}（按其中指引阅读 references 目录：${skill.agentReferencesDir}，包含 commands.md、script-json-generation.md、script-authoring.md、cli.md）。`,
            `- 如果你是纯对话 AI（不能读取本地文件，只能接收上传内容）：请使用单文件版 ${skill.singleFile}（已合并全部参考内容，上传这一个文件即可）。`,
            '',
            '【生成要求】',
            '- 脚本 JSON 必须使用应用原生脚本记录格式（根字段 id/name/createdAt/updatedAt/settings/commands，命令节点带 id），不要使用旧版 {format,version,script} 外壳。',
            '- 命令类型、字段名、默认值与可见条件以 Skill 中的命令参考为准，不要臆造不存在的命令或字段。',
            '- 涉及真实键鼠输入、启动程序或弹窗的命令，请先说明脚本将执行的动作，不要在我确认前直接运行。',
        ];
        return {
            ok: true,
            prompt: lines.join('\n'),
            paths: {
                skillDir: skill.dir,
                agentEntry: skill.agentEntry,
                agentReferencesDir: skill.agentReferencesDir,
                singleFile: skill.singleFile,
                installDir: install.currentDir || path.dirname(process.execPath),
                scriptsDir: dirInfo.currentDir,
                userDataDir: app.getPath('userData'),
            },
        };
    }

    ipcMain.handle('app:ai-prompt', () => buildAiPrompt());

    // ── 反馈与建议（应用内填表 → 系统默认浏览器打开预填 GitHub Issue）──
    ipcMain.handle('feedback:open', () => {
        openFeedbackDialog();
        return { ok: true };
    });

    ipcMain.handle('feedback:getContext', async () => {
        try { await easykm.waitForReady(1000); } catch (_) { /* 使用当前已知信息 */ }
        return {
            ok: true,
            diagnosticsText: currentFeedbackDiagnostics(),
            repoUrl: feedback.REPO_URL,
        };
    });

    ipcMain.handle('feedback:compose', (_event, form) => {
        return buildFeedbackFromForm(form);
    });

    ipcMain.handle('feedback:copy', (_event, form) => {
        const built = buildFeedbackFromForm(form);
        if (!built.ok) return built;
        try {
            clipboard.writeText(built.copyText);
            return { ok: true, copied: true, title: built.title, body: built.body };
        } catch (err) {
            return { ok: false, error: (err && err.message) || '复制失败' };
        }
    });

    ipcMain.handle('feedback:submit', async (_event, form) => {
        const built = buildFeedbackFromForm(form);
        if (!built.ok) return built;
        try {
            if (built.tooLong) {
                // 内容过长时 URL 可能被截断：改为复制正文并打开只预填标题的新建页面。
                clipboard.writeText(built.copyText);
                await shell.openExternal(built.titleOnlyUrl);
                return {
                    ok: true,
                    tooLong: true,
                    copied: true,
                    title: built.title,
                    url: built.titleOnlyUrl,
                };
            }
            await shell.openExternal(built.fullUrl);
            return { ok: true, tooLong: false, copied: false, title: built.title, url: built.fullUrl };
        } catch (err) {
            let copied = false;
            try {
                clipboard.writeText(built.copyText);
                copied = true;
            } catch (_) { /* 复制失败仍返回原始错误 */ }
            return {
                ok: false,
                copied,
                error: (err && err.message) || '无法打开系统浏览器',
                title: built.title,
                repoUrl: feedback.REPO_URL,
            };
        }
    });

    // ── 录制流程 ──────────────────────────────────────────
    function broadcastRecordingCountdown(pending) {
        if (!pending || pending.cancelled) {
            broadcastToMainWindow('recording:countdown', { remainingMs: 0, totalMs: 0 });
            return;
        }
        const remainingMs = Math.max(0, pending.deadline - Date.now());
        broadcastToMainWindow('recording:countdown', { remainingMs, totalMs: pending.delayMs });
    }

    async function beginRecording(pending) {
        if (pending.cancelled) return { ok: true, started: false, cancelled: true };
        if (scripts.isRunning()) throw new Error('脚本运行中不能开始录制');
        const settingsNow = settings.get();
        // 录制启动/停止快捷键由 recorder 在事件流里整体排除（含组合键的修饰键）。
        const excludedHotkeys = [settingsNow.recordStartHotkey, settingsNow.recordStopHotkey]
            .map((value) => parseHotkey(value))
            .filter(Boolean);

        const ret = await easykm.invokeNative('startRecording', { excludedVks: [] });
        if (pending.cancelled) {
            // 停止后可能已经开始了新的录制，不能再关闭新录制的 native 钩子。
            if (!recordingActive) {
                try { await easykm.invokeNative('stopRecording'); } catch (_) {}
            }
            return { ok: true, started: false, cancelled: true };
        }
        if (!ret || ret.ok === false) throw new Error(ret?.error || '启动录制失败');

        recorder.begin(pending.name, pending.mode, { excludedHotkeys });
        recordingActive = true;
        recordingPending = null;
        recordingModalActive = false;
        registerHotkeys();
        refreshTrayMenu();
        broadcastRecordingCountdown(null);
        hideMainWindow();
        broadcast('recording:started', { name: pending.name });
        return { ok: true, started: true, name: pending.name };
    }

    async function prepareRecordingFlow(name, mode = 'all', delayMs = 3000) {
        if (scripts.isRunning()) throw new Error('脚本运行中不能开始录制');
        if (recordingActive || recordingPending) throw new Error('正在录制中');
        const safeName = customScripts.validateNewName(name);
        const recordingMode = RECORDING_MODES.has(mode) ? mode : 'all';
        const wait = Number(delayMs);
        if (!Number.isFinite(wait) || wait < 0) throw new Error('录制启动时间必须是非负毫秒数');

        const pending = {
            name: safeName,
            mode: recordingMode,
            delayMs: wait,
            deadline: Date.now() + wait,
            cancelled: false,
            timer: null,
        };
        recordingPending = pending;
        // 即使主窗口当前隐藏，也先显示出来展示倒计时。
        showMainWindow();
        registerHotkeys();
        refreshTrayMenu();

        if (wait === 0) {
            try {
                return await beginRecording(pending);
            } catch (err) {
                recordingPending = null;
                registerHotkeys();
                refreshTrayMenu();
                broadcastRecordingCountdown(null);
                throw err;
            }
        }

        const tick = () => {
            if (recordingPending !== pending || pending.cancelled) return;
            broadcastRecordingCountdown(pending);
            const remainingMs = pending.deadline - Date.now();
            if (remainingMs <= 0) {
                pending.timer = null;
                beginRecording(pending).catch((err) => {
                    if (pending.cancelled) return;
                    recordingPending = null;
                    registerHotkeys();
                    refreshTrayMenu();
                    broadcastRecordingCountdown(null);
                    broadcast('recording:finished', { created: false, error: err.message });
                });
                return;
            }
            pending.timer = setTimeout(tick, Math.min(100, remainingMs));
        };
        tick();
        return { ok: true, preparing: true };
    }

    async function createRecordedScript(name, commands) {
        try {
            const created = customScripts.create(name);
            const script = customScripts.update(created.id, {
                name: created.name,
                settings: created.settings,
                commands,
            });
            scripts.setSelectedScript({ type: 'custom', id: script.id });
            refreshTrayMenu();
            broadcast('recording:finished', { created: true, script });
            return { ok: true, script };
        } catch (err) {
            broadcast('recording:finished', { created: false, error: err.message });
            return { ok: false, error: err.message };
        }
    }

    ipcMain.handle('recording:create-script', async (_event, payload) => {
        const name = payload?.name;
        const commands = Array.isArray(payload?.commands) ? payload.commands : [];
        if (!name || !commands.length) return { ok: false, error: '录制内容为空' };
        return await createRecordedScript(name, commands);
    });

    async function stopRecordingFlow({ autoCreate = false } = {}) {
        if (recordingPending) {
            const pending = recordingPending;
            pending.cancelled = true;
            if (pending.timer) clearTimeout(pending.timer);
            recordingPending = null;
            recordingModalActive = false;
            registerHotkeys();
            refreshTrayMenu();
            showMainWindow();
            broadcastRecordingCountdown(null);
            broadcast('recording:finished', { created: false, reason: 'cancelled' });
            return { ok: true, stopped: true, created: false, cancelled: true };
        }
        if (!recorder.isActive()) return { ok: true, stopped: false };
        let ret;
        try {
            ret = await easykm.invokeNative('stopRecording');
        } catch (err) {
            return { ok: false, error: err.message };
        }
        if (!ret || ret.ok === false) {
            const error = ret?.error || '停止录制失败';
            broadcast('recording:finished', { created: false, error });
            return { ok: false, error };
        }

        recordingActive = false;
        registerHotkeys();
        refreshTrayMenu();
        showMainWindow();

        const result = recorder.finish();
        if (!result.commands.length) {
            broadcast('recording:finished', { created: false, reason: 'empty' });
            return { ok: true, stopped: true, created: false };
        }

        // 命令行/控制接口保持原行为直接生成脚本；界面录制则交由用户选择生成新脚本或保存到命令剪贴板。
        if (autoCreate) {
            const created = await createRecordedScript(result.name, result.commands);
            return { ok: created.ok, stopped: true, created: !!created.script, script: created.script, error: created.error };
        }

        const clipboardCommands = filterClipboardCommands(result.commands);
        const choice = {
            created: false,
            needsChoice: true,
            name: result.name,
            commands: result.commands,
            clipboardCommands,
        };
        broadcast('recording:finished', choice);
        return { ok: true, stopped: true, ...choice };
    }

    ipcMain.handle('recording:setModalActive', async (_event, active) => {
        recordingModalActive = !!active;
        registerHotkeys();
        return { ok: true, active: recordingModalActive };
    });

    ipcMain.handle('recording:prepare', async (_event, name, mode, delayMs) => {
        try {
            return await prepareRecordingFlow(name, mode, delayMs);
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('recording:start', async (_event, name, mode) => {
        try {
            return await prepareRecordingFlow(name, mode, 0);
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('recording:stop', async () => stopRecordingFlow());

    // 窗口尺寸自适应：渲染层报告内容尺寸，主进程据此调整窗口内容区域。
    // 设置页的最大高度受屏幕工作区限制（扣除标题栏/边框），超出部分由页面内部滚动。
    function windowFrameSize(win) {
        const outer = win.getBounds();
        const content = win.getContentBounds();
        return {
            outer,
            width: Math.max(0, outer.width - content.width),
            height: Math.max(0, outer.height - content.height),
        };
    }

    ipcMain.handle('window:resize', async (event, width, height) => {
        try {
            const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
            if (!win || !Number.isFinite(width) || !Number.isFinite(height)) {
                return { ok: false };
            }
            const w = Math.max(1, Math.round(width));
            const h = Math.max(1, Math.round(height));
            if (win === settingsWindow) {
                // 设置页用「外框」尺寸计算限高并一次性 setBounds：Windows 高 DPI 下
                // setContentSize 后立刻读 getBounds 可能还是旧尺寸，导致居中位置错乱。
                const frame = windowFrameSize(win);
                const area = screen.getDisplayMatching(frame.outer).workArea;
                const maxOuterW = Math.max(120, Math.round(area.width));
                const maxOuterH = Math.max(120, Math.round(area.height));
                let outerW = w + frame.width;
                let outerH = h + frame.height;
                let contentW = w;
                let contentH = h;
                let clamped = false;
                if (outerW > maxOuterW) {
                    outerW = maxOuterW;
                    contentW = Math.max(1, outerW - frame.width);
                    clamped = true;
                }
                if (outerH > maxOuterH) {
                    outerH = maxOuterH;
                    contentH = Math.max(1, outerH - frame.height);
                    clamped = true;
                }
                let x = frame.outer.x;
                let y = frame.outer.y;
                if (!settingsWindowInitialFitDone) {
                    settingsWindowInitialFitDone = true;
                    const primary = screen.getPrimaryDisplay().workArea;
                    x = Math.round(primary.x + (primary.width - outerW) / 2);
                    y = Math.round(primary.y + (primary.height - outerH) / 2);
                } else {
                    // 后续内容尺寸变化保持在原位置，但把窗口约束在当前显示器工作区内。
                    x = Math.min(Math.max(x, area.x), area.x + Math.max(0, area.width - outerW));
                    y = Math.min(Math.max(y, area.y), area.y + Math.max(0, area.height - outerH));
                }
                win.setBounds({ x, y, width: outerW, height: outerH }, false);
                return { ok: true, width: contentW, height: contentH, clamped };
            }
            let clamped = false;
            win.setContentSize(w, h);
            if (win === mainWindow) centerMainWindow();
            return { ok: true, width: w, height: h, clamped };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // ── 全局快捷键 ──────────────────────────────────────
    // 合法性/占用检测没有可用的查询 API，只能实际 register：返回 false 即
    // 表示不合法或已被其他程序占用。注册失败时立刻恢复默认键。
    const initialSettings = settings.get();
    let hotkeys = {
        recordStart: initialSettings.recordStartHotkey,
        recordStop: initialSettings.recordStopHotkey,
        start: initialSettings.startHotkey,
        stop: initialSettings.stopHotkey,
        pickerToggle: initialSettings.pickerToggleHotkey,
    };

    function recordingStartAction() {
        if (recordingActive || recordingPending) return;
        if (recordingModalActive) {
            broadcastToMainWindow('recording:start-hotkey');
            return;
        }
        // 主窗口隐藏或关闭到托盘时，录制启动快捷键仍然可以打开录制弹窗。
        // 录制名称和命令分类需要在弹窗中确认，因此这里不直接开始录制。
        openRecordModal();
    }

    async function recordingStopAction() {
        if (!recordingActive && !recordingPending) return;
        try {
            await stopRecordingFlow();
        } catch (err) {
            console.error('[hotkey] stop recording failed:', err);
        }
    }

    function startAction() {
        try {
            const ret = startSelectedScript();
            console.log(`[hotkey] ${hotkeys.start} start:`, ret);
        } catch (err) {
            console.error('[hotkey] start failed:', err);
        }
    }

    function stopAction() {
        const stopped = stopCurrentScript();
        console.log(`[hotkey] ${hotkeys.stop} stop:`, stopped);
    }

    // 取点取色窗口的截屏快捷键，和其余热键一样可在设置页配置。
    // 只在取色窗口打开时注册，窗口关闭即注销，平时不占用全局热键。
    // 每次按快捷键/点按钮都重新抓一次全屏位图（覆盖旧快照），虚拟准星
    // 初始落在当前鼠标位置；之后取色/放大镜都读快照，hover 无法改变结果。
    // 方向键不注册全局快捷键：由取色窗口自身 keydown 处理，失焦即失效。
    let pickerCaptured = false;
    let pickerOverview = null;
    let pickerOverviewVersion = 0;
    let pickerSnapshot = null;        // 当前快照范围 { originX, originY, width, height }
    let pickerCaptureWindow = null;   // 窗口截屏时记录的目标窗口与基点 { hwnd, title, processName, base:{x,y}, width, height }
    let pickerCaptureId = 0;          // 每次截屏递增，渲染层据此重置区域起点/终点选择
    let pickerTargetHwnd = 0;         // 0 = 未选择目标窗口（默认截全屏）
    let pickerCapturing = false;
    const pickerCursor = { x: 0, y: 0 };
    const PICKER_REGION_RADIUS = 8;
    // 截屏前隐藏 EasyKM 窗口后等待 DWM 完成隐藏的稳定时间；过短会把半透明残影截进画面。
    const PICKER_CAPTURE_HIDE_SETTLE_MS = 350;

    async function getPickerWindowInfo(hwnd) {
        try {
            const info = await easykm.invokeNative('getwindowinfo', { hwnd });
            return info || { ok: false, error: '窗口信息获取失败' };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    function pickerWindowPayload(info) {
        if (!info || info.ok === false) return null;
        return {
            hwnd: Number(info.hwnd) || 0,
            title: info.title || '',
            processName: info.processName || '',
            className: info.className || '',
            pid: info.pid || 0,
            rect: info.rect || null,
            minimized: !!info.minimized,
            maximized: !!info.maximized,
        };
    }

    function pickerDelay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // 释放冻结快照并（可选）通知渲染层回到实时取色态。
    async function releasePickerCapture(notify) {
        if (!pickerCaptured) {
            pickerOverview = null;
            pickerSnapshot = null;
            pickerCaptureWindow = null;
            return;
        }
        try {
            await easykm.invokeNative('unfreezescreen');
        } catch {
            // ignore
        }
        pickerCaptured = false;
        pickerOverview = null;
        pickerSnapshot = null;
        pickerCaptureWindow = null;
        if (notify) pickerBroadcast({ ok: true, captured: false });
    }

    // 将虚拟准星钳制在当前快照范围内；窗口截屏时鼠标可能停在取色窗口上（位于目标窗口外），
    // 此时把初始准星放到目标窗口中心。
    function clampPickerCursorInsideSnapshot(placeCenterWhenOutside) {
        const snap = pickerSnapshot;
        if (!snap || !(snap.width > 0) || !(snap.height > 0)) return;
        const minX = snap.originX;
        const minY = snap.originY;
        const maxX = minX + snap.width - 1;
        const maxY = minY + snap.height - 1;
        let x = pickerCursor.x;
        let y = pickerCursor.y;
        const inside = x >= minX && x <= maxX && y >= minY && y <= maxY;
        if (placeCenterWhenOutside && !inside) {
            x = minX + Math.floor((snap.width - 1) / 2);
            y = minY + Math.floor((snap.height - 1) / 2);
        }
        pickerCursor.x = Math.min(maxX, Math.max(minX, Math.round(x)));
        pickerCursor.y = Math.min(maxY, Math.max(minY, Math.round(y)));
    }

    function pickerBroadcast(state) {
        if (colorPickerWindow && !colorPickerWindow.isDestroyed()) {
            colorPickerWindow.webContents.send('picker:state', state);
        }
    }

    async function pickerSampleCaptured(options = {}) {
        try {
            const includeOverview = !!(options && options.includeOverview);
            const [raw, region] = await Promise.all([
                easykm.invokeNative('getfrozenpixel', { x: pickerCursor.x, y: pickerCursor.y }),
                easykm.invokeNative('getfrozenregion', {
                    x: pickerCursor.x, y: pickerCursor.y, radius: PICKER_REGION_RADIUS,
                }),
            ]);
            if (raw && raw.ok === false) throw new Error(raw.error || '截屏取色失败');
            if (!raw || typeof raw.r !== 'number') throw new Error('截屏取色格式异常');
            if (region && region.ok === false) throw new Error(region.error || '放大镜取色失败');
            if (!region || !Array.isArray(region.data)) throw new Error('放大镜数据格式异常');
            const state = {
                ok: true,
                captured: true,
                captureId: pickerCaptureId,
                x: pickerCursor.x,
                y: pickerCursor.y,
                color: { r: raw.r, g: raw.g, b: raw.b, a: Number.isInteger(raw.a) ? raw.a : 255 },
                region: { width: region.width, height: region.height, data: region.data },
            };
            // 整体视图是整张原图（data URL 较大），只在截屏时随状态发送一次；
            // nudge/定位只带版本号，渲染层版本未变时继续沿用已有图片。
            state.overviewVersion = pickerOverviewVersion;
            if (includeOverview) state.overview = pickerOverview;
            // 窗口截屏：基点锁定在截屏瞬间，后续移动准星/取色都相对这个基点计算。
            if (pickerCaptureWindow) state.window = pickerCaptureWindow;
            pickerBroadcast(state);
        } catch (err) {
            pickerBroadcast({ ok: false, captured: true, error: errorText || err.message || String(err) });
        }
    }

    // 整体视图：把定格位图按原始分辨率编码为 PNG，返回 data URL（不再缩略，窗口最大化也保持清晰）。
    async function buildPickerOverview() {
        const snap = pickerSnapshot;
        if (!snap || !(snap.width > 0) || !(snap.height > 0)) return null;
        const tmpFile = path.join(app.getPath('userData'), 'picker-overview.png');
        try {
            const ret = await easykm.invokeNative('frozenregiontopng', {
                x1: snap.originX,
                y1: snap.originY,
                x2: snap.originX + snap.width - 1,
                y2: snap.originY + snap.height - 1,
                file: tmpFile,
            });
            if (!ret || ret.ok === false) {
                try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
                return null;
            }
            const data = fs.readFileSync(tmpFile);
            try { fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
            return {
                ok: true,
                dataUrl: `data:image/png;base64,${data.toString('base64')}`,
                width: snap.width,
                height: snap.height,
                originX: snap.originX,
                originY: snap.originY,
                fullWidth: snap.width,
                fullHeight: snap.height,
            };
        } catch (err) {
            console.error('[picker] build overview failed:', err.message || err);
            try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
            return null;
        }
    }

    async function capturePickerScreen() {
        if (!colorPickerWindow || colorPickerWindow.isDestroyed() || pickerCapturing) return;
        pickerCapturing = true;
        let hiddenWindows = [];
        const hideWindowsForCapture = () => {
            for (const win of [colorPickerWindow, mainWindow]) {
                if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) continue;
                let opacity = 1;
                try { opacity = win.getOpacity(); } catch (_) { /* ignore */ }
                hiddenWindows.push({ win, opacity });
                // 先透明再隐藏，配合隐藏后的等待时间，避免 DWM 残影/淡出被 CAPTUREBLT 截入。
                try { win.setOpacity(0); } catch (_) { /* ignore */ }
                win.hide();
            }
        };
        const restoreHiddenWindows = () => {
            if (!hiddenWindows.length) return;
            // 先恢复其它窗口，最后恢复取色窗口并聚焦，保证取色窗口继续接收方向键。
            for (const entry of hiddenWindows) {
                const { win, opacity } = entry;
                if (win === colorPickerWindow || win.isDestroyed()) continue;
                try { win.setOpacity(opacity); } catch (_) { /* ignore */ }
                win.show();
            }
            const pickerEntry = hiddenWindows.find((entry) => entry.win === colorPickerWindow);
            if (pickerEntry && !colorPickerWindow.isDestroyed()) {
                try { colorPickerWindow.setOpacity(pickerEntry.opacity); } catch (_) { /* ignore */ }
                colorPickerWindow.show();
                colorPickerWindow.focus();
            }
            hiddenWindows = [];
        };
        try {
            let region = null;
            let captureWindow = null;
            if (pickerTargetHwnd) {
                const info = await getPickerWindowInfo(pickerTargetHwnd);
                if (!info || info.ok === false) throw new Error((info && info.error) || '目标窗口不存在或已关闭');
                if (info.minimized) throw new Error('目标窗口已最小化，请先恢复目标窗口后再截屏');
                const rect = info.rect;
                if (!rect || !(rect.width > 0) || !(rect.height > 0)) throw new Error('目标窗口位置无效');
                region = {
                    x: Math.round(rect.x),
                    y: Math.round(rect.y),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                };
                captureWindow = {
                    hwnd: pickerTargetHwnd,
                    title: info.title || '',
                    processName: info.processName || '',
                    base: { x: region.x, y: region.y },
                    width: region.width,
                    height: region.height,
                };
            }

            // 不论截目标窗口还是全屏，都把本应用可见窗口（取色窗口、主窗口）临时隐藏；
            // 隐藏后等 DWM 真正完成隐藏再抓屏，截屏全部处理完（含整体视图）后才恢复显示。
            hideWindowsForCapture();
            if (hiddenWindows.length) await pickerDelay(PICKER_CAPTURE_HIDE_SETTLE_MS);

            // freezescreen 内部会先释放上一张快照，因而每次调用都是「重新截屏」。
            const freeze = region
                ? await easykm.invokeNative('freezescreen', region)
                : await easykm.invokeNative('freezescreen');
            if (freeze && freeze.ok === false) throw new Error(freeze.error || '截屏失败');
            if (!freeze || !(freeze.width > 0) || !(freeze.height > 0)) throw new Error('截屏结果格式异常');

            const [x, y] = await Promise.all([
                easykm.invokeNative('getmousex'),
                easykm.invokeNative('getmousey'),
            ]);
            pickerCursor.x = x;
            pickerCursor.y = y;
            pickerSnapshot = {
                originX: freeze.originX,
                originY: freeze.originY,
                width: freeze.width,
                height: freeze.height,
            };
            if (captureWindow) {
                captureWindow.width = freeze.width;
                captureWindow.height = freeze.height;
                clampPickerCursorInsideSnapshot(true);
            }
            pickerCaptureWindow = captureWindow;
            pickerCaptured = true;
            pickerCaptureId++;
            // 整体视图随每次截屏刷新（原始分辨率 PNG data URL）；失败不影响主取色流程。
            pickerOverview = await buildPickerOverview();
            pickerOverviewVersion++;
            await pickerSampleCaptured({ includeOverview: true });
        } catch (err) {
            // 抓屏失败时回到实时态，避免卡在半截屏状态。
            await easykm.invokeNative('unfreezescreen').catch(() => {});
            pickerCaptured = false;
            pickerOverview = null;
            pickerSnapshot = null;
            pickerCaptureWindow = null;
            pickerBroadcast({ ok: false, captured: false, error: err.message || String(err) });
        } finally {
            restoreHiddenWindows();
            pickerCapturing = false;
        }
    }

    function pickerNudgeAction(dx, dy) {
        if (!pickerCaptured || !colorPickerWindow || colorPickerWindow.isDestroyed()) return;
        pickerCursor.x += dx;
        pickerCursor.y += dy;
        clampPickerCursorInsideSnapshot(false);
        pickerSampleCaptured();
    }

    function pickerMoveTo(x, y) {
        if (!pickerCaptured || !colorPickerWindow || colorPickerWindow.isDestroyed()) return;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        pickerCursor.x = Math.round(x);
        pickerCursor.y = Math.round(y);
        clampPickerCursorInsideSnapshot(false);
        pickerSampleCaptured();
    }

    function pickerToggleAction() {
        capturePickerScreen();
    }

    // 录制启动键始终注册：弹窗未打开时用于唤起录制弹窗，弹窗打开时用于
    // 触发倒计时；录制停止键在倒计时或录制过程中注册，确保等待期间也能停止。
    function registerHotkeys() {
        globalShortcut.unregisterAll();
        globalShortcut.register(hotkeys.start, startAction);
        globalShortcut.register(hotkeys.stop, stopAction);
        if (!recordingActive) {
            globalShortcut.register(hotkeys.recordStart, recordingStartAction);
        }
        if (recordingActive || recordingPending) {
            globalShortcut.register(hotkeys.recordStop, recordingStopAction);
        }
        // 仅取色窗口存在时注册截屏键；设置页已对五个键做去重校验，
        // 这里仍保留占用检查作为兜底，避免重复注册导致其中一个失效。
        // 方向键不在这里注册：始终交给取色窗口 keydown，失焦后自然失效，
        // 不会在其它程序里抢走方向键。
        if (colorPickerWindow && !colorPickerWindow.isDestroyed()) {
            const occupied = [hotkeys.start, hotkeys.stop, hotkeys.recordStart, hotkeys.recordStop];
            if (!occupied.includes(hotkeys.pickerToggle)) {
                globalShortcut.register(hotkeys.pickerToggle, pickerToggleAction);
            }
        }
    }

    function validateHotkeys(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey) {
        const keys = [
            ['录制启动', recordStartKey],
            ['录制停止', recordStopKey],
            ['脚本启动', startKey],
            ['脚本停止', stopKey],
            ['取点取色截屏', pickerToggleKey],
        ];
        const parsed = [];
        for (const [label, key] of keys) {
            const spec = parseHotkey(key);
            if (!spec) {
                return { ok: false, reason: `${label}快捷键格式无效：${HOTKEY_HELP}` };
            }
            parsed.push([label, spec]);
        }
        if (new Set(parsed.map(([, spec]) => spec.text)).size !== parsed.length) {
            return { ok: false, reason: '五个快捷键不能重复' };
        }

        // 探测前先释放本应用已有的注册，避免原有快捷键让 validate 阶段直接失败。
        globalShortcut.unregisterAll();
        for (const [label, spec] of parsed) {
            const probe = () => {};
            if (!globalShortcut.register(spec.text, probe)) {
                globalShortcut.unregisterAll();
                return { ok: false, reason: `${label}键 ${spec.text} 已被其他程序占用或不可用` };
            }
        }
        globalShortcut.unregisterAll();
        return {
            ok: true,
            hotkeys: {
                recordStart: parsed[0][1].text,
                recordStop: parsed[1][1].text,
                start: parsed[2][1].text,
                stop: parsed[3][1].text,
                pickerToggle: parsed[4][1].text,
            },
        };
    }

    function applyHotkeys(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey) {
        const previousHotkeys = { ...hotkeys };
        const validation = validateHotkeys(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey);
        if (!validation.ok) {
            // 校验失败时恢复进入本次修改前的快捷键集合。
            hotkeys = previousHotkeys;
            registerHotkeys();
            return validation;
        }
        hotkeys = { ...validation.hotkeys };
        registerHotkeys();
        console.log(`[hotkey] ${hotkeys.recordStart}=录制启动, ${hotkeys.recordStop}=录制停止, ${hotkeys.start}=脚本启动, ${hotkeys.stop}=脚本停止, ${hotkeys.pickerToggle}=取点取色截屏（仅取色窗口打开时）`);
        return { ok: true, hotkeys: { ...hotkeys } };
    }

    function restoreDefaultHotkeys() {
        const d = settings.DEFAULTS;
        const ret = applyHotkeys(d.recordStartHotkey, d.recordStopHotkey, d.startHotkey, d.stopHotkey, d.pickerToggleHotkey);
        if (ret.ok) {
            settings.save({
                recordStartHotkey: d.recordStartHotkey,
                recordStopHotkey: d.recordStopHotkey,
                startHotkey: d.startHotkey,
                stopHotkey: d.stopHotkey,
                pickerToggleHotkey: d.pickerToggleHotkey,
            });
            broadcastSettingsChanged();
        }
        return ret;
    }

    // ── 设置 IPC ────────────────────────────────────────
    ipcMain.handle('settings:get', async () => {
        try {
            return await getSettingsPayload();
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 修改快捷键：verification 靠真实 register；失败时保留修改前的快捷键并提示，
    // 不把用户的其它快捷键一并重置为默认值。IPC 与本地控制接口共用这一函数。
    async function updateHotkeysSetting(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        if (recordingActive || recordingPending) {
            return { ok: false, error: '录制中不能修改设置', settings: settings.get() };
        }
        const beforeSettings = settings.get();
        const ret = applyHotkeys(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey);
        if (!ret.ok) {
            refreshTrayMenu();
            return {
                ok: false,
                error: ret.reason,
                hotkeys: { ...hotkeys },
                settings: beforeSettings,
            };
        }
        settings.save({
            recordStartHotkey: ret.hotkeys.recordStart,
            recordStopHotkey: ret.hotkeys.recordStop,
            startHotkey: ret.hotkeys.start,
            stopHotkey: ret.hotkeys.stop,
            pickerToggleHotkey: ret.hotkeys.pickerToggle,
        });
        refreshTrayMenu();
        broadcastSettingsChanged();
        return { ok: true, hotkeys: { ...hotkeys }, settings: settings.get() };
    }

    ipcMain.handle('settings:setHotkeys', async (_event, recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey) => {
        return await updateHotkeysSetting(recordStartKey, recordStopKey, startKey, stopKey, pickerToggleKey);
    });

    async function setHideWindowOnRunSetting(value) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        settings.save({ hideWindowOnRun: !!value });
        // 设置窗口保存后重建一次全局热键，避免任何窗口切换/焦点变化
        // 让已注册的启动/停止键失效；按钮路径不受影响，但快捷键路径必须保持一致。
        registerHotkeys();
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setHideWindowOnRun', async (_event, value) => await setHideWindowOnRunSetting(value));

    async function setMaxRuntimeHoursSetting(value) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        const hours = Number(value);
        if (!Number.isFinite(hours) || hours < 0) {
            return { ok: false, error: '最长脚本运行时间必须是非负数字（小时）', settings: settings.get() };
        }
        settings.save({ maxRuntimeHours: hours });
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setMaxRuntimeHours', async (_event, value) => await setMaxRuntimeHoursSetting(value));

    // 启动日志是否在运行由设置开关控制；关闭时 urls() 为空，界面不显示访问地址。
    async function startLogServerForSetting() {
        const current = settings.get();
        const started = await logServer.start(current.logPort);
        if (started.changed) {
            settings.save({ logPort: started.port });
            console.log(`[log] 端口 ${current.logPort} 已被占用，已改用 ${started.port}`);
        }
        const urls = started.urls.join('  ');
        console.log(`[log] HTTP 日志服务已启动：${urls}`);
        logServer.push({ kind: 'system', text: `HTTP 日志服务已启动：${urls}` });
        return started;
    }

    async function setLogEnabledSetting(value) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        const enabled = value === true || value === 'true' || value === 1 || value === '1';
        if (enabled) {
            try {
                const started = await startLogServerForSetting();
                settings.save({ logEnabled: true });
                broadcastSettingsChanged();
                return {
                    ok: true,
                    enabled: true,
                    port: started.port,
                    requested: started.requested,
                    changed: started.changed,
                    urls: started.urls,
                    settings: settings.get(),
                };
            } catch (err) {
                return { ok: false, error: err?.message || '日志服务启动失败', settings: settings.get() };
            }
        }
        await logServer.stop();
        settings.save({ logEnabled: false });
        broadcastSettingsChanged();
        return { ok: true, enabled: false, urls: [], settings: settings.get() };
    }

    ipcMain.handle('settings:setLogEnabled', async (_event, value) => await setLogEnabledSetting(value));

    async function setLogPortSetting(value) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        const port = Number(value);
        if (!Number.isInteger(port) || port < logServer.MIN_PORT || port > logServer.MAX_PORT) {
            return {
                ok: false,
                error: `日志端口必须是 ${logServer.MIN_PORT} 到 ${logServer.MAX_PORT} 之间的整数`,
                settings: settings.get(),
            };
        }
        // 日志未开启时只保存端口，不启动监听；开启后才重新探测并绑定。
        if (settings.get().logEnabled !== true) {
            settings.save({ logPort: port });
            broadcastSettingsChanged();
            return {
                ok: true,
                port,
                requested: port,
                changed: false,
                urls: [],
                disabled: true,
                settings: settings.get(),
            };
        }
        try {
            const started = await logServer.restart(port);
            settings.save({ logPort: started.port });
            broadcastSettingsChanged();
            return {
                ok: true,
                port: started.port,
                requested: port,
                changed: started.changed,
                urls: started.urls,
                settings: settings.get(),
            };
        } catch (err) {
            return { ok: false, error: err?.message || '日志端口设置失败', settings: settings.get() };
        }
    }

    ipcMain.handle('settings:setLogPort', async (_event, value) => await setLogPortSetting(value));

    // 命令区视图模式：纯显示设置，脚本运行中也可切换，不触碰 AST 与执行逻辑。
    async function setCommandViewModeSetting(mode) {
        const next = mode === 'compact' ? 'compact' : 'normal';
        settings.save({ commandViewMode: next });
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setCommandViewMode', async (_event, mode) => await setCommandViewModeSetting(mode));

    // 跟随系统启动：仅打包版写入 Windows 登录启动项，登录启动时静默驻留托盘。
    function loginItemOptions(openAtLogin) {
        return {
            openAtLogin: !!openAtLogin,
            path: process.execPath,
            args: [AUTOSTART_HIDDEN_ARG],
        };
    }

    function applyAutoStartRegistration(enabled) {
        if (!app.isPackaged) throw new Error('仅打包版支持跟随系统启动');
        app.setLoginItemSettings(loginItemOptions(enabled));
        const status = app.getLoginItemSettings({
            path: process.execPath,
            args: [AUTOSTART_HIDDEN_ARG],
        });
        if (!!status.openAtLogin !== !!enabled) {
            throw new Error(enabled ? '写入系统启动项失败' : '移除系统启动项失败');
        }
    }

    // 每次启动按配置同步一次：Squirrel 升级后启动目录会变成新的 app-<版本>，
    // 需要把登录启动项路径刷新到当前 exe，避免仍指向已被清理的旧版本目录。
    function syncAutoStartRegistration() {
        if (!app.isPackaged) return;
        try {
            applyAutoStartRegistration(settings.get().autoStart === true);
        } catch (err) {
            console.error('[autostart] sync failed:', err);
        }
    }

    async function setAutoStartSetting(value) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        if (!app.isPackaged) {
            return { ok: false, error: '仅打包版支持跟随系统启动', settings: settings.get() };
        }
        try {
            applyAutoStartRegistration(!!value);
        } catch (err) {
            console.error('[autostart] apply failed:', err);
            return { ok: false, error: err.message || '设置跟随系统启动失败', settings: settings.get() };
        }
        settings.save({ autoStart: !!value });
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setAutoStart', async (_event, value) => await setAutoStartSetting(value));

    // ── 脚本存放目录 ────────────────────────────────────
    function changeScriptsDir(targetDir) {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能修改脚本存放目录' };
        if (recordingActive || recordingPending) return { ok: false, error: '录制中不能修改脚本存放目录' };
        const target = path.resolve(targetDir);
        const defaultDir = customScripts.getDirInfo().defaultDir;
        const isDefault = process.platform === 'win32'
            ? target.toLowerCase() === path.resolve(defaultDir).toLowerCase()
            : target === path.resolve(defaultDir);
        const result = customScripts.migrateToDir(target);
        if (!result.ok) return result;
        settings.save({ scriptsDir: isDefault ? '' : target });
        const info = customScripts.getDirInfo();
        // 脚本目录切换后主窗口若正停在自定义脚本页需要重新读取列表。
        // 目录迁移保留脚本 ID，当前选中项无需清空。
        broadcastToMainWindow('scriptsDir:changed', info);
        broadcastSettingsChanged();
        return { ok: true, ...result, info, settings: settings.get() };
    }

    ipcMain.handle('scriptsDir:choose', async (event) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能修改脚本存放目录' };
        if (recordingActive || recordingPending) return { ok: false, error: '录制中不能修改脚本存放目录' };
        const info = customScripts.getDirInfo();
        const owner = BrowserWindow.fromWebContents(event.sender) || settingsWindow || mainWindow;
        const options = {
            title: '选择脚本存放目录',
            defaultPath: info.currentDir,
            properties: ['openDirectory', 'createDirectory'],
        };
        try {
            const picked = owner && !owner.isDestroyed()
                ? await dialog.showOpenDialog(owner, options)
                : await dialog.showOpenDialog(options);
            if (picked.canceled || !picked.filePaths?.length) {
                return { ok: true, canceled: true, info };
            }
            return changeScriptsDir(picked.filePaths[0]);
        } catch (err) {
            return { ok: false, error: err.message || '选择脚本存放目录失败' };
        }
    });

    ipcMain.handle('scriptsDir:resetDefault', async () => {
        const info = customScripts.getDirInfo();
        if (!info.isCustom) return { ok: true, changed: false, ...info, info, settings: settings.get() };
        return changeScriptsDir(info.defaultDir);
    });

    async function setBackendSetting(backend) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置' };
        }
        if (backend !== 'gbil' && backend !== 'win32') {
            return { ok: false, error: 'unknown backend' };
        }
        const ret = await easykm.setBackend(backend);
        if (!ret.ok && backend === 'gbil') {
            return { ok: false, error: ret.reason || 'gbil 后端不可用', backend: ret.info };
        }
        // 设置页/CLI 明确选择：更新用户偏好的运行后端。
        settings.save({ backend: ret.backend });
        backendManager.notifyUserSelected(ret.backend);
        registerHotkeys();
        broadcastSettingsChanged();
        return { ok: true, backend: ret.info };
    }

    ipcMain.handle('settings:setBackend', async (_event, backend) => await setBackendSetting(backend));

    // 脚本结束后「是否切换到 gbil 硬件」提示框的用户选择回传。
    ipcMain.handle('backend:respondSwitchPrompt', async (_event, accept) => {
        return await backendManager.respondSwitchPrompt(!!accept);
    });

    // 脚本以 gbil 运行中硬件被拔出时的提示框回传：true=切换 Win32 并继续，false=停止脚本。
    ipcMain.handle('backend:respondGbilLostPrompt', async (_event, accept) => {
        const ret = await backendManager.respondGbilLostPrompt(!!accept);
        // 继续运行后恢复「脚本运行时隐藏窗口」的设置。
        if (ret && ret.ok && ret.resumed && settings.get().hideWindowOnRun) {
            setTimeout(() => {
                if (scripts.isRunning()) hideMainWindowForScript();
            }, 250);
        }
        return ret;
    });

    // ── 安装位置展示与迁移 ──────────────────────────────
    function installMigrationBlockReason() {
        if (scripts.isRunning()) return '脚本运行中不能迁移安装目录';
        if (recordingActive || recordingPending) return '录制中不能迁移安装目录';
        if (updater.getState().status === 'installing') return '正在重启安装更新，不能迁移安装目录';
        return '';
    }

    ipcMain.handle('install:chooseDir', async (event) => {
        const info = currentInstallInfo();
        if (!info.canMigrate) {
            return {
                ok: false,
                error: info.reason === 'portable'
                    ? '当前为免安装版，直接移动整个程序文件夹即可，无需使用目录迁移'
                    : '开发模式下不支持迁移安装目录',
            };
        }
        const blocked = installMigrationBlockReason();
        if (blocked) return { ok: false, error: blocked };
        const owner = BrowserWindow.fromWebContents(event.sender) || settingsWindow || mainWindow;
        const options = {
            title: '选择新的安装目录（需为空文件夹）',
            defaultPath: path.dirname(info.currentDir),
            properties: ['openDirectory', 'createDirectory'],
        };
        try {
            const picked = owner && !owner.isDestroyed()
                ? await dialog.showOpenDialog(owner, options)
                : await dialog.showOpenDialog(options);
            if (picked.canceled || !picked.filePaths?.length) {
                return { ok: true, canceled: true, currentDir: info.currentDir };
            }
            // 未真正迁移前只做校验（空目录/可写），避免用户确认前就产生副作用。
            const check = installLocation.validateTargetDir(picked.filePaths[0], info.currentDir);
            if (!check.ok) return { ok: false, error: check.error };
            return { ok: true, path: check.target, currentDir: info.currentDir };
        } catch (err) {
            return { ok: false, error: err.message || '选择安装目录失败' };
        }
    });

    ipcMain.handle('install:migrate', async (_event, targetDir) => {
        const info = currentInstallInfo();
        if (!info.canMigrate) {
            return {
                ok: false,
                error: info.reason === 'portable'
                    ? '当前为免安装版，直接移动整个程序文件夹即可，无需使用目录迁移'
                    : '开发模式下不支持迁移安装目录',
            };
        }
        const blocked = installMigrationBlockReason();
        if (blocked) return { ok: false, error: blocked };
        const check = installLocation.validateTargetDir(targetDir, info.currentDir);
        if (!check.ok) return { ok: false, error: check.error };

        const started = await installLocation.startMigration({
            helperSourceExe: path.join(process.resourcesPath, 'easymkm-native.exe'),
            sourceDir: info.currentDir,
            targetDir: check.target,
            versionDir: info.versionDir,
            exeName: path.basename(process.execPath),
            uninstallKey: process.env.EASYKM_TEST_MIGRATE_UNINSTALL_KEY || installLocation.UNINSTALL_KEY,
            shortcutRoots: process.env.EASYKM_TEST_MIGRATE_SHORTCUT_ROOTS || '',
        });
        if (!started.ok) {
            return { ok: false, error: started.error || '启动迁移失败' };
        }
        // 辅助程序已就绪（正在等待本进程退出），稍后退出由它接管搬移与重启。
        setTimeout(() => requestAppQuit('migrate'), 250);
        return { ok: true, targetDir: check.target, restarting: true };
    });

    // 文字识别 / 图片识别引擎切换：修改后立即保存，下一次 OCR / 图片匹配命令生效。
    async function setOcrEngineSetting(engine) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        if (!settings.OCR_ENGINES.includes(engine)) {
            return { ok: false, error: '未知的 OCR 引擎', settings: settings.get() };
        }
        settings.save({ ocrEngine: engine });
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setOcrEngine', async (_event, engine) => await setOcrEngineSetting(engine));

    async function setImageMatchEngineSetting(engine) {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        if (!settings.IMAGE_MATCH_ENGINES.includes(engine)) {
            return { ok: false, error: '未知的图片识别引擎', settings: settings.get() };
        }
        settings.save({ imageMatchEngine: engine });
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    }

    ipcMain.handle('settings:setImageMatchEngine', async (_event, engine) => await setImageMatchEngineSetting(engine));

    // 本地控制接口：按设置键名写入单个设置（CLI / Agent 使用）。
    // 与设置页 IPC 复用同一批写入函数；目录类设置走 changeScriptsDir 迁移流程。
    async function setSettingByKey(key, value) {
        switch (key) {
            case 'hideWindowOnRun': return await setHideWindowOnRunSetting(value);
            case 'maxRuntimeHours': return await setMaxRuntimeHoursSetting(value);
            case 'logEnabled': return await setLogEnabledSetting(value);
            case 'logPort': return await setLogPortSetting(value);
            case 'commandViewMode': return await setCommandViewModeSetting(value);
            case 'autoStart': return await setAutoStartSetting(value);
            case 'backend': return await setBackendSetting(value);
            case 'ocrEngine': return await setOcrEngineSetting(String(value));
            case 'imageMatchEngine': return await setImageMatchEngineSetting(String(value));
            case 'scriptsDir': {
                if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能修改脚本存放目录' };
                if (recordingActive || recordingPending) return { ok: false, error: '录制中不能修改脚本存放目录' };
                if (value === null || value === undefined || String(value).trim() === '') {
                    return changeScriptsDir(customScripts.getDirInfo().defaultDir);
                }
                const raw = String(value).trim();
                if (!path.isAbsolute(raw)) return { ok: false, error: 'scriptsDir 必须是绝对路径' };
                return changeScriptsDir(raw);
            }
            default:
                return { ok: false, error: `不支持的设置键名：${key}` };
        }
    }

    // 这两个全局变量由 @electron-forge/plugin-vite 在启动时注入：
    //  - 开发模式：MAIN_WINDOW_VITE_DEV_SERVER_URL 指向 Vite dev server（如 http://localhost:5173）
    //  - 打包模式：为空，改用 MAIN_WINDOW_VITE_NAME 定位打包后的静态 index.html
    // 用 typeof 保护，避免未注入时直接引用导致 ReferenceError。
    const devServerUrl = typeof MAIN_WINDOW_VITE_DEV_SERVER_URL !== 'undefined'
        ? MAIN_WINDOW_VITE_DEV_SERVER_URL
        : null;
    const rendererName = typeof MAIN_WINDOW_VITE_NAME !== 'undefined'
        ? MAIN_WINDOW_VITE_NAME
        : 'main_window';

    // ── 窗口与托盘 ──────────────────────────────────────
    // 常驻托盘（类似 QQ/微信）：启动脚本或点 X 时窗口隐藏，托盘图标保留；
    // 左键单击托盘恢复窗口，右键菜单可打开窗口 / 停止脚本 / 退出。
    let mainWindow = null;
    let settingsWindow = null;
    // 设置窗口只在打开时居中：创建后首次按内容自适应尺寸时再居中一次，
    // 之后保存设置等引起的尺寸变化以及最小化恢复都不再移动窗口。
    let settingsWindowInitialFitDone = false;
    let colorPickerWindow = null;
    let tray = null;

    function iconPath() {
        // Forge 的 Vite 插件只把 .vite 产物和 package.json 打进 asar，
        // 项目里的 assets/ 不会进 asar，所以打包后必须从 resources 目录读
        // （forge.config.js 的 extraResource 已把 icon.png 放到 Resources/ 根）。
        if (app.isPackaged) {
            return path.join(process.resourcesPath, 'icon.png');
        }
        // 开发模式：app.getAppPath() 指向项目根
        return path.join(app.getAppPath(), 'assets', 'icon.png');
    }

    // 窗口居中到主显示器工作区（多屏固定主屏，避开任务栏）。
    // 最大化/全屏/最小化时不移动，避免破坏系统窗口状态。
    function centerWindowOnPrimary(win) {
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
        const area = screen.getPrimaryDisplay().workArea;
        const bounds = win.getBounds();
        const x = Math.round(area.x + (area.width - bounds.width) / 2);
        const y = Math.round(area.y + (area.height - bounds.height) / 2);
        if (bounds.x !== x || bounds.y !== y) {
            win.setPosition(x, y, false);
        }
    }

    function centerMainWindow() {
        centerWindowOnPrimary(mainWindow);
    }

    function showMainWindow() {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const wasHidden = !mainWindow.isVisible();
        const wasMinimized = mainWindow.isMinimized();
        if (wasMinimized) mainWindow.restore();
        // 重新打开（隐藏/最小化后恢复）时回到主屏正中；窗口本来就可见则不打断用户位置。
        if (wasHidden || wasMinimized) centerMainWindow();
        mainWindow.show();
        mainWindow.focus();
    }

    function hideMainWindow() {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.hide();
    }

    // 托盘「设置」：打开独立的设置窗口，避免和自定义脚本页互相切换。
    function showSettingsWindow() {
        if (!settingsWindow || settingsWindow.isDestroyed()) {
            createSettingsWindow();
            return;
        }
        if (settingsWindow.isMinimized()) settingsWindow.restore();
        settingsWindow.show();
        settingsWindow.focus();
    }

    function createSettingsWindow() {
        const win = new BrowserWindow({
            width: 460,
            height: 520,
            minWidth: 400,
            minHeight: 360,
            resizable: true,
            icon: iconPath(),
            title: `设置 · EasyKM ${app.getVersion()}`,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        });
        settingsWindow = win;
        settingsWindowInitialFitDone = false;
        // 打开时居中；首次内容自适应后再居中一次，之后只在原位置调整尺寸。
        centerWindowOnPrimary(win);

        // 阻止页面 <title> 覆盖窗口标题，保留带版本号的标题。
        win.on('page-title-updated', (event) => event.preventDefault());

        win.on('closed', () => {
            if (settingsWindow === win) settingsWindow = null;
        });

        if (devServerUrl) {
            win.loadURL(`${devServerUrl}#/settings`);
        } else {
            win.loadFile(
                path.join(__dirname, `../renderer/${rendererName}/index.html`),
                { hash: '/settings' }
            );
        }
    }

    // 手动取色窗口：实时显示光标坐标与该点颜色，供脚本设置预期点位/颜色。
    function showColorPickerWindow() {
        if (!colorPickerWindow || colorPickerWindow.isDestroyed()) {
            createColorPickerWindow();
            return;
        }
        if (colorPickerWindow.isMinimized()) colorPickerWindow.restore();
        colorPickerWindow.show();
        colorPickerWindow.focus();
    }

    function createColorPickerWindow() {
        const win = new BrowserWindow({
            width: 420,
            height: 900,
            minWidth: 380,
            minHeight: 600,
            resizable: true,
            alwaysOnTop: true,
            icon: iconPath(),
            title: `取点取色 · EasyKM ${app.getVersion()}`,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        });
        colorPickerWindow = win;
        // 取色窗口只在打开时居中，最小化恢复不重新计算位置。
        centerWindowOnPrimary(win);
        // 取色窗口出现后补注册截屏键（registerHotkeys 按窗口是否存在决定是否注册）。
        registerHotkeys();

        win.on('page-title-updated', (event) => event.preventDefault());

        win.on('closed', () => {
            if (colorPickerWindow === win) colorPickerWindow = null;
            // 窗口关闭必须释放截屏位图，避免占用内存。
            if (pickerCaptured) {
                easykm.invokeNative('unfreezescreen').catch(() => {});
                pickerCaptured = false;
                pickerOverview = null;
            }
            pickerSnapshot = null;
            pickerCaptureWindow = null;
            pickerTargetHwnd = 0;
            registerHotkeys();
        });

        if (devServerUrl) {
            win.loadURL(`${devServerUrl}#/picker`);
        } else {
            win.loadFile(
                path.join(__dirname, `../renderer/${rendererName}/index.html`),
                { hash: '/picker' }
            );
        }
    }

    function openRecordModal() {
        showMainWindow();
        broadcastToMainWindow('navigate:record');
    }

    async function toggleRecordingFromTray() {
        if (!recordingActive && !recordingPending) {
            openRecordModal();
            return;
        }
        try {
            const result = await stopRecordingFlow();
            if (!result || !result.ok) console.error('[tray] stop recording failed:', result?.error || 'unknown error');
        } catch (err) {
            console.error('[tray] stop recording failed:', err);
        }
    }

    function toggleScriptFromTray() {
        if (scripts.isRunning()) {
            stopCurrentScript();
            return;
        }
        if (!scripts.hasSelectedScript()) return;
        try {
            startSelectedScript();
        } catch (err) {
            console.error('[tray] start script failed:', err);
        }
    }

    function installUpdateFromTray() {
        const result = installUpdate();
        if (result && result.ok) return;
        dialog.showMessageBox({
            type: 'warning',
            title: 'EasyKM',
            message: (result && result.error) || '重启更新失败',
            buttons: ['确定'],
            noLink: true,
        }).catch(() => {});
    }

    function buildTrayMenu() {
        const running = scripts.isRunning();
        const selected = scripts.hasSelectedScript();
        const updateState = updater.getState();
        const updateLabel = updateState.releaseName
            ? `重启并更新（${updateState.releaseName}）`
            : '重启并更新';
        const scriptLabel = running
            ? `停止脚本(${hotkeys.stop})`
            : selected
                ? `启动脚本(${hotkeys.start})`
                : '启动脚本（禁用）';
        const recordLabel = recordingActive || recordingPending
            ? `停止录制(${hotkeys.recordStop})`
            : `录制脚本(${hotkeys.recordStart})`;

        return Menu.buildFromTemplate([
            { label: '打开窗口', click: showMainWindow },
            { label: '取点取色', click: showColorPickerWindow },
            { label: '设置', click: showSettingsWindow },
            { label: '反馈与建议', click: openFeedbackDialog },
            { type: 'separator' },
            {
                label: scriptLabel,
                enabled: running || selected,
                click: toggleScriptFromTray,
            },
            { label: recordLabel, click: toggleRecordingFromTray },
            ...(updateState.status === 'downloaded'
                ? [
                    { type: 'separator' },
                    {
                        label: updateLabel,
                        enabled: !running && !recordingActive && !recordingPending,
                        click: installUpdateFromTray,
                    },
                ]
                : []),
            { type: 'separator' },
            {
                label: '退出',
                click: () => requestAppQuit('tray'),
            },
        ]);
    }

    function refreshTrayMenu() {
        if (tray && !tray.isDestroyed()) tray.setContextMenu(buildTrayMenu());
    }

    function createTray() {
        const img = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 });
        tray = new Tray(img);
        tray.setToolTip('EasyKM');
        tray.setContextMenu(buildTrayMenu());
        // 左键单击直接打开窗口（右键才是菜单）
        tray.on('click', showMainWindow);
    }

    const createWindow = () => {
        const win = new BrowserWindow({
            width: 420,
            height: 320,
            show: !launchedHidden,
            resizable: true,
            center: true,
            icon: iconPath(),
            title: `EasyKM ${app.getVersion()}`,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        })
        mainWindow = win;
        centerMainWindow();

        // 阻止页面 <title> 覆盖窗口标题，保留带版本号的标题。
        win.on('page-title-updated', (event) => event.preventDefault());

        // 手动拖拽改变窗口大小后（拖拽结束时触发一次）重新居中。
        win.on('resized', () => {
            if (win === mainWindow) centerMainWindow();
        });

        // 点 X 不退出应用，隐藏到托盘；真正退出只走托盘菜单的「退出」
        win.on('close', (e) => {
            if (!isQuitting) {
                e.preventDefault();
                win.hide();
            }
        });

        if (devServerUrl) {
            win.loadURL(devServerUrl)
        } else {
            win.loadFile(path.join(__dirname, `../renderer/${rendererName}/index.html`))
        }
    }

    // 组装本地控制接口处理器：全部复用主进程现有闭包函数，不复制业务逻辑。
    function buildControlHandler() {
        return createControlHandler({
            app,
            settings,
            customScripts,
            scripts,
            easykm,
            logServer,
            commandDialog,
            isAdmin,
            getRuntimeState,
            getControlPort,
            broadcastScriptsChanged,
            broadcastSelection: broadcastSelectionChanged,
            refreshTrayMenu,
            updateHotkeysSetting,
            setSettingByKey,
            getSettingsPayload,
            getUpdateState: () => updater.getState(),
            prepareRecordingFlow,
            stopRecordingFlow,
            startSelectedScript,
            stopCurrentScript,
            showMainWindow,
            hideMainWindow,
            showSettingsWindow,
            showColorPickerWindow,
            requestAppQuit,
            restartAsAdmin,
            getScreenInfo,
            getWindowInfo: getPickerWindowInfo,
            windowPayload: pickerWindowPayload,
            windowAction: windowActionForHwnd,
            respondDialog: commandDialog.respond,
        });
    }

    app.whenReady().then(async () => {
        // 启动前单实例协调：保持唯一一个最新版本运行。
        // userData 被显式隔离（EASYKM_USER_DATA_DIR）时只在隔离目录内互斥。
        const coord = userDataIsolated
            ? singleInstance.coordinateIsolatedStartup({ userDataDir: app.getPath('userData') })
            : singleInstance.coordinateStartup({
                userDataDir: app.getPath('userData'),
                version: app.getVersion(),
                exePath: process.execPath,
                isPackaged: app.isPackaged,
                appRoot: app.getAppPath(),
            });
        if (coord.action === 'exit') {
            console.log(`[single-instance] exit current instance: ${coord.reason}`);
            app.exit(0);
            return;
        }
        if (coord.action === 'error') {
            console.error('[single-instance]', coord.message);
            try {
                await dialog.showMessageBox({
                    type: 'error',
                    title: 'EasyKM',
                    message: coord.message,
                    buttons: ['确定'],
                    noLink: true,
                });
            } catch (_) { /* ignore */ }
            app.exit(1);
            return;
        }
        instanceLockPath = coord.lockPath;
        console.log(`[single-instance] acquired lock pid=${process.pid} version=${app.getVersion()}`);
        syncAutoStartRegistration();
        startShutdownRequestListener();
        stopInstallerWatcher = startInstallerWatcher({
            onDetected: () => requestAppQuit('installer-detected'),
        });

        const saved = settings.get();
        // 不在程序启动时自动开启日志服务：每次启动默认关闭，「启动日志」只在设置页里手动控制。
        if (saved.logEnabled === true) settings.save({ logEnabled: false });
        console.log('[log] HTTP 日志服务未开启（可在设置页「启动日志」中开启）');
        easykm.startNative(saved.backend);
        const hotkeyResult = applyHotkeys(
            saved.recordStartHotkey,
            saved.recordStopHotkey,
            saved.startHotkey,
            saved.stopHotkey,
            saved.pickerToggleHotkey
        );
        if (!hotkeyResult.ok) restoreDefaultHotkeys();
        createWindow()
        createTray()
        startScriptsFileWatcher()
        // 清理上次安装目录迁移遗留的临时辅助程序；迁移后新启动的实例里辅助程序
        // 可能仍在收尾，延迟再清一次。
        installLocation.cleanupTempHelpers();
        const tempCleanupTimer = setTimeout(() => installLocation.cleanupTempHelpers(), 15000);
        if (typeof tempCleanupTimer.unref === 'function') tempCleanupTimer.unref();
        try {
            const state = await controlServer.start({
                userDataDir: app.getPath('userData'),
                version: app.getVersion(),
                handler: buildControlHandler(),
            });
            console.log(`[control] 本机 CLI 控制接口已启动：http://127.0.0.1:${state.port} (pid=${process.pid})`);
        } catch (err) {
            console.error('[control] 本机 CLI 控制接口启动失败:', err && err.message ? err.message : err);
        }
        // 延迟检查更新；失败不弹窗，只在设置页状态里体现，也不影响继续使用。
        updater.start();
    })

    app.on('window-all-closed', () => {
        app.quit()
    })

    // 主进程退出前先关闭 C++ 子进程（发 shutdown 让 C++ 端 closedevice()）
    app.on('before-quit', () => {
        prepareForQuit();
    })

    app.on('will-quit', () => {
        globalShortcut.unregisterAll();
        singleInstance.releaseLock(instanceLockPath);
        instanceLockPath = null;
    })
}
