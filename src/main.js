const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut } = require('electron/main')
const path = require('node:path')
const { createEasyKM } = require('./main/initEasyKM')
const { createBaseScripts } = require('./main/baseScript')

// 判断是否是 Squirrel 安装器的启动事件，如果是，则退出应用程序
if (require('electron-squirrel-startup')) {
    app.quit();
} else {
    Menu.setApplicationMenu(null); // 隐藏菜单栏

    const easykm = createEasyKM();
    const scripts = createBaseScripts(easykm);

    // IPC：渲染进程 → 主进程 → C++ 子进程
    ipcMain.handle('native:invoke', async (_event, method, params) => {
        try {
            const result = await easykm.invokeNative(method, params || {});
            return { ok: true, result };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('native:status', () => easykm.getStatus());

    // 基础脚本 IPC：连续点击 / 连续按键（同一函数做开关）
    ipcMain.handle('spamMouseClick', async (_event, mouseButton, intervalMs, delay, durationMs) => {
        try {
            return { ok: true, ...scripts.spamMouseClick(mouseButton, intervalMs, delay, durationMs) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('spamKeyPress', async (_event, key, intervalMs, delay, durationMs) => {
        try {
            return { ok: true, ...scripts.spamKeyPress(key, intervalMs, delay, durationMs) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('setSelectedScript', async (_event, kind) => {
        try {
            return { ok: true, ...scripts.setSelectedScript(kind) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('getSelectedScript', () => ({
        ok: true,
        selected: scripts.getSelectedScript(),
    }));

    // 只保存参数不启动：页面参数变化时调用，使按钮启动与 F7 使用同一份配置
    ipcMain.handle('configureScript', async (_event, kind, params) => {
        try {
            return { ok: true, ...scripts.configureScript(kind, params) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // 页面按钮：与 F7/F8 走完全相同的后台逻辑
    ipcMain.handle('startSelected', async () => {
        try {
            const ret = scripts.startSelected();
            // 启动成功后隐藏窗口到托盘（脚本继续在后台运行）
            if (ret && ret.started) hideMainWindow();
            return { ok: true, ...ret };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('stopCurrent', async () => ({
        ok: true,
        stopped: scripts.stopCurrent(),
    }));

    // 窗口尺寸自适应：渲染层报告内容尺寸，主进程据此调整窗口内容区域
    ipcMain.handle('window:resize', async (_event, width, height) => {
        try {
            const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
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

    function registerGlobalShortcuts() {
        const f7 = globalShortcut.register('F7', () => {
            try {
                const ret = scripts.startSelected();
                console.log('[hotkey] F7 start:', ret);
                // 与页面「启动」按钮一致：启动成功后隐藏窗口到托盘
                if (ret && ret.started) hideMainWindow();
            } catch (err) {
                console.error('[hotkey] F7 failed:', err);
            }
        });
        const f8 = globalShortcut.register('F8', () => {
            const stopped = scripts.stopCurrent();
            console.log('[hotkey] F8 stop:', stopped);
        });
        if (!f7) console.error('[hotkey] failed to register F7 (may be taken by another app)');
        if (!f8) console.error('[hotkey] failed to register F8 (may be taken by another app)');
        if (f7 && f8) console.log('[hotkey] F7 = start, F8 = stop');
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

    function createTray() {
        const img = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 });
        tray = new Tray(img);
        tray.setToolTip('EasyKM');
        const menu = Menu.buildFromTemplate([
            { label: '打开窗口', click: showMainWindow },
            { label: '停止脚本(F8)', click: () => scripts.stopCurrent() },
            { type: 'separator' },
            {
                label: '退出',
                click: () => {
                    isQuitting = true;
                    app.quit();
                },
            },
        ]);
        tray.setContextMenu(menu);
        // 左键单击直接打开窗口（右键才是菜单）
        tray.on('click', showMainWindow);
    }

    const createWindow = () => {
        const win = new BrowserWindow({
            width: 420,
            height: 320,
            resizable: true,
            icon: iconPath(),
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        })
        mainWindow = win;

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
        easykm.startNative();
        registerGlobalShortcuts();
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
        scripts.stopCurrent();
        easykm.shutdownNative();
    })

    app.on('will-quit', () => {
        globalShortcut.unregisterAll();
    })
}
