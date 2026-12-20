// 安装/更新前自动退出正在运行的 EasyKM。
//
// Squirrel 的 Setup.exe 只会强制结束安装目录（%LOCALAPPDATA%\EasyKM）内的进程：
// - 以管理员身份运行的应用，普通权限 Setup 杀不掉；
// - zip 版应用不在安装目录内，Squirrel 完全不会处理；
// - 旧实例被强杀也无法走正常清理（停止脚本、释放按住的键、关闭 native）。
//
// 因此运行中的 EasyKM 自己低频检查是否出现了本应用的 Setup 进程；一旦发现就主动
// 走正常退出流程（app.quit + before-quit 清理），安装程序随后即可覆盖文件。
// 该兜底从包含本功能的版本开始生效；升级更早版本时仍需手动退出一次。

const { execFile } = require('node:child_process');

const INSTALLER_NAME_RE = /^easykm.*setup\.exe$/i;

function isInstallerProcessName(name) {
    return INSTALLER_NAME_RE.test(String(name || '').trim());
}

function startInstallerWatcher({ intervalMs = 1000, onDetected = () => {}, logger = console } = {}) {
    if (process.platform !== 'win32') return () => {};
    let stopped = false;
    let checking = false;
    let timer = null;

    const check = () => {
        if (stopped || checking) return;
        checking = true;
        execFile(
            'tasklist',
            ['/FO', 'CSV', '/NH'],
            { windowsHide: true, timeout: 5000, maxBuffer: 2 * 1024 * 1024 },
            (err, stdout) => {
                checking = false;
                if (stopped || err) return;
                const lines = String(stdout || '').split(/\r?\n/);
                for (const line of lines) {
                    const m = /^"([^"]+)"/.exec(line);
                    if (!m) continue;
                    if (isInstallerProcessName(m[1])) {
                        stopped = true;
                        if (timer) clearInterval(timer);
                        timer = null;
                        logger.log(`[installer-watch] detected installer process: ${m[1]}`);
                        try { onDetected(m[1]); } catch (e) { logger.error('[installer-watch] callback failed:', e); }
                        return;
                    }
                }
            }
        );
    };

    timer = setInterval(check, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    // 启动后先查一次，避免启动时 Setup 已经在运行。
    setImmediate(check);

    return () => {
        stopped = true;
        if (timer) clearInterval(timer);
        timer = null;
    };
}

module.exports = { isInstallerProcessName, startInstallerWatcher };
