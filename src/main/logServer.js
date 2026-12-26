// 本地 HTTP 日志服务：在内存中记录 easymkm-native.exe 的输入/输出/标准错误，
// 通过网页实时展示（不写文件）。服务监听所有 IPv4 网卡，局域网内其它设备也可访问。
// 端口从设置值开始探测，被占用时依次 +1，直到找到可用端口。

const http = require('node:http');
const os = require('node:os');

const DEFAULT_PORT = 4466;
const MIN_PORT = 1024;
const MAX_PORT = 65535;
const MAX_ENTRIES = 3000;
const HOST = '0.0.0.0';
const INITIAL_PAGE_ENTRIES = 500;

const HTML_PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>EasyKM · native 实时日志</title>
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    background: #14161a;
    color: #d8dee9;
    font-family: Consolas, "Courier New", "Microsoft YaHei", monospace;
    font-size: 13px;
    display: flex;
    flex-direction: column;
  }
  header {
    flex: 0 0 auto;
    padding: 10px 14px;
    background: #1d2127;
    border-bottom: 1px solid #30363d;
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }
  .title { font-weight: 600; color: #e6edf3; }
  .meta { display: flex; align-items: center; gap: 8px; color: #9da7b3; }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; background: #6b7280; }
  .dot.online { background: #3fb950; box-shadow: 0 0 6px #3fb950; }
  .dot.offline { background: #f85149; }
  .controls { margin-left: auto; display: flex; align-items: center; gap: 10px; color: #9da7b3; }
  .controls button {
    background: #2a3038;
    color: #d8dee9;
    border: 1px solid #3d444d;
    border-radius: 4px;
    padding: 4px 10px;
    cursor: pointer;
  }
  .controls button:hover { background: #343b45; }
  main {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 8px 12px 24px;
  }
  .line {
    display: flex;
    gap: 8px;
    padding: 2px 4px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-all;
    border-radius: 3px;
  }
  .line:hover { background: #1c2026; }
  .time { flex: 0 0 auto; color: #6e7681; }
  .badge {
    flex: 0 0 auto;
    min-width: 42px;
    text-align: center;
    border-radius: 3px;
    padding: 0 5px;
    font-size: 11px;
    line-height: 18px;
    margin-top: 1px;
  }
  .text { flex: 1 1 auto; }
  .kind-request .badge { background: #1f3a5f; color: #79c0ff; }
  .kind-response .badge { background: #1f4d33; color: #7ee787; }
  .kind-response.is-error .badge { background: #5a1e1e; color: #ffa198; }
  .kind-event .badge { background: #4a3a1a; color: #e3b341; }
  .kind-stderr .badge { background: #5a1e1e; color: #ffa198; }
  .kind-system .badge { background: #3a2a4d; color: #d2a8ff; }
  .kind-stdout .badge { background: #30363d; color: #c9d1d9; }
  .kind-stderr .text { color: #ffa198; }
  .kind-system .text { color: #d2a8ff; }
  .empty { color: #6e7681; padding: 16px 4px; }
</style>
</head>
<body>
<header>
  <div class="title">EasyKM · easymkm-native.exe 实时输出</div>
  <div class="meta">
    <span id="status" class="dot"></span>
    <span id="statusText">连接中…</span>
    <span id="count"></span>
  </div>
  <div class="controls">
    <label><input type="checkbox" id="autoScroll" checked> 自动滚动</label>
    <button id="togglePause" type="button">暂停</button>
    <button id="clearView" type="button">清空页面</button>
  </div>
</header>
<main id="log"><div class="empty">暂无日志。运行脚本、录制或执行取色等操作后，这里会实时显示 native 的调用与输出。</div></main>
<script>
(function () {
  var logEl = document.getElementById('log');
  var statusEl = document.getElementById('status');
  var statusTextEl = document.getElementById('statusText');
  var countEl = document.getElementById('count');
  var autoScrollEl = document.getElementById('autoScroll');
  var togglePauseEl = document.getElementById('togglePause');
  var clearViewEl = document.getElementById('clearView');
  var after = 0;
  var paused = false;
  var timer = null;
  var rendered = 0;

  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }
  function fmtTime(ms) {
    var d = new Date(ms);
    return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2) + '.' + pad(d.getMilliseconds(), 3);
  }
  function badgeText(kind) {
    if (kind === 'request') return '→';
    if (kind === 'response') return '←';
    if (kind === 'event') return '事件';
    if (kind === 'stderr') return 'stderr';
    if (kind === 'system') return '系统';
    return 'stdout';
  }
  function removeEmpty() {
    var empty = logEl.querySelector('.empty');
    if (empty) empty.remove();
  }
  function addEntry(entry) {
    removeEmpty();
    var line = document.createElement('div');
    line.className = 'line kind-' + (entry.kind || 'stdout') + (entry.ok === false ? ' is-error' : '');
    var time = document.createElement('span');
    time.className = 'time';
    time.textContent = fmtTime(entry.t);
    var badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = badgeText(entry.kind);
    var text = document.createElement('span');
    text.className = 'text';
    text.textContent = entry.text || '';
    line.appendChild(time);
    line.appendChild(badge);
    line.appendChild(text);
    logEl.appendChild(line);
    rendered += 1;
  }
  function schedule() {
    clearTimeout(timer);
    if (paused) return;
    timer = setTimeout(poll, 300);
  }
  function poll() {
    clearTimeout(timer);
    if (paused) return;
    fetch('/api/logs?after=' + after, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        statusEl.className = 'dot online';
        statusTextEl.textContent = '已连接';
        var entries = data.entries || [];
        if (data.reset) {
          logEl.textContent = '';
          rendered = 0;
        }
        for (var i = 0; i < entries.length; i += 1) {
          addEntry(entries[i]);
          if (entries[i].seq > after) after = entries[i].seq;
        }
        if (data.seq > after) after = data.seq;
        if (!rendered) {
          logEl.innerHTML = '<div class="empty">暂无日志。运行脚本、录制或执行取色等操作后，这里会实时显示 native 的调用与输出。</div>';
        }
        countEl.textContent = '已显示 ' + rendered + ' 条 · 最新序号 ' + data.seq;
        if (autoScrollEl.checked) logEl.scrollTop = logEl.scrollHeight;
      })
      .catch(function () {
        statusEl.className = 'dot offline';
        statusTextEl.textContent = '连接中断，重试中…';
      })
      .then(schedule);
  }
  togglePauseEl.addEventListener('click', function () {
    paused = !paused;
    togglePauseEl.textContent = paused ? '继续' : '暂停';
    statusTextEl.textContent = paused ? '已暂停刷新' : '连接中…';
    if (paused) clearTimeout(timer);
    else poll();
  });
  clearViewEl.addEventListener('click', function () {
    logEl.innerHTML = '<div class="empty">页面已清空，后续日志会继续显示。</div>';
    rendered = 0;
    countEl.textContent = '已显示 0 条 · 最新序号 ' + after;
  });
  poll();
})();
</script>
</body>
</html>`;

function createLogServer(options = {}) {
    const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0
        ? options.maxEntries
        : MAX_ENTRIES;
    let entries = [];
    let nextSeq = 1;
    let server = null;
    let listeningPort = 0;

    function push(entry) {
        const item = { ...entry, seq: nextSeq, t: Date.now() };
        nextSeq += 1;
        entries.push(item);
        if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
        return item;
    }

    function listSince(after) {
        const seq = nextSeq - 1;
        if (!entries.length) return { seq, reset: false, entries: [] };
        if (!Number.isFinite(after) || after <= 0) {
            const start = Math.max(0, entries.length - INITIAL_PAGE_ENTRIES);
            return { seq, reset: true, entries: entries.slice(start) };
        }
        const firstSeq = entries[0].seq;
        if (after < firstSeq - 1) return { seq, reset: true, entries: entries.slice() };
        if (after >= seq) return { seq, reset: false, entries: [] };
        return { seq, reset: false, entries: entries.filter((item) => item.seq > after) };
    }

    function requestHandler(req, res) {
        let url;
        try {
            url = new URL(req.url || '/', 'http://localhost');
        } catch (_) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad Request');
            return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Method Not Allowed');
            return;
        }
        const commonHeaders = { 'Cache-Control': 'no-store', Connection: 'close' };
        if (url.pathname === '/' || url.pathname === '/index.html') {
            res.writeHead(200, { ...commonHeaders, 'Content-Type': 'text/html; charset=utf-8' });
            res.end(req.method === 'HEAD' ? undefined : HTML_PAGE);
            return;
        }
        if (url.pathname === '/api/logs') {
            const after = Number(url.searchParams.get('after') || 0);
            const payload = JSON.stringify(listSince(after));
            res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json; charset=utf-8' });
            res.end(req.method === 'HEAD' ? undefined : payload);
            return;
        }
        if (url.pathname === '/api/health') {
            const payload = JSON.stringify({ ok: true, port: listeningPort, seq: nextSeq - 1 });
            res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json; charset=utf-8' });
            res.end(req.method === 'HEAD' ? undefined : payload);
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
    }

    function listenOnPort(port) {
        return new Promise((resolve, reject) => {
            const srv = http.createServer(requestHandler);
            const onError = (err) => {
                srv.removeListener('listening', onListening);
                reject(err);
            };
            const onListening = () => {
                srv.removeListener('error', onError);
                resolve(srv);
            };
            srv.once('error', onError);
            srv.once('listening', onListening);
            srv.listen({ port, host: HOST, exclusive: true });
        });
    }

    function closeCurrentServer() {
        if (!server) return Promise.resolve();
        const srv = server;
        server = null;
        listeningPort = 0;
        return new Promise((resolve) => {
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

    async function findAvailableServer(startPort) {
        let lastError = null;
        for (let port = startPort; port <= MAX_PORT; port += 1) {
            try {
                const srv = await listenOnPort(port);
                return { server: srv, port };
            } catch (err) {
                lastError = err;
                if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) continue;
                throw err;
            }
        }
        throw lastError || new Error('没有可用的端口');
    }

    function urls() {
        if (!listeningPort) return [];
        const list = [`http://127.0.0.1:${listeningPort}/`];
        try {
            const interfaces = os.networkInterfaces();
            for (const items of Object.values(interfaces)) {
                for (const item of items || []) {
                    if (item && item.family === 'IPv4' && !item.internal) {
                        list.push(`http://${item.address}:${listeningPort}/`);
                    }
                }
            }
        } catch (_) { /* 忽略网卡枚举失败 */ }
        return [...new Set(list)];
    }

    function normalizePort(value) {
        const port = Number(value);
        if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
            throw new Error(`日志端口必须是 ${MIN_PORT} 到 ${MAX_PORT} 之间的整数`);
        }
        return port;
    }

    async function start(desiredPort) {
        const requested = normalizePort(desiredPort);
        await closeCurrentServer();
        const found = await findAvailableServer(requested);
        server = found.server;
        listeningPort = found.port;
        return {
            port: listeningPort,
            requested,
            changed: listeningPort !== requested,
            urls: urls(),
        };
    }

    async function restart(desiredPort) {
        return await start(desiredPort);
    }

    async function stop() {
        await closeCurrentServer();
    }

    function getState() {
        return { port: listeningPort, urls: urls(), seq: nextSeq - 1 };
    }

    return {
        push,
        listSince,
        start,
        restart,
        stop,
        urls,
        getState,
        DEFAULT_PORT,
        MIN_PORT,
        MAX_PORT,
    };
}

module.exports = { createLogServer, DEFAULT_PORT, MIN_PORT, MAX_PORT };
