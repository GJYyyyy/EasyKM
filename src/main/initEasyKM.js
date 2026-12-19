const { app } = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

// 只负责 C++ 子进程的生命周期与 JSON-RPC 调用。
// IPC 注册、窗口管理、脚本逻辑都由调用方负责。
function createEasyKM() {
    let nativeProc = null;
    let nativeReady = false;
    let nextId = 1;
    const pending = new Map();       // id -> { resolve, reject, timer }
    let stdoutBuffer = '';
    const eventHandlers = new Map();
    let resolveReady = null;
    const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
    let backendInfo = {
        backend: null,
        hardware: false,
        dllAvailable: false,
        available: [],
        preference: 'gbil',
    };

    function nativeExePath() {
        const exeName = 'easymkm-native.exe';
        if (app.isPackaged) {
            // 打包后：forge.config.js 用 extraResource 放到 Resources/ 根目录
            return path.join(process.resourcesPath, exeName);
        }
        // 开发模式：Vite 会把 main.js 打包到 .vite/build/，
        // 此时 __dirname 是 .vite/build 而不是 src/main，不能再用它定位 native exe。
        // app.getAppPath() 在开发模式下始终指向项目根目录（package.json 所在处）。
        const appRoot = app.getAppPath();
        // 优先使用 Debug 构建（带 PDB 符号，可断点调试）
        const debugExe = path.join(appRoot, 'src', 'native', 'build-debug', exeName);
        if (fs.existsSync(debugExe)) {
            console.log('[native] using DEBUG build (symbols available)');
            return debugExe;
        }
        // 回退到 Release 构建
        return path.join(appRoot, 'src', 'native', 'build', exeName);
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

        // native 主动事件（ready / 录制事件）不是 RPC 响应
        if (msg.event && msg.event !== 'ready') {
            for (const handler of eventHandlers.get(msg.event) || []) {
                try { handler(msg); } catch (err) { console.error('[native] event handler failed:', err); }
            }
            return;
        }

        // 首行是 ready 事件，不是 RPC 响应
        if (msg.event === 'ready') {
            nativeReady = true;
            backendInfo = {
                backend: msg.backend || null,
                hardware: !!msg.hardware,
                dllAvailable: !!msg.dllAvailable,
                available: msg.hardware ? ['win32', 'gbil'] : ['win32'],
                preference: backendInfo.preference,
            };
            console.log(`[native] ready, backend = ${msg.backend}, hardware = ${backendInfo.hardware}`);
            if (resolveReady) { resolveReady(); resolveReady = null; }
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

    function startNative(backendPreference) {
        if (nativeProc) return;
        const pref = backendPreference === 'win32' ? 'win32' : 'gbil';
        backendInfo.preference = pref;
        const exe = nativeExePath();
        console.log('[native] spawning', exe, `--backend=${pref}`);
        nativeProc = spawn(exe, [`--backend=${pref}`], { stdio: ['pipe', 'pipe', 'pipe'] });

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
        try {
            proc.stdin.write(JSON.stringify({ id: -1, method: 'shutdown', params: {} }) + '\n');
        } catch (e) { /* ignore */ }
        const timer = setTimeout(() => { if (!proc.killed) proc.kill(); }, 2000);
        proc.once('exit', () => clearTimeout(timer));
    }

    async function waitForReady(timeoutMs = 3000) {
        if (nativeReady) return true;
        return await Promise.race([
            readyPromise.then(() => true),
            new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs)),
        ]);
    }

    function onNativeEvent(event, handler) {
        if (!eventHandlers.has(event)) eventHandlers.set(event, new Set());
        eventHandlers.get(event).add(handler);
        return () => eventHandlers.get(event)?.delete(handler);
    }

    function getBackendInfo() {
        return { ...backendInfo, ready: nativeReady };
    }

    async function refreshBackendInfo() {
        const info = await invokeNative('getbackendinfo');
        backendInfo = {
            backend: info.backend || null,
            hardware: !!info.hardware,
            dllAvailable: !!info.dllAvailable,
            available: Array.isArray(info.available) ? info.available : [],
            preference: info.preference || backendInfo.preference,
        };
        return getBackendInfo();
    }

    async function setBackend(backend) {
        const ret = await invokeNative('setbackend', { backend });
        // 无论切换成功还是静默降级，都以 native 返回的实缴后端为准。
        await refreshBackendInfo();
        return {
            ok: !!ret.ok,
            backend: ret.backend,
            reason: ret.reason || '',
            info: getBackendInfo(),
        };
    }

    // 读取屏幕坐标处的像素颜色。取色走 native 独立模块（GDI GetPixel），与键鼠后端无关。
    // 脚本取色命令与未来的手动取色窗口共用此封装，避免两处各写取色逻辑。
    // 成功返回 { r, g, b, a }（a 固定 255），失败时 native 返回 { ok:false, error }。
    async function getPixelColor(x, y) {
        return await invokeNative('getpixel', { x, y });
    }

    return {
        startNative,
        invokeNative,
        shutdownNative,
        waitForReady,
        onNativeEvent,
        getBackendInfo,
        refreshBackendInfo,
        setBackend,
        getPixelColor,
    };
}

module.exports = { createEasyKM };
