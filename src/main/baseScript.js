// 基础脚本：基于 initEasyKM 暴露的 invokeNative 实现连续点击 / 连续按键。
// - spamMouseClick / spamKeyPress 保留同一函数开关语义，并保存各自参数
// - Electron 主进程维护当前选中脚本；F7 启动选中脚本，F8 停止
// - 选中脚本为 null（首页）时 F7 不生效；configureScript 只保存参数不启动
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

    // kind 为 null / undefined / '' 时清空选中（首页场景），此时 F7/F8 不生效
    function setSelectedScript(kind) {
        const cleared = kind === null || kind === undefined || kind === '';
        if (!cleared && !VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        // 切换选中脚本时停止当前正在运行的脚本，避免旧脚本继续跑
        stopCurrent();
        selectedKind = cleared ? null : kind;
        return { selected: selectedKind };
    }

    function getSelectedScript() {
        return selectedKind;
    }

    // 只保存参数、不启动脚本。渲染层参数变化时调用，
    // 使「点击启动按钮」和「按 F7」使用同一份最新配置。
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
        if (!selectedKind) {
            // 首页未选中脚本时，F7 不启动任何东西
            return { started: false, reason: 'no script selected' };
        }
        return startLoop(selectedKind, configs[selectedKind], false);
    }

    return {
        spamMouseClick,
        spamKeyPress,
        stopCurrent,
        setSelectedScript,
        getSelectedScript,
        configureScript,
        startSelected,
    };
}

module.exports = { createBaseScripts };
