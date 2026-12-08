// 基础脚本：基于 initEasyKM 暴露的 invokeNative 实现连续点击 / 连续按键。
// - configureScript 保存参数；startSelected 启动当前选中脚本；stopCurrent 停止
// - Electron 主进程维护当前选中脚本；启动快捷键启动选中脚本，停止快捷键停止
// - 选中脚本为 null 时启动快捷键不生效；configureScript 只保存参数不启动
// - durationMs 默认 5000；为 0 时不限时；大于 0 时，在 delay 结束后再运行 durationMs 自动停止

const DEFAULT_MOUSE_CONFIG = {
    mouseButton: 1,
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 5000,
};

const DEFAULT_KEY_CONFIG = {
    key: 'A',
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 5000,
};

const VALID_SCRIPTS = new Set(['spamMouseClick', 'spamKeyPress']);

function createBaseScripts(easykm, onRunningChanged = () => {}) {
    let current = null; // { kind, token, timer, durationTimer }
    let selectedKind = null; // 启动时没有任何选中脚本，只有进入连点页才会选中
    const configs = {
        spamMouseClick: { ...DEFAULT_MOUSE_CONFIG },
        spamKeyPress: { ...DEFAULT_KEY_CONFIG },
    };

    function toMs(value, fallback, name) {
        if (value === undefined || value === null || value === '') return fallback;
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) {
            throw new Error(`${name} must be a non-negative number`);
        }
        return n;
    }

    function stopCurrent() {
        if (!current) return false;
        if (current.timer) clearTimeout(current.timer);
        if (current.durationTimer) clearTimeout(current.durationTimer);
        current = null;
        onRunningChanged(false);
        return true;
    }

    function isRunning() {
        return !!current;
    }

    // kind 为 null / undefined / '' 时清空选中，此时启动快捷键不会启动脚本
    function setSelectedScript(kind) {
        const cleared = kind === null || kind === undefined || kind === '';
        if (!cleared && !VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        // 只改选中项，不停止正在运行的脚本：清空与停止是两件事。
        // 停止仍由 stopCurrent() 负责（停止按钮 / 停止快捷键 / 定时结束）。
        selectedKind = cleared ? null : kind;
        return { selected: selectedKind };
    }

    // 只保存参数、不启动脚本。渲染层参数变化时调用，
    // 使「点击启动按钮」和「按启动快捷键」使用同一份最新配置。
    function configureScript(kind, params) {
        if (!VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        const p = params || {};
        if (kind === 'spamMouseClick') {
            configs.spamMouseClick = normalizeMouseConfig(
                p.mouseButton, p.intervalMs, p.delayMs, p.durationMs
            );
        } else {
            configs.spamKeyPress = normalizeKeyConfig(
                p.key, p.intervalMs, p.delayMs, p.durationMs
            );
        }
        return { configured: kind, ...configs[kind] };
    }

    function normalizeMouseConfig(mouseButton, intervalMs, delay, durationMs) {
        const mbtn = Number(mouseButton === undefined ? DEFAULT_MOUSE_CONFIG.mouseButton : mouseButton);
        // 1 左键 / 2 右键 / 3 中键 / 4 滚轮上 / 5 滚轮下
        if (!Number.isInteger(mbtn) || ![1, 2, 3, 4, 5].includes(mbtn)) {
            throw new Error('mouseButton must be 1 (left), 2 (right), 3 (middle), 4 (wheel up), or 5 (wheel down)');
        }
        return {
            mouseButton: mbtn,
            intervalMs: toMs(intervalMs, DEFAULT_MOUSE_CONFIG.intervalMs, 'intervalMs'),
            delayMs: toMs(delay, DEFAULT_MOUSE_CONFIG.delayMs, 'delay'),
            durationMs: toMs(durationMs, DEFAULT_MOUSE_CONFIG.durationMs, 'durationMs'),
        };
    }

    function normalizeKeyConfig(key, intervalMs, delay, durationMs) {
        const keyValue = key === undefined ? DEFAULT_KEY_CONFIG.key : key;
        if (keyValue === null || String(keyValue).trim() === '') {
            throw new Error('key must not be empty');
        }
        const numericKey =
            typeof keyValue === 'number' ||
            (typeof keyValue === 'string' && /^\d+$/.test(keyValue.trim()));
        if (numericKey && !Number.isInteger(Number(keyValue))) {
            throw new Error('numeric key must be an integer');
        }
        return {
            key: numericKey ? Number(keyValue) : String(keyValue),
            intervalMs: toMs(intervalMs, DEFAULT_KEY_CONFIG.intervalMs, 'intervalMs'),
            delayMs: toMs(delay, DEFAULT_KEY_CONFIG.delayMs, 'delay'),
            durationMs: toMs(durationMs, DEFAULT_KEY_CONFIG.durationMs, 'durationMs'),
        };
    }

    function buildOnce(kind, config) {
        if (kind === 'spamMouseClick') {
            const mbtn = config.mouseButton;
            // 滚轮没有"按下/释放"语义，一次连点 = 滚动一格
            if (mbtn === 4) {
                return () => easykm.invokeNative('movemousewheel', { z: 1 });
            }
            if (mbtn === 5) {
                return () => easykm.invokeNative('movemousewheel', { z: -1 });
            }
            return () => easykm.invokeNative('pressandreleasemousebutton', {
                mbtn,
            });
        }
        const key = config.key;
        const numericKey =
            typeof key === 'number' ||
            (typeof key === 'string' && /^\d+$/.test(key.trim()));
        if (numericKey) {
            return () => easykm.invokeNative('pressandreleasekeybyvalue', {
                key: Number(key),
            });
        }
        return () => easykm.invokeNative('pressandreleasekeybyname', {
            key: String(key),
        });
    }

    function startLoop(kind, config) {
        if (!VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }

        stopCurrent();

        const token = {};
        current = {
            kind,
            token,
            timer: null,
            durationTimer: null,
        };
        onRunningChanged(true);

        const once = buildOnce(kind, config);

        const tick = async () => {
            if (!current || current.token !== token) return;
            try {
                await once();
            } catch (err) {
                console.error(`[${kind}] script stopped by error:`, err);
                if (current && current.token === token) stopCurrent();
                return;
            }
            if (!current || current.token !== token) return;
            current.timer = setTimeout(tick, config.intervalMs);
        };

        current.timer = setTimeout(tick, config.delayMs);

        if (config.durationMs > 0) {
            // 运行时间不包含启动前的 delay
            current.durationTimer = setTimeout(() => {
                if (current && current.token === token) stopCurrent();
            }, config.delayMs + config.durationMs);
        }

        return {
            started: true,
            kind,
            ...config,
        };
    }

    function startSelected() {
        if (!selectedKind) {
            // 未选中脚本时，启动快捷键不启动任何东西
            return { started: false, reason: 'no script selected' };
        }
        return startLoop(selectedKind, configs[selectedKind]);
    }

    return {
        stopCurrent,
        setSelectedScript,
        configureScript,
        startSelected,
        isRunning,
    };
}

module.exports = { createBaseScripts };
