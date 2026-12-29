// 全量应用内更新：通过 Electron 内置 autoUpdater（Windows 下为 Squirrel.Windows）
// 读取 update.electronjs.org 基于公开 GitHub Releases 提供的更新源。
//
// 仅支持通过 Squirrel Setup 安装的 Windows 版本（安装目录为
// %LOCALAPPDATA%\\<AppName>\\app-<版本>\\，上一级目录有 Update.exe）。
// zip 免安装版与开发模式不支持应用内更新，只能手动下载新版本。
//
// 更新为非强制：启动后延迟自动检查一次，设置页可手动检查；检查/下载失败只记录
// 状态并提示，不影响继续使用；下载完成后由用户决定何时重启安装。

const fs = require('node:fs');
const path = require('node:path');

const UPDATE_SERVER = 'https://update.electronjs.org';
const UPDATE_REPO = 'GJYyyyy/EasyKM';
const RELEASES_PAGE_URL = `https://github.com/${UPDATE_REPO}/releases`;
const AUTO_CHECK_DELAY_MS = 4000;

function isSquirrelInstall({ platform = process.platform, execPath = process.execPath, exists = fs.existsSync } = {}) {
    if (platform !== 'win32') return false;
    const appDir = path.dirname(execPath);
    if (!/^app-/i.test(path.basename(appDir))) return false;
    return !!exists(path.join(path.dirname(appDir), 'Update.exe'));
}

function resolveFeedUrl({ version, platform = process.platform, arch = process.arch, env = process.env } = {}) {
    // 仅用于测试/调试的更新源覆盖；正常使用不设置该环境变量。
    const override = env && env.EASYKM_UPDATE_FEED_URL;
    if (typeof override === 'string' && override.trim()) {
        const trimmed = override.trim().replace(/\/+$/, '');
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
    }
    return `${UPDATE_SERVER}/${UPDATE_REPO}/${platform}-${arch}/${version}`;
}

function unsupportedMessage(reason) {
    if (reason === 'dev') return '开发模式不支持应用内更新';
    if (reason === 'platform') return '当前系统不支持应用内更新';
    if (reason === 'portable') return '当前为免安装版，不支持应用内更新，请前往 GitHub Releases 手动下载新版本';
    return '当前版本不支持应用内更新';
}

function errorMessage(err) {
    if (!err) return '未知错误';
    const text = typeof err === 'string' ? err : (err.message || String(err));
    const oneLine = String(text).replace(/\s+/g, ' ').trim();
    if (!oneLine) return '未知错误';
    return oneLine.length > 300 ? `${oneLine.slice(0, 300)}…` : oneLine;
}

function createUpdater({
    app,
    autoUpdater,
    shell,
    onStateChange = () => {},
    onBeforeInstall = () => {},
    logger = console,
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    execPath = process.execPath,
    exists = fs.existsSync,
    packaged = app.isPackaged,
    autoCheck = true,
    autoCheckDelayMs = AUTO_CHECK_DELAY_MS,
} = {}) {
    const version = app.getVersion();
    const reason = !packaged
        ? 'dev'
        : (platform !== 'win32'
            ? 'platform'
            : (isSquirrelInstall({ platform, execPath, exists }) ? '' : 'portable'));
    const supported = reason === '';

    const state = {
        supported,
        reason,
        currentVersion: version,
        status: supported ? 'idle' : 'unsupported',
        error: '',
        releaseName: '',
        lastCheckedAt: null,
    };

    let started = false;
    let stopped = false;
    let autoCheckTimer = null;

    function getState() {
        return { ...state };
    }

    function emit() {
        try {
            onStateChange(getState());
        } catch (err) {
            logger.error('[updater] state callback failed:', err);
        }
    }

    function onUpdaterError(arg1, arg2) {
        // Electron 的类型是 (error)，部分版本会先传 event；两种都兼容。
        const raw = (arg2 && (arg2.message || typeof arg2 === 'string')) ? arg2 : arg1;
        state.status = 'error';
        state.error = errorMessage(raw);
        state.lastCheckedAt = Date.now();
        emit();
        logger.log('[updater] error:', state.error);
    }

    function onDownloaded(...args) {
        // Electron 事件参数：(event, releaseNotes, releaseName, releaseDate, updateURL)；
        // Windows Squirrel 只有 releaseName 有值。
        let releaseName = '';
        if (args.length >= 3 && typeof args[2] === 'string') releaseName = args[2];
        else if (typeof args[0] === 'string') releaseName = args[0];
        state.status = 'downloaded';
        state.error = '';
        state.releaseName = releaseName;
        state.lastCheckedAt = Date.now();
        emit();
    }

    if (supported) {
        autoUpdater.on('checking-for-update', () => {
            if (state.status === 'checking' || state.status === 'downloading') return;
            state.status = 'checking';
            state.error = '';
            emit();
        });
        autoUpdater.on('update-available', () => {
            state.status = 'downloading';
            state.error = '';
            emit();
        });
        autoUpdater.on('update-downloaded', onDownloaded);
        autoUpdater.on('update-not-available', () => {
            state.status = 'up-to-date';
            state.error = '';
            state.lastCheckedAt = Date.now();
            emit();
        });
        autoUpdater.on('error', onUpdaterError);
    }

    function start() {
        if (started || stopped) return getState();
        started = true;
        if (!supported) return getState();
        try {
            const feedUrl = resolveFeedUrl({ version, platform, arch, env });
            autoUpdater.setFeedURL({ url: feedUrl });
            console.log(`[updater] feed: ${feedUrl}`);
        } catch (err) {
            state.status = 'error';
            state.error = errorMessage(err);
            state.lastCheckedAt = Date.now();
            emit();
            return getState();
        }
        if (autoCheck) {
            autoCheckTimer = setTimeout(() => {
                autoCheckTimer = null;
                if (!stopped) check();
            }, Math.max(0, Number(autoCheckDelayMs) || 0));
        }
        return getState();
    }

    function check() {
        if (!supported) {
            return { ok: false, error: unsupportedMessage(reason), state: getState() };
        }
        if (!started) start();
        if (state.status === 'downloaded') {
            return { ok: true, alreadyDownloaded: true, state: getState() };
        }
        if (state.status === 'installing') {
            return { ok: false, error: '正在重启并安装更新，请稍候', state: getState() };
        }
        if (state.status === 'checking' || state.status === 'downloading') {
            return { ok: false, error: '正在检查或下载更新，请稍候', state: getState() };
        }
        state.status = 'checking';
        state.error = '';
        emit();
        try {
            autoUpdater.checkForUpdates();
            return { ok: true, state: getState() };
        } catch (err) {
            state.status = 'error';
            state.error = errorMessage(err);
            state.lastCheckedAt = Date.now();
            emit();
            return { ok: false, error: state.error, state: getState() };
        }
    }

    function install() {
        if (!supported) {
            return { ok: false, error: unsupportedMessage(reason), state: getState() };
        }
        if (state.status !== 'downloaded') {
            return { ok: false, error: '更新尚未下载完成', state: getState() };
        }
        state.status = 'installing';
        state.error = '';
        emit();
        try {
            onBeforeInstall();
        } catch (err) {
            state.status = 'downloaded';
            state.error = errorMessage(err);
            emit();
            return { ok: false, error: `准备安装更新失败：${state.error}`, state: getState() };
        }
        try {
            autoUpdater.quitAndInstall();
            return { ok: true, installing: true, state: getState() };
        } catch (err) {
            state.status = 'downloaded';
            state.error = errorMessage(err);
            emit();
            return { ok: false, error: `重启安装更新失败：${state.error}`, state: getState() };
        }
    }

    async function openReleasesPage() {
        if (!shell || typeof shell.openExternal !== 'function') {
            return { ok: false, error: '无法打开浏览器' };
        }
        try {
            await shell.openExternal(RELEASES_PAGE_URL);
            return { ok: true, url: RELEASES_PAGE_URL };
        } catch (err) {
            return { ok: false, error: errorMessage(err) };
        }
    }

    function stop() {
        stopped = true;
        if (autoCheckTimer) {
            clearTimeout(autoCheckTimer);
            autoCheckTimer = null;
        }
    }

    return {
        getState,
        start,
        stop,
        check,
        install,
        openReleasesPage,
        supported,
    };
}

module.exports = {
    AUTO_CHECK_DELAY_MS,
    RELEASES_PAGE_URL,
    UPDATE_REPO,
    UPDATE_SERVER,
    createUpdater,
    isSquirrelInstall,
    resolveFeedUrl,
    unsupportedMessage,
};
