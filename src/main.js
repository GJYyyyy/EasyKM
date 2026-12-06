const { app, BrowserWindow, ipcMain, Menu, globalShortcut } = require('electron/main')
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

    function registerGlobalShortcuts() {
        const f7 = globalShortcut.register('F7', () => {
            try {
                const ret = scripts.startSelected();
                console.log('[hotkey] F7 start:', ret);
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

    const createWindow = () => {
        const win = new BrowserWindow({
            width: 900,
            height: 640,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs')
            }
        })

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
        scripts.stopCurrent();
        easykm.shutdownNative();
    })

    app.on('will-quit', () => {
        globalShortcut.unregisterAll();
    })
}
