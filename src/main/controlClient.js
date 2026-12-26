// CLI 侧的控制接口客户端：读取 userData/control.json 并调用本机控制接口。
// 不依赖 Electron，便于单元测试。

const http = require('node:http');
const { controlFilePath, readControlFile } = require('./controlServer');

function makeError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
}

function isProcessAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return !!(err && err.code === 'EPERM');
    }
}

function requestRaw({ port, token, method = 'GET', path: reqPath, body, timeoutMs = 120000 }) {
    return new Promise((resolve, reject) => {
        const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
        const headers = {
            Authorization: `Bearer ${token}`,
            Connection: 'close',
        };
        if (payload) {
            headers['Content-Type'] = 'application/json; charset=utf-8';
            headers['Content-Length'] = payload.length;
        }
        const req = http.request({
            host: '127.0.0.1',
            port,
            method,
            path: reqPath,
            headers,
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                let data = null;
                try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
                resolve({ statusCode: res.statusCode, data, text });
            });
        });
        req.setTimeout(timeoutMs, () => {
            req.destroy(makeError('TIMEOUT', '控制接口请求超时'));
        });
        req.on('error', (err) => {
            if (err && err.code === 'TIMEOUT') reject(err);
            else reject(makeError('NOT_RUNNING', `无法连接 EasyKM 控制接口：${err && err.message ? err.message : err}`));
        });
        if (payload) req.write(payload);
        req.end();
    });
}

function readRunningInfo(userDataDir) {
    const infoPath = controlFilePath(userDataDir);
    const info = readControlFile(infoPath);
    if (!info) return null;
    return { ...info, filePath: infoPath, alive: isProcessAlive(info.pid) };
}

async function callControl({ userDataDir, op, payload = {}, timeoutMs = 120000 }) {
    const info = readRunningInfo(userDataDir);
    if (!info) {
        throw makeError('NOT_RUNNING', 'EasyKM 未在运行（未找到控制接口）。请先执行 "EasyKM.exe app start --hidden" 或启动 EasyKM。');
    }
    if (!info.alive) {
        throw makeError('NOT_RUNNING', 'EasyKM 控制接口信息已失效（进程未运行）。请重新启动 EasyKM。');
    }
    if (info.protocol !== undefined && info.protocol !== 1) {
        throw makeError('PROTOCOL', `不支持的控制接口协议版本：${info.protocol}`);
    }
    let ret;
    try {
        ret = await requestRaw({
            port: info.port,
            token: info.token,
            method: 'POST',
            path: '/api/rpc',
            body: { op, payload },
            timeoutMs,
        });
    } catch (err) {
        if (err.code === 'NOT_RUNNING') {
            throw makeError('NOT_RUNNING', 'EasyKM 未在运行或控制接口不可用。请先执行 "EasyKM.exe app start --hidden" 启动。');
        }
        throw err;
    }
    if (ret.statusCode === 401) {
        throw makeError('UNAUTHORIZED', '控制接口令牌无效（可能是旧实例或残留信息）。请重启 EasyKM 后重试。');
    }
    if (ret.statusCode === 404) {
        throw makeError('PROTOCOL', '控制接口路径不存在（EasyKM 版本可能不匹配）。');
    }
    if (ret.statusCode === 400) {
        throw makeError('BAD_REQUEST', (ret.data && ret.data.error) || '控制接口请求格式错误');
    }
    if (ret.statusCode === 413) {
        throw makeError('TOO_LARGE', '请求体过大');
    }
    if (ret.statusCode !== 200 || !ret.data || typeof ret.data !== 'object') {
        throw makeError('BAD_RESPONSE', `控制接口响应异常（HTTP ${ret.statusCode}）`);
    }
    return ret.data;
}

async function checkHealth({ userDataDir, timeoutMs = 1500 } = {}) {
    const info = readRunningInfo(userDataDir);
    if (!info || !info.alive) return { running: false };
    try {
        const ret = await requestRaw({
            port: info.port,
            token: info.token,
            method: 'GET',
            path: '/api/health',
            timeoutMs,
        });
        if (ret.statusCode === 200 && ret.data && ret.data.ok) {
            return { running: true, ...ret.data };
        }
        return { running: false, reason: `HTTP ${ret.statusCode}` };
    } catch (err) {
        return { running: false, reason: err.message || String(err) };
    }
}

module.exports = { callControl, checkHealth, readRunningInfo, requestRaw };
