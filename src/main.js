const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut } = require('electron/main')
const path = require('node:path')
const { createEasyKM } = require('./main/initEasyKM')
const { createBaseScripts } = require('./main/baseScript')
const { createSettings } = require('./main/settings')
const { createCustomScripts } = require('./main/customScripts')
const { createRecorder, RECORDING_MODES } = require('./main/recorder')
const { createCommandDialog } = require('./main/commandDialog')
const { isAdmin } = require('./main/adminStatus')

// 判断是否是 Squirrel 安装器的启动事件，如果是，则退出应用程序
if (require('electron-squirrel-startup')) {
    app.quit();
} else {
    Menu.setApplicationMenu(null); // 隐藏菜单栏

    const easykm = createEasyKM();
    const settings = createSettings();
    const customScripts = createCustomScripts();
    const recorder = createRecorder();
    let recordingActive = false;
    let recordingPending = null;
    let recordingModalActive = false;
    easykm.onNativeEvent('record', (event) => recorder.push(event));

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

    function currentSettingsPayload() {
        return {
            ok: true,
            settings: settings.get(),
            hotkeys: { ...hotkeys },
            backend: easykm.getBackendInfo(),
            scriptRunning: scripts.isRunning(),
            hotkeyOptions: settings.HOTKEY_OPTIONS,
            isAdmin: isAdmin(),
        };
    }

    function broadcastSettingsChanged() {
        broadcast('settings:changed', {
            settings: settings.get(),
            hotkeys: { ...hotkeys },
            backend: easykm.getBackendInfo(),
            scriptRunning: scripts.isRunning(),
            isAdmin: isAdmin(),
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
    }, customScripts, {
        requestDialog: commandDialog.request,
        cancelDialog: commandDialog.cancelAll,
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
            if (!mainWindow || mainWindow.isDestroyed()) return;
            if (!mainWindow.isVisible()) showMainWindow();
            mainWindow.webContents.send('script:finished', {
                status,
                message: String(error || ''),
            });
        },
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

    ipcMain.handle('customScripts:update', async (_event, source, id, patch) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能修改脚本' };
        try {
            return { ok: true, script: customScripts.update(source, id, patch || {}) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('customScripts:remove', async (_event, source, id) => {
        if (scripts.isRunning()) return { ok: false, error: '脚本运行中不能删除脚本' };
        try {
            return { ok: true, ...customScripts.remove(source, id) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // ── 录制流程 ──────────────────────────────────────────
    function hotkeyToVk(key) {
        const match = /^F(\d{1,2})$/.exec(String(key || ''));
        return match ? 111 + Number(match[1]) : null;
    }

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
        const excludedVks = [
            hotkeyToVk(settingsNow.recordStartHotkey),
            hotkeyToVk(settingsNow.recordStopHotkey),
        ].filter((vk) => vk !== null);

        const ret = await easykm.invokeNative('startRecording', { excludedVks });
        if (pending.cancelled) {
            // 停止后可能已经开始了新的录制，不能再关闭新录制的 native 钩子。
            if (!recordingActive) {
                try { await easykm.invokeNative('stopRecording'); } catch (_) {}
            }
            return { ok: true, started: false, cancelled: true };
        }
        if (!ret || ret.ok === false) throw new Error(ret?.error || '启动录制失败');

        recorder.begin(pending.name, pending.mode);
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

    async function stopRecordingFlow() {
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

        try {
            const created = customScripts.create(result.name);
            const script = customScripts.update(created.source, created.id, {
                name: created.name,
                settings: created.settings,
                commands: result.commands,
            });
            scripts.setSelectedScript({ type: 'custom', source: script.source, id: script.id });
            refreshTrayMenu();
            broadcast('recording:finished', { created: true, script });
            return { ok: true, stopped: true, created: true, script };
        } catch (err) {
            broadcast('recording:finished', { created: false, error: err.message });
            return { ok: false, error: err.message };
        }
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

    // 窗口尺寸自适应：渲染层报告内容尺寸，主进程据此调整窗口内容区域
    ipcMain.handle('window:resize', async (event, width, height) => {
        try {
            const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
            if (!win || !Number.isFinite(width) || !Number.isFinite(height)) {
                return { ok: false };
            }
            const w = Math.round(width)
            const h = Math.round(height)
            win.setContentSize(w, h);
            return { ok: true };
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
    };

    function recordingStartAction() {
        if (recordingActive || recordingPending) return;
        if (recordingModalActive) {
            broadcastToMainWindow('recording:start-hotkey');
            return;
        }
        // 主窗口隐藏或关闭到托盘时，F5 仍然可以打开录制弹窗。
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
    }

    function validateHotkeys(recordStartKey, recordStopKey, startKey, stopKey) {
        const keys = [
            ['录制启动', recordStartKey],
            ['录制停止', recordStopKey],
            ['脚本启动', startKey],
            ['脚本停止', stopKey],
        ];
        if (keys.some(([, key]) => !settings.HOTKEY_OPTIONS.includes(key))) {
            return { ok: false, reason: '快捷键只能是 F1 到 F12 中的单个按键' };
        }
        if (new Set(keys.map(([, key]) => key)).size !== keys.length) {
            return { ok: false, reason: '四个快捷键不能重复' };
        }

        // 探测前先释放本应用已有的注册，避免 F7/F8 等原有快捷键
        // 让 validate 阶段直接失败，再在清理时把真正的启动/停止键一起注销。
        globalShortcut.unregisterAll();
        for (const [label, key] of keys) {
            const probe = () => {};
            if (!globalShortcut.register(key, probe)) {
                globalShortcut.unregisterAll();
                return { ok: false, reason: `${label}键 ${key} 已被其他程序占用或不可用` };
            }
        }
        globalShortcut.unregisterAll();
        return { ok: true };
    }

    function applyHotkeys(recordStartKey, recordStopKey, startKey, stopKey) {
        const previousHotkeys = { ...hotkeys };
        const validation = validateHotkeys(recordStartKey, recordStopKey, startKey, stopKey);
        if (!validation.ok) {
            // 校验失败时恢复进入本次修改前的快捷键集合。
            hotkeys = previousHotkeys;
            registerHotkeys();
            return validation;
        }
        hotkeys = {
            recordStart: recordStartKey,
            recordStop: recordStopKey,
            start: startKey,
            stop: stopKey,
        };
        registerHotkeys();
        console.log(`[hotkey] ${hotkeys.recordStart}=录制启动, ${hotkeys.recordStop}=录制停止, ${hotkeys.start}=脚本启动, ${hotkeys.stop}=脚本停止`);
        return { ok: true, hotkeys: { ...hotkeys } };
    }

    function restoreDefaultHotkeys() {
        const d = settings.DEFAULTS;
        const ret = applyHotkeys(d.recordStartHotkey, d.recordStopHotkey, d.startHotkey, d.stopHotkey);
        if (ret.ok) {
            settings.save({
                recordStartHotkey: d.recordStartHotkey,
                recordStopHotkey: d.recordStopHotkey,
                startHotkey: d.startHotkey,
                stopHotkey: d.stopHotkey,
            });
            broadcastSettingsChanged();
        }
        return ret;
    }

    // ── 设置 IPC ────────────────────────────────────────
    ipcMain.handle('settings:get', async () => {
        try {
            await easykm.waitForReady(3000);
            return currentSettingsPayload();
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 修改快捷键：verification 靠真实 register；失败则回退默认键。
    ipcMain.handle('settings:setHotkeys', async (_event, recordStartKey, recordStopKey, startKey, stopKey) => {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        if (recordingActive || recordingPending) {
            return { ok: false, error: '录制中不能修改设置', settings: settings.get() };
        }
        const ret = applyHotkeys(recordStartKey, recordStopKey, startKey, stopKey);
        if (!ret.ok) {
            const fallback = restoreDefaultHotkeys();
            refreshTrayMenu();
            return {
                ok: false,
                error: ret.reason,
                hotkeys: { ...hotkeys },
                settings: settings.get(),
            };
        }
        settings.save({
            recordStartHotkey: recordStartKey,
            recordStopHotkey: recordStopKey,
            startHotkey: startKey,
            stopHotkey: stopKey,
        });
        refreshTrayMenu();
        broadcastSettingsChanged();
        return { ok: true, hotkeys: { ...hotkeys }, settings: settings.get() };
    });

    ipcMain.handle('settings:setHideWindowOnRun', async (_event, value) => {
        if (scripts.isRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置', settings: settings.get() };
        }
        settings.save({ hideWindowOnRun: !!value });
        // 设置窗口保存后重建一次全局热键，避免任何窗口切换/焦点变化
        // 让已注册的启动/停止键失效；按钮路径不受影响，但快捷键路径必须保持一致。
        registerHotkeys();
        broadcastSettingsChanged();
        return { ok: true, settings: settings.get() };
    });

    ipcMain.handle('settings:setBackend', async (_event, backend) => {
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
        settings.save({ backend: ret.backend });
        registerHotkeys();
        broadcastSettingsChanged();
        return { ok: true, backend: ret.info };
    });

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
    let tray = null;
    let isQuitting = false;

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

    function showMainWindow() {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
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

    function buildTrayMenu() {
        const running = scripts.isRunning();
        const selected = scripts.hasSelectedScript();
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
            { label: '设置', click: showSettingsWindow },
            { type: 'separator' },
            {
                label: scriptLabel,
                enabled: running || selected,
                click: toggleScriptFromTray,
            },
            { label: recordLabel, click: toggleRecordingFromTray },
            { type: 'separator' },
            {
                label: '退出',
                click: () => {
                    isQuitting = true;
                    app.quit();
                },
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
            resizable: true,
            icon: iconPath(),
            title: `EasyKM ${app.getVersion()}`,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        })
        mainWindow = win;

        // 阻止页面 <title> 覆盖窗口标题，保留带版本号的标题。
        win.on('page-title-updated', (event) => event.preventDefault());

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

    app.whenReady().then(() => {
        const saved = settings.get();
        easykm.startNative(saved.backend);
        const hotkeyResult = applyHotkeys(
            saved.recordStartHotkey,
            saved.recordStopHotkey,
            saved.startHotkey,
            saved.stopHotkey
        );
        if (!hotkeyResult.ok) restoreDefaultHotkeys();
        createWindow()
        createTray()

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createWindow()
            }
        })
    })

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit()
        }
    })

    // 主进程退出前先关闭 C++ 子进程（发 shutdown 让 C++ 端 closedevice()）
    app.on('before-quit', () => {
        isQuitting = true; // 让 close 事件放行，窗口正常销毁
        scripts.stopCurrent('silent');
        if (recordingActive) {
            recorder.cancel();
            easykm.invokeNative('stopRecording').catch(() => {});
        }
        easykm.shutdownNative();
    })

    app.on('will-quit', () => {
        globalShortcut.unregisterAll();
    })
}
