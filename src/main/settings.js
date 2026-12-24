// 设置的持久化读写。只存用户明确改过的少量字段，文件放在 Electron userData。
// IPC 注册仍由 main.js 负责；本模块不碰窗口、不碰快捷键、不碰 C++ 子进程。

const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron/main');
const { DEFAULT_PORT: DEFAULT_LOG_PORT, MIN_PORT: MIN_LOG_PORT, MAX_PORT: MAX_LOG_PORT } = require('./logServer');

const DEFAULTS = {
    recordStartHotkey: 'F5',
    recordStopHotkey: 'F6',
    startHotkey: 'F7',
    stopHotkey: 'F8',
    // 取点取色窗口的截屏键。仅在窗口打开时注册，不冲突时才会生效。
    pickerToggleHotkey: 'F9',
    backend: 'gbil',
    hideWindowOnRun: false,
    // 跟随系统启动（Windows 登录启动项）。仅打包版写入系统；默认关闭。
    autoStart: false,
    // 自定义脚本存放目录；空字符串表示使用默认目录（userData/scripts）。
    scriptsDir: '',
    // 自定义脚本命令区视图：compact 简洁界面 / normal 常规界面。
    commandViewMode: 'normal',
    // 最长脚本运行时间（小时）：0 表示不限制；超限自动停止并提示。
    maxRuntimeHours: 24,
    // 本地 HTTP 日志服务端口：启动时被占用会自动向上顺延到可用端口。
    logPort: DEFAULT_LOG_PORT,
};

// 老配置缺失或写入非法值时按默认值处理。
function normalizeScriptsDir(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed || !path.isAbsolute(trimmed)) return '';
    return path.resolve(trimmed);
}

// 全局快捷键预设：只收 F1~F12 单键。
// 字母/数字单键作为全局热键会拦截所有应用里的正常输入，不适合做启动/停止键；
// 组合键按用户要求不提供。合法性由 globalShortcut.register() 实际注册结果决定。
const HOTKEY_OPTIONS = Array.from({ length: 12 }, (_, i) => `F${i + 1}`);

function createSettings() {
    const file = path.join(app.getPath('userData'), 'settings.json');
    let data = { ...DEFAULTS };

    try {
        if (fs.existsSync(file)) {
            const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (raw && typeof raw === 'object') {
                data = {
                    recordStartHotkey: HOTKEY_OPTIONS.includes(raw.recordStartHotkey) ? raw.recordStartHotkey : DEFAULTS.recordStartHotkey,
                    recordStopHotkey: HOTKEY_OPTIONS.includes(raw.recordStopHotkey) ? raw.recordStopHotkey : DEFAULTS.recordStopHotkey,
                    startHotkey: HOTKEY_OPTIONS.includes(raw.startHotkey) ? raw.startHotkey : DEFAULTS.startHotkey,
                    stopHotkey: HOTKEY_OPTIONS.includes(raw.stopHotkey) ? raw.stopHotkey : DEFAULTS.stopHotkey,
                    pickerToggleHotkey: HOTKEY_OPTIONS.includes(raw.pickerToggleHotkey) ? raw.pickerToggleHotkey : DEFAULTS.pickerToggleHotkey,
                    // backend 的合法性还要看运行时是否有硬件，这里只做字符串白名单。
                    backend: ['gbil', 'win32'].includes(raw.backend) ? raw.backend : DEFAULTS.backend,
                    hideWindowOnRun: raw.hideWindowOnRun === true,
                    autoStart: raw.autoStart === true,
                    scriptsDir: normalizeScriptsDir(raw.scriptsDir),
                    commandViewMode: ['compact', 'normal'].includes(raw.commandViewMode)
                        ? raw.commandViewMode
                        : DEFAULTS.commandViewMode,
                    maxRuntimeHours: (() => {
                        const hours = Number(raw.maxRuntimeHours);
                        return Number.isFinite(hours) && hours >= 0 ? hours : DEFAULTS.maxRuntimeHours;
                    })(),
                    logPort: (() => {
                        const port = Number(raw.logPort);
                        return Number.isInteger(port) && port >= MIN_LOG_PORT && port <= MAX_LOG_PORT
                            ? port
                            : DEFAULTS.logPort;
                    })(),
                };
            }
        }
    } catch (err) {
        console.error('[settings] load failed, using defaults:', err);
        data = { ...DEFAULTS };
    }

    function get() {
        return { ...data };
    }

    function save(patch) {
        data = { ...data, ...patch };
        try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
        } catch (err) {
            console.error('[settings] save failed:', err);
        }
        return get();
    }

    return { get, save, DEFAULTS, HOTKEY_OPTIONS };
}

module.exports = { createSettings };
