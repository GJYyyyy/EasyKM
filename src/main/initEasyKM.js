const { app } = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

// 只负责 C++ 子进程的生命周期与 JSON-RPC 调用。
// IPC 注册、窗口管理、脚本逻辑都由调用方负责。
function createEasyKM(options = {}) {
    const onLog = typeof options.onLog === 'function' ? options.onLog : null;
    let nativeProc = null;
    let nativeReady = false;
    let nextId = 1;
    const pending = new Map();       // id -> { resolve, reject, timer, method }
    let stdoutBuffer = '';
    let stderrBuffer = '';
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

    // 日志只保留在内存中，供本地 HTTP 日志页实时查看 native 输出；回调异常不影响主流程。
    function emitLog(entry) {
        if (!onLog) return;
        try { onLog(entry); } catch (_) { /* 忽略日志回调异常 */ }
    }

    function compactJson(value, maxLen = 1200) {
        let text;
        try {
            text = typeof value === 'string' ? value : JSON.stringify(value);
        } catch (_) {
            text = String(value);
        }
        if (text === undefined) text = String(value);
        return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
    }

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
        const debugExe = path.join(appRoot, 'src', 'native', 'build-debug', exeName);
        const releaseExe = path.join(appRoot, 'src', 'native', 'build', exeName);
        // 两个构建都存在时取修改时间较新的一个：避免只重新编译了一边时
        // 误用到旧构建（例如重新 build:native 后仍跑旧的 Debug 二进制）。
        const candidates = [
            { kind: 'DEBUG', file: debugExe },
            { kind: 'RELEASE', file: releaseExe },
        ].filter((c) => fs.existsSync(c.file));
        if (candidates.length === 0) return releaseExe;
        let picked = candidates[0];
        if (candidates.length > 1) {
            try {
                const m0 = fs.statSync(candidates[0].file).mtimeMs;
                const m1 = fs.statSync(candidates[1].file).mtimeMs;
                if (m1 > m0) picked = candidates[1];
            } catch (_) { /* 读取时间失败时按默认顺序 */ }
        }
        try {
            const st = fs.statSync(picked.file);
            console.log(`[native] using ${picked.kind} build: ${picked.file} (mtime ${new Date(st.mtimeMs).toISOString()})`);
        } catch (_) {
            console.log(`[native] using ${picked.kind} build: ${picked.file}`);
        }
        return picked.file;
    }

    function handleNativeLine(line) {
        if (!line) return;
        let msg;
        try {
            msg = JSON.parse(line);
        } catch (e) {
            console.error('[native] invalid JSON:', line);
            emitLog({ kind: 'stdout', text: `无法解析的输出：${compactJson(line)}` });
            return;
        }

        // native 主动事件（ready / 录制事件）不是 RPC 响应
        if (msg.event && msg.event !== 'ready') {
            emitLog({ kind: 'event', event: msg.event, text: `${msg.event} ${compactJson(msg)}` });
            for (const handler of eventHandlers.get(msg.event) || []) {
                try { handler(msg); } catch (err) { console.error('[native] event handler failed:', err); }
            }
            return;
        }

        // 首行是 ready 事件，不是 RPC 响应
        if (msg.event === 'ready') {
            emitLog({ kind: 'event', event: 'ready', text: `ready ${compactJson(msg)}` });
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
            emitLog({ kind: 'response', id: msg.id, text: `#${msg.id} 未匹配的响应 ${compactJson(msg)}` });
            return;
        }
        if (entry.timer) clearTimeout(entry.timer);
        pending.delete(msg.id);
        const payload = msg.ok ? msg.result : msg.error;
        emitLog({
            kind: 'response',
            id: msg.id,
            method: entry.method || '',
            ok: !!msg.ok,
            text: `#${msg.id} ${entry.method || '?'} ${msg.ok ? 'OK' : 'ERROR'} ${compactJson(payload)}`,
        });
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'native error'));
    }

    function startNative(backendPreference) {
        if (nativeProc) return;
        const pref = backendPreference === 'win32' ? 'win32' : 'gbil';
        backendInfo.preference = pref;
        const exe = nativeExePath();
        console.log('[native] spawning', exe, `--backend=${pref}`);
        emitLog({ kind: 'system', text: `启动 native：${exe} --backend=${pref}` });
        stderrBuffer = '';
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
            stderrBuffer += chunk;
            let idx;
            while ((idx = stderrBuffer.search(/\r?\n/)) >= 0) {
                const line = stderrBuffer.slice(0, idx).trim();
                const newlineLen = stderrBuffer[idx] === '\r' ? 2 : 1;
                stderrBuffer = stderrBuffer.slice(idx + newlineLen);
                if (line) emitLog({ kind: 'stderr', text: line });
            }
        });

        nativeProc.on('exit', (code, signal) => {
            if (stderrBuffer.trim()) {
                emitLog({ kind: 'stderr', text: stderrBuffer.trim() });
                stderrBuffer = '';
            }
            console.log(`[native] exited code=${code} signal=${signal}`);
            emitLog({ kind: 'system', text: `native 已退出 code=${code} signal=${signal}` });
            nativeProc = null;
            nativeReady = false;
            for (const [id, entry] of pending) {
                if (entry.timer) clearTimeout(entry.timer);
                entry.reject(new Error('native process exited'));
            }
            pending.clear();
        });

        nativeProc.on('error', (err) => {
            console.error('[native] spawn error:', err);
            emitLog({ kind: 'system', text: `native 启动失败：${err?.message || err}` });
        });
    }

    // 默认不设请求超时：native 串行执行命令，而多数命令的耗时由脚本参数决定
    // （例如移动延迟最大 800ms × 几十步的轨迹、长字符串输入）。固定 5s 超时会在
    // 命令仍在正常执行时误报 "native request timeout"，脚本提前报错但 native
    // 还在继续移动。需要超时的调用方可显式传 timeoutMs（0 表示不限时）；
    // native 进程退出时所有未完成请求会统一 reject。
    function invokeNative(method, params = {}, timeoutMs = 0) {
        return new Promise((resolve, reject) => {
            if (!nativeProc || !nativeReady) {
                return reject(new Error('native process not ready'));
            }
            const id = nextId++;
            let timer = null;
            if (timeoutMs > 0) {
                timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(`native request timeout: ${method}`));
                }, timeoutMs);
            }
            pending.set(id, { resolve, reject, timer, method });
            emitLog({
                kind: 'request',
                id,
                method,
                params,
                text: `#${id} ${method} ${compactJson(params)}`,
            });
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
