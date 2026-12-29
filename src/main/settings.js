// 设置的持久化读写。只存用户明确改过的少量字段，文件放在 Electron userData。
// IPC 注册仍由 main.js 负责；本模块不碰窗口、不碰快捷键、不碰 C++ 子进程。

const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron/main');
const { DEFAULT_PORT: DEFAULT_LOG_PORT, MIN_PORT: MIN_LOG_PORT, MAX_PORT: MAX_LOG_PORT } = require('./logServer');
const {
    normalizeHotkey,
    HOTKEY_MODIFIERS,
    HOTKEY_KEYS,
    HOTKEY_HELP,
} = require('./hotkey');

const DEFAULTS = {
    recordStartHotkey: 'Ctrl+Alt+F5',
    recordStopHotkey: 'Ctrl+Alt+F6',
    startHotkey: 'Ctrl+Alt+F7',
    stopHotkey: 'Ctrl+Alt+F8',
    // 取点取色窗口的截屏键。仅在窗口打开时注册，不冲突时才会生效。
    pickerToggleHotkey: 'Ctrl+Alt+F9',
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
    // 是否开启本地 HTTP 日志服务。默认关闭；开启后实时监听，关闭后立即停止；程序每次启动都会重置为关闭。
    logEnabled: false,
    // 本地 HTTP 日志服务端口：启动时被占用会自动向上顺延到可用端口。
    logPort: DEFAULT_LOG_PORT,
    // 文字识别引擎：windows = Windows 内置 OCR（默认）；tesseract = 随程序分发的 Tesseract 5。
    ocrEngine: 'windows',
    // 图片识别引擎：opencv = OpenCV 模板匹配（默认）；native = 自研 NCC 粗到精算法。
    imageMatchEngine: 'opencv',
};

const OCR_ENGINES = ['windows', 'tesseract'];
const IMAGE_MATCH_ENGINES = ['opencv', 'native'];

// 老配置缺失或写入非法值时按默认值处理。
function normalizeScriptsDir(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed || !path.isAbsolute(trimmed)) return '';
    return path.resolve(trimmed);
}

// 全局快捷键支持组合键（Ctrl/Alt/Shift 叠加主键），并继续兼容旧的单 F 键配置。
// 合法性由 hotkey.parseHotkey 决定，实际能否注册仍由 globalShortcut.register() 判断。
function createSettings() {
    const file = path.join(app.getPath('userData'), 'settings.json');
    let data = { ...DEFAULTS };

    try {
        if (fs.existsSync(file)) {
            const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (raw && typeof raw === 'object') {
                data = {
                    recordStartHotkey: normalizeHotkey(raw.recordStartHotkey) || DEFAULTS.recordStartHotkey,
                    recordStopHotkey: normalizeHotkey(raw.recordStopHotkey) || DEFAULTS.recordStopHotkey,
                    startHotkey: normalizeHotkey(raw.startHotkey) || DEFAULTS.startHotkey,
                    stopHotkey: normalizeHotkey(raw.stopHotkey) || DEFAULTS.stopHotkey,
                    pickerToggleHotkey: normalizeHotkey(raw.pickerToggleHotkey) || DEFAULTS.pickerToggleHotkey,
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
                    logEnabled: raw.logEnabled === true,
                    logPort: (() => {
                        const port = Number(raw.logPort);
                        return Number.isInteger(port) && port >= MIN_LOG_PORT && port <= MAX_LOG_PORT
                            ? port
                            : DEFAULTS.logPort;
                    })(),
                    ocrEngine: OCR_ENGINES.includes(raw.ocrEngine) ? raw.ocrEngine : DEFAULTS.ocrEngine,
                    imageMatchEngine: IMAGE_MATCH_ENGINES.includes(raw.imageMatchEngine)
                        ? raw.imageMatchEngine
                        : DEFAULTS.imageMatchEngine,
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

    return { get, save, DEFAULTS, HOTKEY_MODIFIERS, HOTKEY_KEYS, HOTKEY_HELP, OCR_ENGINES, IMAGE_MATCH_ENGINES };
}

module.exports = { createSettings };
