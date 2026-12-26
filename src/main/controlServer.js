// 本地受控接口：只监听 127.0.0.1 的随机端口，使用 userData 下 control.json 里的随机令牌鉴权。
// 仅用于本机 CLI / Agent 调用，不暴露到局域网，也不沿用日志服务的 0.0.0.0 无鉴权方式。
//
// 协议：
//   POST /api/rpc  Authorization: Bearer <token>   body: { op, payload }
//   GET  /api/health Authorization: Bearer <token>
// 所有响应为 JSON；RPC 业务失败通过 { ok: false, error } 返回（HTTP 200）。

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CONTROL_FILE = 'control.json';
const HOST = '127.0.0.1';
const MAX_BODY_BYTES = 20 * 1024 * 1024;

function controlFilePath(userDataDir) {
    return path.join(userDataDir, CONTROL_FILE);
}

function writeControlFile(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
    try {
        fs.chmodSync(tmp, 0o600);
    } catch (_) { /* Windows 上 chmod 可能无效，不影响功能 */ }
    fs.renameSync(tmp, filePath);
}

function readControlFile(filePath) {
    try {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!raw || typeof raw !== 'object') return null;
        if (!Number.isInteger(raw.port) || raw.port <= 0 || raw.port > 65535) return null;
        if (typeof raw.token !== 'string' || raw.token.length < 16) return null;
        if (!Number.isInteger(raw.pid) || raw.pid <= 0) return null;
        return raw;
    } catch (_) {
        return null;
    }
}

function removeControlFileIfOwned(filePath, owner) {
    try {
        const current = readControlFile(filePath);
        if (!current) return;
        if (owner && (current.pid !== owner.pid || current.token !== owner.token)) return;
        fs.unlinkSync(filePath);
    } catch (_) { /* ignore */ }
}

function createControlServer() {
    let server = null;
    let port = 0;
    let token = '';
    let version = '';
    let startedAt = 0;
    let infoPath = '';
    let userDataDir = '';
    let handler = null;

    function sendJson(res, statusCode, payload) {
        let body;
        try {
            body = JSON.stringify(payload);
        } catch (err) {
            body = JSON.stringify({ ok: false, error: `响应序列化失败：${err.message || err}` });
        }
        res.writeHead(statusCode, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Length': Buffer.byteLength(body),
            Connection: 'close',
        });
        res.end(body);
    }

    function authorized(req) {
        const header = String(req.headers.authorization || '');
        const expected = `Bearer ${token}`;
        if (header.length !== expected.length) return false;
        try {
            return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
        } catch (_) {
            return false;
        }
    }

    function readBody(req) {
        return new Promise((resolve, reject) => {
            let size = 0;
            const chunks = [];
            let done = false;
            const finish = (err, value) => {
                if (done) return;
                done = true;
                if (err) reject(err); else resolve(value);
            };
            req.on('data', (chunk) => {
                size += chunk.length;
                if (size > MAX_BODY_BYTES) {
                    finish(Object.assign(new Error('请求体过大'), { statusCode: 413 }));
                    req.destroy();
                    return;
                }
                chunks.push(chunk);
            });
            req.on('end', () => {
                if (size === 0) return finish(null, '');
                finish(null, Buffer.concat(chunks).toString('utf8'));
            });
            req.on('error', (err) => finish(err));
            req.on('aborted', () => finish(Object.assign(new Error('请求已中断'), { statusCode: 400 })));
        });
    }

    async function onRequest(req, res) {
        try {
            let url;
            try {
                url = new URL(req.url || '/', 'http://127.0.0.1');
            } catch (_) {
                sendJson(res, 400, { ok: false, error: 'Bad Request' });
                return;
            }
            if (url.pathname !== '/api/rpc' && url.pathname !== '/api/health') {
                sendJson(res, 404, { ok: false, error: 'Not Found' });
                return;
            }
            if (!authorized(req)) {
                sendJson(res, 401, { ok: false, error: 'Unauthorized' });
                return;
            }
            if (url.pathname === '/api/health') {
                if (req.method !== 'GET' && req.method !== 'HEAD') {
                    sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
                    return;
                }
                sendJson(res, 200, {
                    ok: true,
                    protocol: 1,
                    pid: process.pid,
                    version,
                    port,
                    startedAt,
                    rpc: typeof handler === 'function',
                });
                return;
            }
            if (req.method !== 'POST') {
                sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
                return;
            }
            const raw = await readBody(req);
            let message;
            try {
                message = raw ? JSON.parse(raw) : null;
            } catch (_) {
                sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
                return;
            }
            if (!message || typeof message !== 'object' || typeof message.op !== 'string' || !message.op) {
                sendJson(res, 400, { ok: false, error: '缺少 op' });
                return;
            }
            if (typeof handler !== 'function') {
                sendJson(res, 200, { ok: false, error: '控制接口处理器未就绪' });
                return;
            }
            let result;
            try {
                result = await handler(message.op, message.payload && typeof message.payload === 'object' ? message.payload : {});
            } catch (err) {
                result = { ok: false, error: err && err.message ? err.message : String(err) };
            }
            if (!result || typeof result !== 'object') result = { ok: true, value: result === undefined ? null : result };
            sendJson(res, 200, result);
        } catch (err) {
            if (!res.headersSent) sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
            else {
                try { res.end(); } catch (_) { /* ignore */ }
            }
        }
    }

    async function start(options = {}) {
        await stop();
        userDataDir = String(options.userDataDir || '');
        handler = options.handler;
        version = String(options.version || '');
        token = crypto.randomBytes(32).toString('hex');
        infoPath = controlFilePath(userDataDir);
        await new Promise((resolve, reject) => {
            const srv = http.createServer(onRequest);
            const onError = (err) => {
                srv.removeListener('listening', onListening);
                reject(err);
            };
            const onListening = () => {
                srv.removeListener('error', onError);
                server = srv;
                server.on('error', (err) => console.error('[control] server error:', err.message || err));
                resolve();
            };
            srv.once('error', onError);
            srv.once('listening', onListening);
            srv.listen({ port: 0, host: HOST, exclusive: true });
        });
        port = server.address().port;
        startedAt = Date.now();
        try {
            writeControlFile(infoPath, {
                protocol: 1,
                pid: process.pid,
                port,
                token,
                version,
                startedAt,
            });
        } catch (err) {
            await stop();
            throw new Error(`写入控制接口信息失败：${err.message || err}`);
        }
        return getState();
    }

    async function stop() {
        if (infoPath) {
            removeControlFileIfOwned(infoPath, { pid: process.pid, token });
            infoPath = '';
        }
        const srv = server;
        server = null;
        port = 0;
        token = '';
        startedAt = 0;
        handler = null;
        if (!srv) return;
        await new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                resolve();
            };
            try { srv.close(finish); } catch (_) { finish(); }
            if (typeof srv.closeAllConnections === 'function') {
                try { srv.closeAllConnections(); } catch (_) { /* ignore */ }
            }
            const timer = setTimeout(finish, 500);
            if (typeof timer.unref === 'function') timer.unref();
        });
    }

    function getState() {
        return { pid: process.pid, port, version, startedAt, listening: !!server };
    }

    return { start, stop, getState };
}

module.exports = {
    createControlServer,
    controlFilePath,
    readControlFile,
    removeControlFileIfOwned,
    CONTROL_FILE,
    HOST,
    MAX_BODY_BYTES,
};
