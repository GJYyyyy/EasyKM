const { app, BrowserWindow, ipcMain, Menu } = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

// 判断是否是 Squirrel 安装器的启动事件，如果是，则退出应用程序
if (require('electron-squirrel-startup')) {
    app.quit();
} else {

    Menu.setApplicationMenu(null); // 隐藏菜单栏

    // ── C++ 子进程管理 ─────────────────────────────────────────
    let nativeProc = null;
    let nativeReady = false;
    let nextId = 1;
    const pending = new Map();       // id -> { resolve, reject, timer }
    let stdoutBuffer = '';

    function nativeExePath() {
        const exeName = 'easymkm-native.exe';
        if (app.isPackaged) {
            // 打包后：forge.config.js 用 extraResource 放到 Resources/ 根目录
            return path.join(process.resourcesPath, exeName);
        }
        // 开发模式：优先使用 Debug 构建（带 PDB 符号，可断点调试）
        const debugExe = path.join(__dirname, 'native', 'build-debug', exeName);
        if (fs.existsSync(debugExe)) {
            console.log('[native] using DEBUG build (symbols available)');
            return debugExe;
        }
        // 回退到 Release 构建
        return path.join(__dirname, 'native', 'build', exeName);
    }

    function handleNativeLine(line) {
        if (!line) return;
        let msg;
        try {
            msg = JSON.parse(line);
        } catch (e) {
            console.error('[native] invalid JSON:', line);
            return;
        }

        // 先消费 ready 事件（启动时的第一条输出）
        if (msg.event === 'ready') {
            nativeReady = true;
            console.log(`[native] ready, backend = ${msg.backend}`);
            return;
        }

        const entry = pending.get(msg.id);
        if (!entry) {
            console.warn('[native] no pending request for id', msg.id, msg);
            return;
        }
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'native error'));
    }

    function startNative() {
        const exe = nativeExePath();
        console.log('[native] spawning', exe);
        nativeProc = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'] });

        nativeProc.stdout.setEncoding('utf8');
        nativeProc.stdout.on('data', (chunk) => {
            stdoutBuffer += chunk;
            let idx;
            while ((idx = stdoutBuffer.indexOf('\n')) >= 0) {
                const line = stdoutBuffer.slice(0, idx).trim();
                stdoutBuffer = stdoutBuffer.slice(idx + 1);
                handleNativeLine(line);
            }
        });

        nativeProc.stderr.setEncoding('utf8');
        nativeProc.stderr.on('data', (chunk) => {
            process.stderr.write(`[native] ${chunk}`);
        });

        nativeProc.on('exit', (code, signal) => {
            console.log(`[native] exited code=${code} signal=${signal}`);
            nativeProc = null;
            nativeReady = false;
            // 拒绝所有未完成请求
            for (const [id, entry] of pending) {
                clearTimeout(entry.timer);
                entry.reject(new Error('native process exited'));
            }
            pending.clear();
        });

        nativeProc.on('error', (err) => {
            console.error('[native] spawn error:', err);
        });
    }

    function invokeNative(method, params = {}, timeoutMs = 5000) {
        return new Promise((resolve, reject) => {
            if (!nativeProc || !nativeReady) {
                return reject(new Error('native process not ready'));
            }
            const id = nextId++;
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`native request timeout: ${method}`));
            }, timeoutMs);
            pending.set(id, { resolve, reject, timer });
            nativeProc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
        });
    }

    function shutdownNative() {
        if (!nativeProc) return;
        const proc = nativeProc;
        nativeProc = null;
        nativeReady = false;
        try { proc.stdin.write(JSON.stringify({ id: -1, method: 'shutdown', params: {} }) + '\n'); } catch (e) { /* ignore */ }
        // 兜底：2 秒后强杀（C++ 正常收到 shutdown 会自行退出）
        const timer = setTimeout(() => { if (!proc.killed) proc.kill(); }, 2000);
        proc.once('exit', () => clearTimeout(timer));
    }

    // IPC：渲染进程 → 主进程 → C++ 子进程
    ipcMain.handle('native:invoke', async (_event, method, params) => {
        try {
            const result = await invokeNative(method, params || {});
            return { ok: true, result };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('native:status', () => ({
        running: !!nativeProc,
        ready: nativeReady,
    }));

    const createWindow = () => {
        const win = new BrowserWindow({
            width: 800,
            height: 600,
            webPreferences: {
                preload: path.join(__dirname, 'preload.js')
            }
        })

        win.loadFile(path.join(__dirname, './renderer/index.html'))
    }

    app.whenReady().then(() => {
        startNative();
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
        shutdownNative();
    })
}
