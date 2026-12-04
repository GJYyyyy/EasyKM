// 基础脚本：基于 initEasyKM 暴露的 invokeNative 实现连续点击 / 连续按键。
// - spamMouseClick / spamKeyPress 保留同一函数开关语义，并保存各自参数
// - Electron 主进程维护当前选中脚本，F11 启动选中脚本，F12 停止
// - durationMs 为 0 时不限时；大于 0 时，在 delay 结束后再运行 durationMs 自动停止

const DEFAULT_MOUSE_CONFIG = {
    mouseButton: 1,
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 0,
};

const DEFAULT_KEY_CONFIG = {
    key: 'a',
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 0,
};

const VALID_SCRIPTS = new Set(['spamMouseClick', 'spamKeyPress']);

function createBaseScripts(easykm) {
    let current = null; // { kind, token, timer, durationTimer }
    let selectedKind = 'spamMouseClick';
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
        return true;
    }

    function setSelectedScript(kind) {
        if (!VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        // 切换选中脚本时停止当前正在运行的脚本，避免旧脚本继续跑
        stopCurrent();
        selectedKind = kind;
        return { selected: selectedKind };
    }

    function getSelectedScript() {
        return selectedKind;
    }

    function normalizeMouseConfig(mouseButton, intervalMs, delay, durationMs) {
        const mbtn = Number(mouseButton === undefined ? DEFAULT_MOUSE_CONFIG.mouseButton : mouseButton);
        if (!Number.isInteger(mbtn) || ![1, 2, 3].includes(mbtn)) {
            throw new Error('mouseButton must be 1 (left), 2 (right), or 3 (middle)');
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
            return () => easykm.invokeNative('pressandreleasemousebutton', {
                mbtn: config.mouseButton,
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

    function startLoop(kind, config, toggleIfSame) {
        if (!VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        if (toggleIfSame && current && current.kind === kind) {
            stopCurrent();
            return { started: false, stopped: true, kind };
        }

        stopCurrent();

        const token = {};
        current = {
            kind,
            token,
            timer: null,
            durationTimer: null,
        };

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

    function spamMouseClick(mouseButton, intervalMs, delay, durationMs) {
        const config = normalizeMouseConfig(mouseButton, intervalMs, delay, durationMs);
        configs.spamMouseClick = config;
        selectedKind = 'spamMouseClick';
        return startLoop('spamMouseClick', config, true);
    }

    function spamKeyPress(key, intervalMs, delay, durationMs) {
        const config = normalizeKeyConfig(key, intervalMs, delay, durationMs);
        configs.spamKeyPress = config;
        selectedKind = 'spamKeyPress';
        return startLoop('spamKeyPress', config, true);
    }

    function startSelected() {
        return startLoop(selectedKind, configs[selectedKind], false);
    }

    return {
        spamMouseClick,
        spamKeyPress,
        stopCurrent,
        setSelectedScript,
        getSelectedScript,
        startSelected,
    };
}

module.exports = { createBaseScripts };
