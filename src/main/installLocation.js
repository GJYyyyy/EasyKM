// 安装目录展示与迁移。
//
// Setup 安装包基于 Squirrel：程序固定安装在 %LOCALAPPDATA%\EasyKM（根目录下
// Update.exe、EasyKM.exe 桩程序、app-<版本>\ 与 packages\），安装器本身不提供
// 选择目录的界面。这里提供「安装位置展示 + 应用内迁移」：
//   1. 校验目标目录（绝对路径、空目录、可写、空间足够、与原目录互不包含）；
//   2. 把 easymkm-native.exe 复制到临时目录并以 --migrate-helper 分离启动，
//      等待它就绪后当前进程正常退出；
//   3. 辅助程序等待旧进程退出后复制整个安装根目录、更新快捷方式与卸载注册表项、
//      从新位置启动应用并删除旧目录。
// 只处理 Squirrel 安装版；免安装 zip 版直接移动整个文件夹即可，开发模式不适用。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP_NAME = 'EasyKM';
const EXE_NAME = 'EasyKM.exe';
// 注册表卸载项在 HKCU 下的子键（原生辅助程序按 HKEY_CURRENT_USER + 该子键访问）。
const UNINSTALL_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyKM';

function normalizeForCompare(p) {
    return path.resolve(p).replace(/[\\/]+$/, '');
}

function isSamePath(a, b, caseInsensitive = process.platform === 'win32') {
    const x = normalizeForCompare(a);
    const y = normalizeForCompare(b);
    return caseInsensitive ? x.toLowerCase() === y.toLowerCase() : x === y;
}

function isInsidePath(child, parent, caseInsensitive = process.platform === 'win32') {
    const c = normalizeForCompare(child);
    const p = normalizeForCompare(parent);
    const rel = path.relative(caseInsensitive ? p.toLowerCase() : p, caseInsensitive ? c.toLowerCase() : c);
    if (!rel) return false;
    return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function detectInstallInfo({ app, execPath = process.execPath, exists = fs.existsSync, appPath } = {}) {
    const packaged = !!(app && app.isPackaged);
    if (!packaged) {
        return {
            currentDir: appPath || (app ? app.getAppPath() : ''),
            exeDir: path.dirname(execPath),
            versionDir: '',
            isPackaged: false,
            isSquirrel: false,
            canMigrate: false,
            reason: 'dev',
        };
    }
    const appDir = path.dirname(execPath);
    const versionDir = path.basename(appDir);
    const parentDir = path.dirname(appDir);
    const isSquirrel = /^app-/i.test(versionDir) && exists(path.join(parentDir, 'Update.exe'));
    const root = isSquirrel ? parentDir : appDir;
    return {
        currentDir: root,
        exeDir: appDir,
        versionDir: isSquirrel ? versionDir : '',
        isPackaged: true,
        isSquirrel,
        canMigrate: isSquirrel,
        reason: isSquirrel ? '' : 'portable',
    };
}

function directorySize(dir) {
    let total = 0;
    const stack = [dir];
    while (stack.length) {
        const cur = stack.pop();
        let entries;
        try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (_) { continue; }
        for (const entry of entries) {
            const full = path.join(cur, entry.name);
            if (entry.isDirectory()) stack.push(full);
            else {
                try { total += fs.statSync(full).size; } catch (_) { /* 忽略单个文件读取失败 */ }
            }
        }
    }
    return total;
}

function validateTargetDir(targetDir, sourceDir, deps = {}) {
    const exists = deps.exists || fs.existsSync;
    const statSync = deps.statSync || fs.statSync;
    const readdirSync = deps.readdirSync || fs.readdirSync;
    const mkdirSync = deps.mkdirSync || fs.mkdirSync;
    const writeFileSync = deps.writeFileSync || fs.writeFileSync;
    const unlinkSync = deps.unlinkSync || fs.unlinkSync;
    const rmdirSync = deps.rmdirSync || fs.rmdirSync;
    const statfsSync = deps.statfsSync || fs.statfsSync;
    const caseInsensitive = deps.caseInsensitive !== undefined
        ? !!deps.caseInsensitive
        : process.platform === 'win32';

    if (typeof targetDir !== 'string' || !targetDir.trim()) {
        return { ok: false, error: '请选择新的安装目录' };
    }
    const raw = targetDir.trim();
    if (!path.isAbsolute(raw)) {
        return { ok: false, error: '安装目录必须是绝对路径' };
    }
    const target = path.resolve(raw);
    const source = path.resolve(sourceDir);

    if (isSamePath(target, source, caseInsensitive)) {
        return { ok: false, error: '新安装目录不能与当前安装目录相同' };
    }
    if (isInsidePath(target, source, caseInsensitive)) {
        return { ok: false, error: '新安装目录不能位于当前安装目录内部' };
    }
    if (isInsidePath(source, target, caseInsensitive)) {
        return { ok: false, error: '新安装目录不能包含当前安装目录' };
    }
    if (path.dirname(target) === target) {
        return { ok: false, error: '不能直接使用磁盘根目录作为安装目录，请选择其中的文件夹' };
    }

    let created = false;
    let targetExisted = false;
    try {
        if (exists(target)) {
            targetExisted = true;
            let st;
            try { st = statSync(target); } catch (err) {
                return { ok: false, error: `无法访问目标目录：${err.message || err}` };
            }
            if (!st.isDirectory()) {
                return { ok: false, error: '目标路径不是文件夹，请选择空文件夹' };
            }
            let entries = [];
            try { entries = readdirSync(target); } catch (err) {
                return { ok: false, error: `无法读取目标目录：${err.message || err}` };
            }
            if (entries.length > 0) {
                return { ok: false, error: '目标目录不是空目录，请选择一个空文件夹或新建文件夹' };
            }
        } else {
            const parent = path.dirname(target);
            if (!exists(parent)) {
                return { ok: false, error: '目标位置的上级目录不存在，请先创建文件夹' };
            }
            try {
                mkdirSync(target);
                created = true;
            } catch (err) {
                return { ok: false, error: `无法创建目标目录：${err.message || err}` };
            }
        }

        // 写入探测：排除只读/无权限目录（例如 Program Files 下未提权的目录）。
        const probe = path.join(target, `.easymkm-write-test-${process.pid}-${Date.now()}`);
        try {
            writeFileSync(probe, 'ok');
            unlinkSync(probe);
        } catch (err) {
            if (created) {
                try { rmdirSync(target); } catch (_) { /* 忽略清理失败 */ }
            }
            return { ok: false, error: '目标目录不可写，请选择其它目录' };
        }

        // 空间检查：尽量提前发现空间不足，拿不到磁盘信息时跳过。
        if (!deps.skipSpaceCheck && typeof statfsSync === 'function') {
            try {
                const needed = directorySize(source);
                const stat = statfsSync(targetExisted ? target : path.dirname(target));
                const available = Number(stat.bavail) * Number(stat.bsize);
                const margin = 64 * 1024 * 1024;
                if (Number.isFinite(available) && available > 0 && available < needed + margin) {
                    const needMb = Math.ceil((needed + margin) / (1024 * 1024));
                    const freeMb = Math.floor(available / (1024 * 1024));
                    if (created) { try { rmdirSync(target); } catch (_) { /* ignore */ } }
                    return { ok: false, error: `目标磁盘可用空间不足（需要约 ${needMb} MB，可用约 ${freeMb} MB）` };
                }
            } catch (_) { /* 空间检查失败不阻塞迁移 */ }
        }

        if (created) {
            try { rmdirSync(target); } catch (_) { /* 空目录删除失败不影响后续迁移脚本创建 */ }
        }
        return { ok: true, target };
    } catch (err) {
        if (created) {
            try { rmdirSync(target); } catch (_) { /* ignore */ }
        }
        return { ok: false, error: `目标目录校验失败：${(err && err.message) || err}` };
    }
}

function buildMigrationEnv({
    sourceDir,
    targetDir,
    versionDir,
    exeName = EXE_NAME,
    stubName = EXE_NAME,
    pid = process.pid,
    uninstallKey = UNINSTALL_KEY,
    shortcutRoots = '',
    logPath,
    readyPath,
    env = process.env,
}) {
    const exeRel = versionDir ? path.join(versionDir, exeName) : exeName;
    return {
        ...env,
        EASYKM_MIGRATE_SRC: sourceDir,
        EASYKM_MIGRATE_DST: targetDir,
        EASYKM_MIGRATE_EXE_REL: exeRel,
        EASYKM_MIGRATE_STUB: stubName,
        EASYKM_MIGRATE_VERSION_DIR: versionDir,
        EASYKM_MIGRATE_PID: String(pid || ''),
        EASYKM_MIGRATE_UNINSTALL_KEY: uninstallKey || '',
        EASYKM_MIGRATE_SHORTCUT_ROOTS: shortcutRoots || '',
        EASYKM_MIGRATE_LOG: logPath,
        EASYKM_MIGRATE_READY: readyPath,
    };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

// 复制原生辅助程序并以 --migrate-helper 启动；等到它写出就绪标记后返回。
// 调用方随后退出当前进程，辅助程序接管文件搬移与新位置重启。
async function startMigration({
    helperSourceExe,
    sourceDir,
    targetDir,
    versionDir,
    exeName = EXE_NAME,
    stubName = EXE_NAME,
    pid = process.pid,
    uninstallKey = UNINSTALL_KEY,
    shortcutRoots = '',
    tmpDir = os.tmpdir(),
    env = process.env,
    spawnFn = spawn,
    now = Date.now,
    readyTimeoutMs = 5000,
    exists = fs.existsSync,
} = {}) {
    if (!helperSourceExe || !exists(helperSourceExe)) {
        return { ok: false, error: '找不到迁移辅助程序（easymkm-native.exe），无法迁移安装目录' };
    }
    const stamp = `${now()}-${process.pid}`;
    const helperPath = path.join(tmpDir, `easymkm-migrate-helper-${stamp}.exe`);
    const logPath = path.join(tmpDir, `easymkm-migrate-${stamp}.log`);
    const readyPath = path.join(tmpDir, `easymkm-migrate-helper-${stamp}.ready`);
    try {
        fs.copyFileSync(helperSourceExe, helperPath);
    } catch (err) {
        return { ok: false, error: `无法准备迁移辅助程序：${err.message || err}` };
    }
    const childEnv = buildMigrationEnv({
        sourceDir,
        targetDir,
        versionDir,
        exeName,
        stubName,
        pid,
        uninstallKey,
        shortcutRoots,
        logPath,
        readyPath,
        env,
    });
    let child = null;
    let spawnError = null;
    try {
        child = spawnFn(helperPath, ['--migrate-helper'], {
            env: childEnv,
            detached: childEnv.EASYKM_MIGRATE_NO_DETACH !== '1',
            stdio: 'ignore',
            windowsHide: true,
        });
        if (child && typeof child.on === 'function') {
            child.on('error', (err) => { spawnError = err; });
        }
        if (child && typeof child.unref === 'function') child.unref();
    } catch (err) {
        spawnError = err;
    }
    if (spawnError) {
        try { fs.unlinkSync(helperPath); } catch (_) { /* ignore */ }
        return { ok: false, error: `无法启动迁移辅助程序：${spawnError.message || spawnError}` };
    }

    const deadline = Date.now() + Math.max(200, Number(readyTimeoutMs) || 5000);
    let ready = false;
    while (Date.now() < deadline) {
        if (exists(readyPath)) { ready = true; break; }
        if (spawnError) break;
        await sleep(40);
    }
    if (!ready) {
        if (child && child.pid) {
            try { process.kill(child.pid); } catch (_) { /* ignore */ }
        }
        for (const file of [helperPath, readyPath, logPath]) {
            try { fs.unlinkSync(file); } catch (_) { /* ignore */ }
        }
        const reason = spawnError ? (spawnError.message || String(spawnError)) : '启动超时';
        return { ok: false, error: `迁移辅助程序启动失败：${reason}` };
    }
    return { ok: true, helperPath, logPath, readyPath, helperPid: (child && child.pid) || 0 };
}

// 清理上次迁移遗留的临时辅助程序/就绪标记（运行中被占用时静默跳过，下次启动再清）。
function cleanupTempHelpers(tmpDir = os.tmpdir()) {
    let removed = 0;
    let entries = [];
    try { entries = fs.readdirSync(tmpDir); } catch (_) { return 0; }
    for (const name of entries) {
        if (!/^easymkm-migrate-helper-.*\.(exe|ready)$/i.test(name)) continue;
        try {
            fs.unlinkSync(path.join(tmpDir, name));
            removed++;
        } catch (_) { /* 仍在使用或无权限，忽略 */ }
    }
    return removed;
}

module.exports = {
    APP_NAME,
    EXE_NAME,
    UNINSTALL_KEY,
    detectInstallInfo,
    validateTargetDir,
    buildMigrationEnv,
    startMigration,
    cleanupTempHelpers,
    isSamePath,
    isInsidePath,
};
