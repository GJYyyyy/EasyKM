// 基础脚本：统一管理内置连点脚本与自定义 AST 脚本的选中、启动和停止。
// - configureScript 保存内置脚本参数；startSelected 启动当前选中脚本；stopCurrent 停止
// - 选中项可以是内置脚本名字符串，也可以是 { type: 'custom', source, id }
// - 选中脚本为 null 时启动快捷键不生效；configureScript 只保存参数不启动
// - 内置脚本 durationMs 默认 5000；为 0 时不限时；大于 0 时自动停止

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

function createBaseScripts(easykm, onRunningChanged = () => {}, customScripts = null) {
    let current = null; // { kind, token, timer, durationTimer, abortController }
    let selectedKind = null; // string | { type:'custom', source, id } | null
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
        if (current.abortController) current.abortController.abort();
        current = null;
        onRunningChanged(false);
        return true;
    }

    function isRunning() {
        return !!current;
    }

    // 只改选中项，不停止正在运行的脚本：清空与停止是两件事。
    function setSelectedScript(kind) {
        const cleared = kind === null || kind === undefined || kind === '';
        if (cleared) {
            selectedKind = null;
            return { selected: selectedKind };
        }

        if (typeof kind === 'object') {
            if (kind.type !== 'custom' || !kind.source || !kind.id) {
                throw new Error('invalid custom script selection');
            }
            if (!customScripts || !customScripts.get(kind.source, kind.id)) {
                throw new Error('custom script not found');
            }
            selectedKind = { type: 'custom', source: kind.source, id: kind.id };
            return { selected: selectedKind };
        }

        if (!VALID_SCRIPTS.has(kind)) {
            throw new Error(`unknown script: ${kind}`);
        }
        selectedKind = kind;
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
            if (mbtn === 4) return () => easykm.invokeNative('movemousewheel', { z: 1 });
            if (mbtn === 5) return () => easykm.invokeNative('movemousewheel', { z: -1 });
            return () => easykm.invokeNative('pressandreleasemousebutton', { mbtn });
        }
        const key = config.key;
        const numericKey =
            typeof key === 'number' ||
            (typeof key === 'string' && /^\d+$/.test(key.trim()));
        if (numericKey) {
            return () => easykm.invokeNative('pressandreleasekeybyvalue', { key: Number(key) });
        }
        return () => easykm.invokeNative('pressandreleasekeybyname', { key: String(key) });
    }

    function startLoop(kind, config) {
        if (!VALID_SCRIPTS.has(kind)) throw new Error(`unknown script: ${kind}`);
        stopCurrent();

        const token = {};
        current = {
            kind,
            token,
            timer: null,
            durationTimer: null,
            abortController: null,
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
            current.durationTimer = setTimeout(() => {
                if (current && current.token === token) stopCurrent();
            }, config.delayMs + config.durationMs);
        }

        return { started: true, kind, ...config };
    }

    // ── 自定义 AST 脚本 ──────────────────────────────────
    function waitMs(ms, signal) {
        return new Promise((resolve) => {
            if (signal.aborted || ms <= 0) return resolve();
            const onAbort = () => {
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(() => {
                signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    function requireNumber(value, name) {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`invalid ${name}`);
        return n;
    }

    // 兼容旧脚本里由低级钩子写入的左右修饰键专用 VK。
    function normalizeVk(vk) {
        return ({ 160: 16, 161: 16, 162: 17, 163: 17, 164: 18, 165: 18 })[vk] || vk;
    }

    function keyParams(params) {
        if (typeof params.key === 'number') return { key: normalizeVk(Math.trunc(params.key)), byValue: true };
        if (typeof params.key === 'string' && params.key.trim()) {
            return { key: params.key.trim(), byValue: false };
        }
        throw new Error('invalid key');
    }

    async function executeCommand(command, signal) {
        const p = command.params || {};
        switch (command.type) {
            // 键盘：主动产生按键输入
            case 'keyPress':
            case 'keyDown':
            case 'keyUp': {
                const key = keyParams(p);
                if (command.type === 'keyPress') {
                    return key.byValue
                        ? easykm.invokeNative('pressandreleasekeybyvalue', { key: key.key })
                        : easykm.invokeNative('pressandreleasekeybyname', { key: key.key });
                }
                if (command.type === 'keyDown') {
                    return key.byValue
                        ? easykm.invokeNative('presskeybyvalue', { key: key.key })
                        : easykm.invokeNative('presskeybyname', { key: key.key });
                }
                return key.byValue
                    ? easykm.invokeNative('releasekeybyvalue', { key: key.key })
                    : easykm.invokeNative('releasekeybyname', { key: key.key });
            }
            case 'inputString':
                if (typeof p.str !== 'string') throw new Error('invalid str');
                return easykm.invokeNative('inputstring', { str: p.str });
            case 'releaseAllKeys':
                return easykm.invokeNative('releaseallkey');

            // 鼠标：主动操作鼠标
            case 'mouseClick':
                return easykm.invokeNative('pressandreleasemousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
            case 'mouseDown':
                return easykm.invokeNative('pressmousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
            case 'mouseUp':
                return easykm.invokeNative('releasemousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
            case 'releaseAllMouseButtons':
                return easykm.invokeNative('releaseallmousebutton');
            case 'moveMouseTo':
                return easykm.invokeNative('movemouseto', {
                    x: requireNumber(p.x, 'x'), y: requireNumber(p.y, 'y'),
                });
            case 'moveMouseRelative':
                return easykm.invokeNative('movemouserelative', {
                    x: requireNumber(p.x, 'x'), y: requireNumber(p.y, 'y'),
                });
            case 'setMousePosition':
                return easykm.invokeNative('setmouseposition', {
                    x: requireNumber(p.x, 'x'), y: requireNumber(p.y, 'y'),
                });
            case 'mouseWheel':
                return easykm.invokeNative('movemousewheel', { z: requireNumber(p.z, 'z') });

            // 其它 / 脚本级：查询、配置与流程控制
            case 'wait':
                await waitMs(Math.max(0, requireNumber(p.durationMs, 'durationMs')), signal);
                return null;
            case 'isKeyPressed': {
                const key = keyParams(p);
                return key.byValue
                    ? easykm.invokeNative('iskeypressedbyvalue', { key: key.key })
                    : easykm.invokeNative('iskeypressedbyname', { key: key.key });
            }
            case 'isMouseButtonPressed':
                return easykm.invokeNative('ismousebuttonpressed', { mbtn: requireNumber(p.mbtn, 'mbtn') });
            case 'getMouseX':
                return easykm.invokeNative('getmousex');
            case 'getMouseY':
                return easykm.invokeNative('getmousey');
            case 'getCapsLock':
                return easykm.invokeNative('getcapslock');
            case 'getNumLock':
                return easykm.invokeNative('getnumlock');
            case 'setCaseSensitive':
                return easykm.invokeNative('setcasesensitive', { cs: requireNumber(p.cs, 'cs') });
            case 'setKeyDelay':
                return easykm.invokeNative('setpresskeydelay', {
                    mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                });
            case 'setInputStringInterval':
                return easykm.invokeNative('setinputstringintervaltime', {
                    mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                });
            case 'setMouseButtonDelay':
                return easykm.invokeNative('setpressmousebuttondelay', {
                    mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                });
            case 'setMouseMovementDelay':
                return easykm.invokeNative('setmousemovementdelay', {
                    mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                });
            case 'setMouseMovementSpeed':
                return easykm.invokeNative('setmousemovementspeed', { speedvalue: requireNumber(p.speedvalue, 'speedvalue') });
            default:
                throw new Error(`unknown command type: ${command.type}`);
        }
    }

    async function runCustomScript(record, signal, token) {
        const settings = customScripts.normalizeSettings(record.settings);
        await waitMs(settings.delayMs, signal);
        let loop = 0;
        while (!signal.aborted && (settings.loopCount === 0 || loop < settings.loopCount)) {
            for (const command of record.commands) {
                if (signal.aborted) return;
                await executeCommand(command, signal);
            }
            loop++;
            if (signal.aborted) return;
            if (settings.loopCount !== 0 && loop >= settings.loopCount) break;
            if (settings.intervalMs > 0) await waitMs(settings.intervalMs, signal);
        }
    }

    function startCustom(selection) {
        if (!customScripts) throw new Error('custom scripts unavailable');
        const record = customScripts.get(selection.source, selection.id);
        if (!record) throw new Error('custom script not found');
        if (!record.commands.length) throw new Error('空脚本不能启动');

        stopCurrent();
        const token = {};
        const abortController = new AbortController();
        const kind = `custom:${record.source}:${record.id}`;
        current = { kind, token, timer: null, durationTimer: null, abortController };
        onRunningChanged(true);

        runCustomScript(record, abortController.signal, token)
            .catch((err) => {
                if (!abortController.signal.aborted) {
                    console.error(`[${kind}] script stopped by error:`, err);
                }
            })
            .finally(() => {
                if (current && current.token === token) {
                    current = null;
                    onRunningChanged(false);
                }
            });

        return { started: true, kind, scriptId: record.id, source: record.source, name: record.name };
    }

    function startSelected() {
        if (!selectedKind) {
            return { started: false, reason: 'no script selected' };
        }
        if (typeof selectedKind === 'object') {
            return startCustom(selectedKind);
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
