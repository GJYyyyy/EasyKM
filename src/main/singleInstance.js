// 应用级单实例协调。
//
// 目标：同一台机器上始终只保留一个 EasyKM 实例，且优先保留版本较新的版本；
// 版本相同时新启动的实例替换旧实例（重新打开应用）。
//
// 之所以不只用 Electron 的 requestSingleInstanceLock：
// - 旧版本（3.4.0 及更早）没有单实例锁，升级/替换时需要枚举进程兜底；
// - 开发模式（electron.exe）与安装版/zip 版（EasyKM.exe）进程名不同，需要统一识别；
// - 普通权限实例与管理员实例之间无法互相发送窗口消息，改用 userData 下的
//   shutdown.request.json 文件传递“优雅退出”请求，跨权限也能生效；旧版本无监听时
//   再 taskkill，失败则通过 UAC 重启自身为管理员来处理。
//
// 锁文件 instance.lock 只保存当前运行实例的 { pid, version, exePath, startedAt }；
// 进程崩溃后残留的锁通过 PID 存活检查自动清理。

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const LOCK_NAME = 'instance.lock';
const SHUTDOWN_NAME = 'shutdown.request.json';
const CONCURRENT_WINDOW_MS = 2000;
const GRACEFUL_WAIT_MS = 3000;

function ensureDir(dir) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { /* ignore */ }
}

function sleepSync(ms) {
    const arr = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(arr, 0, 0, Math.max(0, ms));
}

function readJson(filePath) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

function writeJsonAtomic(filePath, data) {
    ensureDir(path.dirname(filePath));
    const tmp = `${filePath}.tmp-${process.pid}`;
    try {
        fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
        fs.renameSync(tmp, filePath);
    } catch (err) {
        try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
        fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
    }
}

function unlinkSafe(filePath) {
    try { fs.unlinkSync(filePath); } catch (_) { /* ignore */ }
}

function isProcessAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return err && err.code === 'EPERM';
    }
}

function parseVersionParts(version) {
    return String(version || '')
        .trim()
        .replace(/^v/i, '')
        .split(/[.\-+]/)
        .map((part) => Number.parseInt(part, 10))
        .map((n) => (Number.isFinite(n) ? n : 0));
}

function compareVersions(a, b) {
    const pa = parseVersionParts(a);
    const pb = parseVersionParts(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const va = pa[i] || 0;
        const vb = pb[i] || 0;
        if (va !== vb) return va > vb ? 1 : -1;
    }
    return 0;
}

function normalizePath(value) {
    return String(value || '').replace(/\//g, '\\').toLowerCase();
}

function normalizeCommandLine(value) {
    return String(value || '').replace(/\//g, '\\').toLowerCase();
}

function powershellListProcesses() {
    const script = [
        "$ErrorActionPreference = 'Stop'",
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
        "$items = @(Get-CimInstance Win32_Process -Filter \"Name = 'EasyKM.exe' OR Name = 'electron.exe'\")",
        '$out = foreach ($p in $items) {',
        '  $exePath = $p.ExecutablePath',
        "  $ver = ''",
        '  try {',
        '    if ($exePath) {',
        '      $vi = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($exePath)',
        '      if ($vi.FileVersion) { $ver = [string]$vi.FileVersion }',
        '    }',
        '  } catch {}',
        '  [PSCustomObject]@{ pid = [int]$p.ProcessId; name = [string]$p.Name; path = [string]$exePath; cmd = [string]$p.CommandLine; version = $ver }',
        '}',
        'ConvertTo-Json -InputObject @($out) -Compress -Depth 3',
    ].join('\n');
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const output = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    let parsed = JSON.parse(String(output || '[]').trim() || '[]');
    if (!Array.isArray(parsed)) parsed = parsed ? [parsed] : [];
    return parsed;
}

function tasklistFallback() {
    try {
        const output = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
            encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
        });
        const result = [];
        for (const line of String(output || '').split(/\r?\n/)) {
            const m = /^"([^"]+)","(\d+)"/.exec(line);
            if (!m) continue;
            if (m[1].toLowerCase() === 'easykm.exe') {
                result.push({ pid: Number(m[2]), name: m[1], path: '', cmd: '', version: '' });
            }
        }
        return result;
    } catch {
        return [];
    }
}

function listAllProcesses() {
    if (process.platform !== 'win32') {
        try {
            const output = execFileSync('ps', ['-eo', 'pid=,comm=,args='], {
                encoding: 'utf8', timeout: 5000, maxBuffer: 2 * 1024 * 1024,
            });
            return String(output || '').split(/\r?\n/).map((line) => {
                const m = /^\s*(\d+)\s+(\S+)\s*(.*)$/.exec(line);
                if (!m) return null;
                return { pid: Number(m[1]), name: m[2], path: '', cmd: m[3], version: '' };
            }).filter(Boolean);
        } catch {
            return [];
        }
    }
    try {
        return powershellListProcesses();
    } catch (err) {
        console.error('[single-instance] enumerate processes via PowerShell failed:', err.message || err);
        return tasklistFallback();
    }
}

function isMatchingAppProcess(proc, opts) {
    if (!proc || proc.pid === process.pid) return false;
    const cmd = String(proc.cmd || '');
    if (/--type=/i.test(cmd)) return false; // Electron 子进程（renderer/gpu/utility 等）
    const name = String(proc.name || '').toLowerCase();
    const exeName = path.basename(opts.exePath || '').toLowerCase();
    if (name === 'easykm.exe') return true;
    if (exeName && exeName !== 'electron.exe' && name === exeName) return true;
    if (!opts.isPackaged && name === 'electron.exe') {
        // 开发模式：只认当前项目自带的 electron.exe，避免误伤其它开发中的 Electron 项目。
        if (opts.exePath && proc.path && normalizePath(proc.path) === normalizePath(opts.exePath)) return true;
        if (opts.appRoot && normalizeCommandLine(cmd).includes(normalizePath(opts.appRoot))) return true;
    }
    if (opts.lock && opts.lock.pid === proc.pid) return true;
    return false;
}

function enumerateAppProcesses(opts) {
    const all = listAllProcesses();
    const lock = opts.lock;
    const result = [];
    for (const proc of all) {
        if (!isMatchingAppProcess(proc, opts)) continue;
        let version = '';
        if (lock && lock.pid === proc.pid && lock.version) {
            version = lock.version;
        } else if (String(proc.name || '').toLowerCase() === 'electron.exe') {
            // 开发模式进程的 exe 文件版本是 Electron 版本而非应用版本；
            // 没有锁信息的旧开发实例按当前项目版本处理。
            version = opts.version;
        } else {
            version = proc.version || '0.0.0';
            if (!/^\d/.test(version)) version = '0.0.0';
        }
        result.push({
            pid: proc.pid,
            name: proc.name,
            path: proc.path,
            cmd: proc.cmd,
            version,
        });
    }
    return result;
}

function waitForPidsExit(pids, timeoutMs) {
    const start = Date.now();
    let remaining = pids.filter((pid) => isProcessAlive(pid));
    while (remaining.length && Date.now() - start < timeoutMs) {
        sleepSync(100);
        remaining = remaining.filter((pid) => isProcessAlive(pid));
    }
    return remaining;
}

function forceKillPid(pid) {
    if (process.platform === 'win32') {
        try {
            spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
                windowsHide: true, timeout: 5000, stdio: 'ignore',
            });
        } catch (_) { /* ignore */ }
    } else {
        try { process.kill(pid, 'SIGKILL'); } catch (_) { /* ignore */ }
    }
    const deadline = Date.now() + 1000;
    while (isProcessAlive(pid) && Date.now() < deadline) sleepSync(50);
    return isProcessAlive(pid);
}

function shutdownRequestPath(userDataDir) {
    return path.join(userDataDir, SHUTDOWN_NAME);
}

function writeShutdownRequest(userDataDir, targets, requesterPid, version) {
    writeJsonAtomic(shutdownRequestPath(userDataDir), {
        targets,
        requesterPid,
        version,
        ts: Date.now(),
    });
}

function readShutdownRequest(userDataDir) {
    return readJson(shutdownRequestPath(userDataDir));
}

function clearShutdownRequest(userDataDir) {
    unlinkSafe(shutdownRequestPath(userDataDir));
}

// 以管理员身份启动一个新的当前应用实例（触发 UAC）。
// 成功只表示 UAC 通过且新进程已创建；失败/取消返回 false，调用方保持原实例继续运行。
function launchElevatedInstance({ isPackaged, appRoot }) {
    if (process.platform !== 'win32') return false;
    const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;
    const args = [];
    if (!isPackaged) {
        // 开发模式：electron.exe <项目目录>
        args.push(appRoot);
    }
    const workingDir = isPackaged ? path.dirname(process.execPath) : appRoot;
    let script = "$ErrorActionPreference = 'Stop'\n";
    if (args.length) {
        const argLine = args.map((arg) => `"${String(arg).replace(/"/g, '\\"')}"`).join(' ');
        script += `Start-Process -FilePath ${psQuote(process.execPath)} -ArgumentList ${psQuote(argLine)} -WorkingDirectory ${psQuote(workingDir)} -Verb RunAs | Out-Null\n`;
    } else {
        script += `Start-Process -FilePath ${psQuote(process.execPath)} -WorkingDirectory ${psQuote(workingDir)} -Verb RunAs | Out-Null\n`;
    }
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    try {
        const result = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
            { windowsHide: true, stdio: 'ignore', timeout: 120000 }
        );
        return !result.error && result.status === 0;
    } catch (err) {
        console.error('[single-instance] launch elevated failed:', err.message || err);
        return false;
    }
}

// 隔离 userData（EASYKM_USER_DATA_DIR）启动时使用：只在指定 userData 目录内做互斥，
// 不枚举也不关闭机器上其它 EasyKM 实例，便于测试/调试实例与正式实例同时存在。
function coordinateIsolatedStartup({ userDataDir }) {
    ensureDir(userDataDir);
    const lockPath = path.join(userDataDir, LOCK_NAME);
    const existing = readJson(lockPath);
    if (existing && existing.pid !== process.pid && isProcessAlive(existing.pid)) {
        return { action: 'exit', reason: 'isolated-instance-running' };
    }
    fs.writeFileSync(lockPath, JSON.stringify({
        pid: process.pid,
        version: '',
        exePath: process.execPath,
        isolated: true,
        startedAt: Date.now(),
    }), 'utf8');
    return { action: 'start', lockPath };
}

// 启动前的单实例协调。返回：
// - { action: 'start', lockPath }   可以继续启动
// - { action: 'exit', reason }      保持已有实例 / 已交给管理员实例，当前进程直接退出
// - { action: 'error', message }    需要提示用户后退出
function coordinateStartup({ userDataDir, version, exePath, isPackaged, appRoot }) {
    ensureDir(userDataDir);
    const lockPath = path.join(userDataDir, LOCK_NAME);
    const lockInfo = {
        pid: process.pid,
        version,
        exePath,
        isPackaged: !!isPackaged,
        startedAt: Date.now(),
    };

    for (let round = 0; round < 4; round++) {
        const existingLock = readJson(lockPath);
        const processes = enumerateAppProcesses({
            version, exePath, isPackaged, appRoot, lock: existingLock,
        });

        // 锁文件指向的进程必须真实存在且确实属于 EasyKM，避免 PID 复用误判。
        let lockOwner = null;
        if (existingLock && existingLock.pid && existingLock.pid !== process.pid) {
            lockOwner = processes.find((p) => p.pid === existingLock.pid) || null;
            if (!lockOwner || !isProcessAlive(existingLock.pid)) {
                unlinkSafe(lockPath);
                lockOwner = null;
            }
        }

        if (lockOwner) {
            const cmp = compareVersions(lockOwner.version, version);
            if (cmp > 0) return { action: 'exit', reason: 'newer-version-running' };
            if (cmp === 0) {
                const age = Date.now() - Number(existingLock.startedAt || 0);
                if (age >= 0 && age < CONCURRENT_WINDOW_MS) {
                    // 同时启动的第二个同版本实例：保留先拿到锁的那个。
                    return { action: 'exit', reason: 'duplicate-concurrent' };
                }
            }
        }

        if (processes.length) {
            const higher = processes.filter((p) => compareVersions(p.version, version) > 0);
            if (higher.length) return { action: 'exit', reason: 'newer-version-running' };

            // 只有新版本实例才会监听 shutdown.request；旧版本直接 taskkill 兜底。
            const gracefulPids = lockOwner ? [lockOwner.pid] : [];
            if (gracefulPids.length) {
                writeShutdownRequest(userDataDir, gracefulPids, process.pid, version);
                waitForPidsExit(gracefulPids, GRACEFUL_WAIT_MS);
            }

            const remaining = processes.filter((p) => isProcessAlive(p.pid));
            let blocked = [];
            for (const proc of remaining) {
                if (forceKillPid(proc.pid)) blocked.push(proc);
            }
            if (blocked.length) {
                // 旧实例无单实例锁（或为管理员进程）无法直接关闭：
                // 通过 UAC 以管理员身份启动新实例来接管关闭。
                if (launchElevatedInstance({ isPackaged, appRoot })) {
                    return { action: 'exit', reason: 'relaunch-elevated' };
                }
                return {
                    action: 'error',
                    message: '无法关闭正在运行的 EasyKM 旧实例（权限不足）。请手动退出正在运行的 EasyKM 后重试。',
                };
            }
            unlinkSafe(lockPath);
        } else if (existingLock) {
            unlinkSafe(lockPath);
        }

        try {
            const fd = fs.openSync(lockPath, 'wx');
            try {
                fs.writeSync(fd, JSON.stringify(lockInfo));
            } finally {
                fs.closeSync(fd);
            }
            return { action: 'start', lockPath };
        } catch (err) {
            if (err.code !== 'EEXIST') throw err;
            // 极短窗口内被其他实例抢先创建锁：回到循环重新判断版本/并发。
            sleepSync(80);
        }
    }

    return { action: 'error', message: '检测到其它 EasyKM 实例正在启动，请稍后重试。' };
}

function releaseLock(lockPath) {
    if (!lockPath) return;
    const owner = readJson(lockPath);
    if (!owner || owner.pid === process.pid) unlinkSafe(lockPath);
}

module.exports = {
    compareVersions,
    coordinateStartup,
    coordinateIsolatedStartup,
    writeShutdownRequest,
    readShutdownRequest,
    clearShutdownRequest,
    releaseLock,
    launchElevatedInstance,
    isProcessAlive,
    LOCK_NAME,
    SHUTDOWN_NAME,
};
