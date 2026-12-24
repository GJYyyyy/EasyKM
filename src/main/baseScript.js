// 基础脚本：统一管理内置连点脚本与自定义 AST 脚本的选中、启动和停止。
// - configureScript 保存内置脚本参数；startSelected 启动当前选中脚本；stopCurrent 停止
// - 选中项可以是内置脚本名字符串，也可以是 { type: 'custom', id }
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

// 与 SDK 文档一致的键鼠参数默认值。脚本未添加对应参数命令时也按这些值运行：
// 每次自定义脚本开始执行前先重置为默认值，脚本里的参数命令再按需覆盖。
const SCRIPT_DEFAULT_NATIVE_PARAMS = [
    { method: 'setpresskeydelay', params: { mind: 30, maxd: 100 } },
    { method: 'setinputstringintervaltime', params: { mind: 60, maxd: 200 } },
    { method: 'setpressmousebuttondelay', params: { mind: 30, maxd: 100 } },
    { method: 'setmousemovementdelay', params: { mind: 4, maxd: 8 } },
    { method: 'setmousemovementspeed', params: { speedvalue: 7 } },
    { method: 'setmousemovementmode', params: { mode: 1 } },
];

const VALID_SCRIPTS = new Set(['spamMouseClick', 'spamKeyPress']);
const crypto = require('node:crypto');

// [min, max] 闭区间随机整数（加密强随机源）。
function randomIntInclusive(min, max) {
    const lo = Number(min);
    const hi = Number(max);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return 0;
    if (hi <= lo) return Math.trunc(lo);
    return crypto.randomInt(Math.trunc(lo), Math.trunc(hi) + 1);
}

function createBaseScripts(easykm, onRunningChanged = () => {}, customScripts = null, options = {}) {
    const requestDialog = options.requestDialog || null;
    const cancelDialog = options.cancelDialog || (() => 0);
    const onFinished = options.onFinished || (() => {});
    const onCountdownChanged = options.onCountdownChanged || (() => {});
    // 最长脚本运行时间（毫秒，0 表示不限）；由主进程按设置页配置提供。
    const getMaxRuntimeMs = typeof options.getMaxRuntimeMs === 'function' ? options.getMaxRuntimeMs : (() => 0);
    let current = null; // { kind, token, timer, durationTimer, runtimeTimer, countdownTimer, delayResolve, abortController }
    let selectedKind = null; // string | { type:'custom', id } | null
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

    // 让 native 中断正在执行的长耗时命令（带大延时的移动轨迹或按键/字符串输入）。
    // native 读取线程收到 cancel 后立即唤醒等待，Win32 后端会停在当前位置；
    // 只对 cancel 之前已发出的命令生效，随后的 releaseall 清理请求仍正常执行。
    // 同样不等待结果：native 可能正忙，写入 stdin 即可。
    function cancelNativePending() {
        try {
            const ret = easykm.invokeNative('cancel');
            if (ret && typeof ret.catch === 'function') ret.catch(() => {});
        } catch (_) { /* native 不可用时忽略 */ }
    }

    // 释放脚本运行期间残留的按下状态（keyDown / mouseDown 未在脚本内配对释放）。
    // 用 native 的 releaseall 命令一次性清空按键与鼠标键。这里不等待结果：
    // 停止流程不能被 IPC 阻塞，且命令按顺序写入 native stdin，会在 shutdown 之前执行。
    function releaseHeldInputs() {
        for (const method of ['releaseallkey', 'releaseallmousebutton']) {
            try {
                const ret = easykm.invokeNative(method);
                if (ret && typeof ret.catch === 'function') ret.catch(() => {});
            } catch (_) { /* native 不可用时忽略：退出清理仍有兜底 */ }
        }
    }

    // finishStatus: 'stopped' 手动停止（默认）、'success' 正常结束、'error' 失败、'silent' 不提示。
    function stopCurrent(finishStatus = 'stopped', error = '') {
        // 即使当前脚本已被判定结束（例如上一次停止后 native 仍在执行长移动），
        // 按停止键也要让 native 立刻中断。
        cancelNativePending();
        if (!current) return false;
        if (current.timer) clearTimeout(current.timer);
        if (current.durationTimer) clearTimeout(current.durationTimer);
        if (current.runtimeTimer) clearTimeout(current.runtimeTimer);
        if (current.countdownTimer) clearTimeout(current.countdownTimer);
        const resolveDelay = current.delayResolve;
        const controller = current.abortController;
        current = null;
        if (resolveDelay) resolveDelay(false);
        onCountdownChanged(null);
        onRunningChanged(false);
        if (controller) controller.abort();
        // 释放脚本可能残留的按键 / 鼠标键按下状态。
        releaseHeldInputs();
        // 脚本停止时，正在等待的弹窗必须立刻返回，否则 Promise 永远挂起。
        try { cancelDialog(); } catch (err) { console.error('[script] cancel dialog failed:', err); }
        if (finishStatus !== 'silent') {
            try { onFinished(finishStatus, String(error || '')); }
            catch (err) { console.error('[script] finish callback failed:', err); }
        }
        return true;
    }

    function isRunning() {
        return !!current;
    }

    function hasSelectedScript() {
        return selectedKind !== null;
    }

    // 启动等待由主进程管理：窗口隐藏时先显示倒计时，等待结束后再按设置隐藏。
    // 返回 false 表示等待期间被停止；停止时会同时清理计时器并唤醒 Promise。
    function waitForStartDelay(ms, token) {
        return new Promise((resolve) => {
            if (!current || current.token !== token) return resolve(false);
            if (ms <= 0) {
                onCountdownChanged(null);
                return resolve(true);
            }
            const deadline = Date.now() + ms;
            const tick = () => {
                if (!current || current.token !== token) return resolve(false);
                const remainingMs = Math.max(0, deadline - Date.now());
                onCountdownChanged({ remainingMs, totalMs: ms });
                if (remainingMs <= 0) {
                    current.countdownTimer = null;
                    current.delayResolve = null;
                    onCountdownChanged(null);
                    return resolve(true);
                }
                current.countdownTimer = setTimeout(tick, Math.min(100, remainingMs));
            };
            current.delayResolve = resolve;
            tick();
        });
    }

    // 只改选中项，不停止正在运行的脚本：清空与停止是两件事。
    function setSelectedScript(kind) {
        const cleared = kind === null || kind === undefined || kind === '';
        if (cleared) {
            selectedKind = null;
            return { selected: selectedKind };
        }

        if (typeof kind === 'object') {
            if (kind.type !== 'custom' || !kind.id) {
                throw new Error('invalid custom script selection');
            }
            if (!customScripts || !customScripts.get(kind.id)) {
                throw new Error('custom script not found');
            }
            selectedKind = { type: 'custom', id: kind.id };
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

    // 最长脚本运行时间：从实际开始执行（启动倒计时结束、默认参数生效后）起计时。
    // 超限时按 'timeout' 结束并提示「脚本已超限停止」；0 或非法值表示不限。
    // setTimeout 单次上限约 24.8 天，超出时按剩余时间分段续接。
    function armRuntimeLimit(token) {
        if (!current || current.token !== token) return;
        let limit;
        try { limit = Number(getMaxRuntimeMs()); } catch (_) { limit = 0; }
        if (!Number.isFinite(limit) || limit <= 0) return;
        const deadline = Date.now() + limit;
        const schedule = () => {
            if (!current || current.token !== token) return;
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
                stopCurrent('timeout', '脚本已超限停止');
                return;
            }
            current.runtimeTimer = setTimeout(schedule, Math.min(remaining, 0x7fffffff));
        };
        schedule();
    }

    function startLoop(kind, config) {
        if (!VALID_SCRIPTS.has(kind)) throw new Error(`unknown script: ${kind}`);
        stopCurrent('silent');

        const token = {};
        current = {
            kind,
            token,
            timer: null,
            durationTimer: null,
            runtimeTimer: null,
            countdownTimer: null,
            delayResolve: null,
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
                if (current && current.token === token) {
                    stopCurrent('error', err?.message || String(err));
                }
                return;
            }
            if (!current || current.token !== token) return;
            current.timer = setTimeout(tick, config.intervalMs);
        };

        waitForStartDelay(config.delayMs, token).then(async (ready) => {
            if (!ready || !current || current.token !== token) return;
            // 内置连点脚本也先从文档默认参数开始，避免受上一份自定义脚本遗留的延时设置影响。
            const defaultsApplied = await applyScriptDefaultParams({ aborted: false });
            if (!current || current.token !== token) return;
            if (!defaultsApplied.ok) {
                stopCurrent('error', defaultsApplied.error);
                return;
            }
            armRuntimeLimit(token);
            tick();
            if (config.durationMs > 0) {
                current.durationTimer = setTimeout(() => {
                    if (current && current.token === token) stopCurrent('success');
                }, config.durationMs);
            }
        });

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

    // 等待命令参数解析：新格式为 minMs~maxMs 随机区间；旧脚本只有 durationMs 时
    // 视为固定等待（minMs = maxMs = durationMs），与升级前行为一致。
    function resolveWaitRange(params) {
        let min;
        let max;
        if (params.minMs !== undefined || params.maxMs !== undefined) {
            min = params.minMs;
            max = params.maxMs;
            if (min === undefined || min === null || min === '' || max === undefined || max === null || max === '') {
                return { ok: false, error: '等待时间需要同时填写最小值和最大值（毫秒）' };
            }
        } else if (params.durationMs !== undefined) {
            min = params.durationMs;
            max = params.durationMs;
        } else {
            return { ok: false, error: '等待时间需要同时填写最小值和最大值（毫秒）' };
        }
        const lo = Number(min);
        const hi = Number(max);
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { ok: false, error: '等待时间必须是数字' };
        if (!Number.isInteger(lo) || !Number.isInteger(hi)) return { ok: false, error: '等待时间必须是整数（毫秒）' };
        if (lo < 0 || hi < 0) return { ok: false, error: '等待时间不能为负数' };
        if (lo > hi) return { ok: false, error: '最小等待时间不能大于最大等待时间' };
        return { ok: true, minMs: lo, maxMs: hi };
    }

    // 随机长等待只统计鼠标/键盘操作类命令（不含查询、等待、变量、弹窗与流程控制）。
    const LONG_REST_OPERATION_TYPES = new Set([
        'keyPress', 'keyDown', 'keyUp', 'releaseAllKeys', 'inputString',
        'mouseClick', 'mouseDown', 'mouseUp', 'releaseAllMouseButtons', 'mouseWheel',
        'moveMouseTo', 'moveMouseRelative', 'moveMouseRelativeToBase',
    ]);

    // 执行到触发条件时阻塞等待一次随机长休息，随后重新生成下一次触发时间/命令数。
    // 返回 true 表示等待期间被停止（signal 已中止）。
    async function maybeLongRest(context, signal, commandType) {
        const rest = context.longRest;
        if (!rest || signal.aborted) return false;
        if (rest.triggerMode === 'commands') {
            if (!commandType || !LONG_REST_OPERATION_TYPES.has(commandType)) return false;
            rest.count += 1;
            if (rest.count < rest.nextCount) return false;
        } else if (Date.now() < rest.nextTimeAt) {
            return false;
        }
        await waitMs(randomIntInclusive(rest.restMinMs, rest.restMaxMs), signal);
        if (signal.aborted) return true;
        if (rest.triggerMode === 'time') {
            rest.nextTimeAt = Date.now() + randomIntInclusive(rest.timeMinMs, rest.timeMaxMs);
        } else {
            rest.count = 0;
            rest.nextCount = randomIntInclusive(rest.commandMin, rest.commandMax);
        }
        return false;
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

    // 所有命令统一返回 { ok, value }。
    // - ok 表示命令是否正常执行完成；用户取消确认框属于正常结果（ok:true, value:false）。
    // - value 是供变量与后续判断使用的实际值；lastResult 只保存 value，不保存整个对象。
    function ok(value) {
        return { ok: true, value };
    }

    function fail(error, value = null) {
        return { ok: false, value, error: String(error) };
    }

    async function callNative(method, params = {}) {
        try {
            const result = await easykm.invokeNative(method, params);
            if (result && typeof result === 'object' && Object.prototype.hasOwnProperty.call(result, 'ok')) {
                if (result.ok === false) {
                    return fail(result.error || `${method} failed`, result.value ?? null);
                }
                if (Object.prototype.hasOwnProperty.call(result, 'value')) return ok(result.value);
                if (Object.prototype.hasOwnProperty.call(result, 'result')) return ok(result.result);
                return ok(result);
            }
            return ok(result);
        } catch (err) {
            return fail(err?.message || err);
        }
    }

    async function requestCommandDialog(kind, payload = {}) {
        if (!requestDialog) return fail('弹窗命令不可用');
        try {
            const result = await requestDialog(kind, payload);
            if (!result || result.ok === false) {
                return fail(result?.error || '弹窗请求失败', null);
            }
            return ok(result);
        } catch (err) {
            return fail(err?.message || err);
        }
    }

    function isValidVariableName(name) {
        return typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name.trim());
    }

    // 固定值支持 JSON 字面量：123、true、false、"文本"；无法解析时按原样字符串处理。
    function parseLiteral(raw) {
        if (typeof raw !== 'string') return raw;
        const text = raw.trim();
        if (!text) return '';
        try { return JSON.parse(text); } catch (_) { return raw; }
    }

    // 结构化对象校验：变量里的颜色/坐标对象必须字段齐全且类型正确。
    // parseLiteral 对拼错的 JSON 会静默降级成字符串，颜色比较场景下会让判断永远为假，故赋值时尽早失败。
    function isColorObject(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        return [value.r, value.g, value.b, value.a].every(
            (n) => Number.isInteger(n) && n >= 0 && n <= 255,
        );
    }

    function isCoordObject(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        return Number.isInteger(value.x) && Number.isInteger(value.y);
    }

    // setVariable 固定值来源专用：标量原样放行，对象必须是颜色或坐标结构，否则尽早报错。
    function parseVariableLiteral(raw, label) {
        const value = parseLiteral(raw);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            if (isColorObject(value) || isCoordObject(value)) return ok(value);
            return fail(`${label}对象格式不合法：颜色需 {r,g,b,a}（0-255 整数），坐标需 {x,y}（整数）`);
        }
        return ok(value);
    }

    function formatTemplateValue(value) {
        if (value === undefined) return '<未定义>';
        if (value === null) return 'null';
        if (typeof value === 'object') {
            try { return JSON.stringify(value); } catch (_) { return String(value); }
        }
        return String(value);
    }

    // 弹窗消息模板：${lastResult} 取上一条命令结果，${name} 取变量值。
    function resolveTemplate(template, context) {
        return String(template ?? '').replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name) => {
            if (name === 'lastResult') return formatTemplateValue(context.lastResult);
            if (Object.prototype.hasOwnProperty.call(context.variables, name)) {
                return formatTemplateValue(context.variables[name]);
            }
            return '<未定义>';
        });
    }

    const NOT_NUMERIC = Symbol('not-numeric');

    function numericValue(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : NOT_NUMERIC;
        if (typeof value === 'boolean') return value ? 1 : 0;
        if (typeof value === 'string') {
            const text = value.trim();
            if (!text) return NOT_NUMERIC;
            const number = Number(text);
            return Number.isFinite(number) ? number : NOT_NUMERIC;
        }
        return NOT_NUMERIC;
    }

    function truthy(value) {
        return !!value;
    }

    // 温和宽松相等：数字、数字字符串、布尔之间允许转换；对象和数组不参与隐式转换。
    function looseEqualValue(left, right) {
        const leftNumber = numericValue(left);
        const rightNumber = numericValue(right);
        if (leftNumber !== NOT_NUMERIC && rightNumber !== NOT_NUMERIC) {
            return leftNumber === rightNumber;
        }
        if (left === null || left === undefined || right === null || right === undefined) {
            return left === right;
        }
        if (typeof left === 'object' || typeof right === 'object') {
            // 合法的颜色/坐标对象按字段比较，让 == 与 switch case 也能匹配取色结果。
            // 旧脚本里本没有这类对象，不影响既有引用相等语义。
            if (isColorObject(left) && isColorObject(right)) {
                return ['r', 'g', 'b', 'a'].every((field) => left[field] === right[field]);
            }
            if (isCoordObject(left) && isCoordObject(right)) {
                return ['x', 'y'].every((field) => left[field] === right[field]);
            }
            return left === right;
        }
        return left === right;
    }

    function compareNumeric(left, right, compare) {
        const leftNumber = numericValue(left);
        const rightNumber = numericValue(right);
        if (leftNumber === NOT_NUMERIC || rightNumber === NOT_NUMERIC) return false;
        return compare(leftNumber, rightNumber);
    }

    // 颜色/坐标对象的精确相等：逐字段深比较，不做容差/色差（第一版语义）。
    // 操作数不是合法对象时明确报错，避免引用相等造成「永远不相等」的静默误判。
    function objectEqual(left, right, kind, fields) {
        const valid = kind === 'color' ? isColorObject : isCoordObject;
        if (!valid(left) || !valid(right)) {
            return fail(`${kind === 'color' ? '颜色' : '坐标'}比较要求两侧都是合法${kind === 'color' ? '颜色' : '坐标'}对象（${fields.join('、')}）`);
        }
        return ok(fields.every((field) => left[field] === right[field]));
    }

    function colorEqual(left, right) {
        return objectEqual(left, right, 'color', ['r', 'g', 'b', 'a']);
    }

    function pointEqual(left, right) {
        return objectEqual(left, right, 'point', ['x', 'y']);
    }

    // 颜色相似：RGB 各通道绝对差值 <= 容差，alpha 要求精确相等。
    // 容差来自 condition 参数 tolerance，缺省 10；非整数/越界明确报错，不静默降级。
    function colorSimilar(left, right, params) {
        if (!isColorObject(left) || !isColorObject(right)) {
            return fail('颜色相似比较要求两侧都是合法颜色对象（r、g、b、a）');
        }
        let tolerance = 10;
        if (params.tolerance !== undefined && params.tolerance !== null && params.tolerance !== '') {
            const n = Number(params.tolerance);
            if (!Number.isInteger(n) || n < 0 || n > 255) {
                return fail('颜色相似的容差必须是 0 到 255 的整数');
            }
            tolerance = n;
        }
        const similar = ['r', 'g', 'b'].every((field) => Math.abs(left[field] - right[field]) <= tolerance)
            && left.a === right.a;
        return ok(similar);
    }

    // condition 里允许直接运行的命令必须无副作用，否则判断会弹窗、移动鼠标或写入状态。
    const CONDITION_QUERY_TYPES = new Set([
        'getMouseX', 'getMouseY', 'getCapsLock', 'getNumLock',
        'isKeyPressed', 'isMouseButtonPressed', 'getPixelColor',
        // getWindowBase 只用于「设置变量」的即时查询命令（会按需还原最小化窗口）。
        'getWindowBase',
    ]);

    async function executeQueryCommand(type, params, signal, context) {
        if (!CONDITION_QUERY_TYPES.has(type)) return fail(`条件查询命令不合法: ${type || '空'}`);
        const queryParams = {};
        if (type === 'isKeyPressed') queryParams.key = params.key;
        if (type === 'isMouseButtonPressed') queryParams.mbtn = params.mbtn;
        if (type === 'getPixelColor') {
            queryParams.coordSource = params.coordSource;
            queryParams.coordX = params.coordX;
            queryParams.coordY = params.coordY;
            queryParams.coordVariable = params.coordVariable;
        }
        if (type === 'getWindowBase') {
            queryParams.windowName = params.windowName;
            queryParams.windowProcess = params.windowProcess;
        }
        // 直接调用 executeCommand，不写 lastResult，保持查询为纯读取。
        return await executeCommand({ type, params: queryParams }, signal, context);
    }

    // 通用操作数解析：condition 的左右值与 switch 的匹配表达式共用。
    // prefix 为字段名前缀（left / right / expression），label 用于报错文案。
    async function operandValue(params, prefix, context, signal, label) {
        const source = params[`${prefix}Source`] || 'literal';
        if (source === 'lastResult') return ok(context.lastResult);
        if (source === 'literal') return ok(parseLiteral(params[`${prefix}Literal`]));
        if (source === 'variable') {
            const name = String(params[`${prefix}Variable`] ?? '').trim();
            if (!isValidVariableName(name)) return fail(`${label}变量名不合法`);
            if (!Object.prototype.hasOwnProperty.call(context.variables, name)) {
                return fail(`${label}变量 ${name} 未定义`);
            }
            return ok(context.variables[name]);
        }
        if (source === 'command') {
            return await executeQueryCommand(params[`${prefix}Command`], {
                key: params[`${prefix}Key`],
                mbtn: params[`${prefix}Mbtn`],
                coordSource: params[`${prefix}CoordSource`],
                coordX: params[`${prefix}CoordX`],
                coordY: params[`${prefix}CoordY`],
                coordVariable: params[`${prefix}CoordVariable`],
            }, signal, context);
        }
        return fail(`未知${label}来源: ${source}`);
    }

    async function conditionOperand(params, side, context, signal) {
        return operandValue(params, side, context, signal, `条件${side === 'left' ? '左' : '右'}`);
    }

    async function evaluateCondition(params, context, signal) {
        const leftRet = await conditionOperand(params, 'left', context, signal);
        if (!leftRet.ok) return leftRet;
        const operator = params.operator || '==';

        if (operator === 'isTrue') return ok(truthy(leftRet.value));
        if (operator === 'isFalse') return ok(!truthy(leftRet.value));

        const rightRet = await conditionOperand(params, 'right', context, signal);
        if (!rightRet.ok) return rightRet;
        const left = leftRet.value;
        const right = rightRet.value;

        switch (operator) {
            case '==': return ok(looseEqualValue(left, right));
            case '!=': return ok(!looseEqualValue(left, right));
            case '===': return ok(left === right);
            case '!==': return ok(left !== right);
            case 'colorEquals': return colorEqual(left, right);
            case 'colorNotEquals': {
                const ret = colorEqual(left, right);
                return ret.ok ? ok(!ret.value) : ret;
            }
            case 'colorSimilar': return colorSimilar(left, right, params);
            case 'colorNotSimilar': {
                const ret = colorSimilar(left, right, params);
                return ret.ok ? ok(!ret.value) : ret;
            }
            case 'pointEquals': return pointEqual(left, right);
            case 'pointNotEquals': {
                const ret = pointEqual(left, right);
                return ret.ok ? ok(!ret.value) : ret;
            }
            case '>': return ok(compareNumeric(left, right, (a, b) => a > b));
            case '>=': return ok(compareNumeric(left, right, (a, b) => a >= b));
            case '<': return ok(compareNumeric(left, right, (a, b) => a < b));
            case '<=': return ok(compareNumeric(left, right, (a, b) => a <= b));
            case 'contains':
                if (Array.isArray(left)) return ok(left.includes(right));
                return ok(String(left ?? '').includes(String(right ?? '')));
            default:
                return fail(`未知条件操作符: ${operator}`);
        }
    }

    // 数值 for 循环：起始值包含，结束值不包含；step 为正时递增，为负时递减。
    // 计数变量写入普通变量表，每轮开始前更新；break/continue 由命令块执行器向上传递。
    async function executeForLoop(command, signal, context) {
        const p = command.params || {};
        const name = String(p.name ?? '').trim();
        if (!isValidVariableName(name)) {
            return { status: 'error', error: '循环变量名只能包含字母、数字和下划线，且不能以数字开头' };
        }
        if (name === 'lastResult') {
            return { status: 'error', error: 'lastResult 是内置名称，不能作为循环变量名' };
        }

        let start;
        let end;
        let step;
        try {
            start = requireNumber(p.start, 'start');
            end = requireNumber(p.end, 'end');
            step = requireNumber(p.step, 'step');
        } catch (err) {
            return { status: 'error', error: err.message };
        }
        if (step === 0) return { status: 'error', error: '循环步长不能为 0' };

        // 即使一次都不执行，也让调用方能在循环后读到起始值。
        context.variables[name] = start;
        let current = start;
        while (!signal.aborted) {
            if (step > 0 ? current >= end : current <= end) break;
            context.variables[name] = current;
            const outcome = await executeCommandList(command.bodyCommands, signal, context);
            if (outcome.status === 'break') break;
            if (outcome.status !== 'normal' && outcome.status !== 'continue') return outcome;

            const next = current + step;
            if (!Number.isFinite(next)) {
                return { status: 'error', error: '循环计数溢出，请检查起始值、结束值和步长' };
            }
            if (next === current) {
                return { status: 'error', error: '循环步长太小，无法推进计数变量' };
            }
            current = next;
        }
        return signal.aborted ? { status: 'cancelled' } : { status: 'normal' };
    }

    // switch：解析匹配表达式，用与条件相同的温和相等匹配 case。
    // - 命中后执行该 case 的 commands，然后跳出 switch（默认不穿透）。
    // - case 内的 break 只跳出 switch 本身，不透传到外层循环；continue 向上传递。
    // - 无匹配时执行 defaultCommands。lastResult 更新为匹配表达式的值。
    async function executeSwitch(command, signal, context) {
        const p = command.params || {};
        const expr = await operandValue(p, 'expression', context, signal, '匹配值');
        if (!expr.ok) return { status: 'error', error: expr.error };
        context.lastResult = expr.value ?? null;

        const cases = Array.isArray(command.cases) ? command.cases : [];
        for (const item of cases) {
            if (!item || typeof item !== 'object') continue;
            const caseValue = parseLiteral(item.value);
            if (!looseEqualValue(expr.value, caseValue)) continue;
            const outcome = await executeCommandList(item.commands, signal, context);
            // break 已在命令块执行时转化为 'break' 状态，这里消费掉，避免穿透外层循环。
            if (outcome.status === 'break') return { status: 'normal' };
            return outcome;
        }
        if (Array.isArray(command.defaultCommands)) {
            const outcome = await executeCommandList(command.defaultCommands, signal, context);
            if (outcome.status === 'break') return { status: 'normal' };
            return outcome;
        }
        return { status: 'normal' };
    }

    // 移动鼠标坐标解析：兼容旧脚本的 x/y 数字，并支持坐标变量（{x,y} 对象）
    // 与坐标对象字面量（JSON 文本）。统一返回 { ok, value:{x,y} }。
    function resolveMoveCoords(params, context, label = '坐标') {
        const source = params.coordSource || 'literal';
        if (source === 'variable') {
            const name = String(params.coordVariable ?? '').trim();
            if (!isValidVariableName(name)) return fail(`${label}变量名不合法`);
            if (!Object.prototype.hasOwnProperty.call(context.variables, name)) {
                return fail(`${label}变量 ${name} 未定义`);
            }
            const coord = context.variables[name];
            if (!isCoordObject(coord)) {
                return fail(`${label}变量 ${name} 不是有效坐标对象（需含整数 x、y）`);
            }
            return ok({ x: coord.x, y: coord.y });
        }
        if (source === 'object') {
            let coord;
            try {
                coord = JSON.parse(String(params.coordObject ?? '').trim());
            } catch (_) {
                return fail(`${label}对象格式不合法，应为 {"x": 100, "y": 200}`);
            }
            if (!isCoordObject(coord)) {
                return fail(`${label}对象需包含整数 x、y，如 {"x": 100, "y": 200}`);
            }
            return ok({ x: coord.x, y: coord.y });
        }
        if (source !== 'literal') return fail(`未知${label}来源: ${source}`);
        return ok({ x: requireNumber(params.x, 'x'), y: requireNumber(params.y, 'y') });
    }

    // 获取虚拟桌面矩形（物理像素）并缓存到脚本运行上下文；失败返回 null。
    async function getVirtualScreenRect(context) {
        if (context.virtualScreen) return context.virtualScreen;
        const ret = await callNative('getvirtualscreen');
        const v = ret.ok && ret.value;
        if (!v || !Number.isFinite(Number(v.width)) || !Number.isFinite(Number(v.height))) return null;
        context.virtualScreen = {
            x: Number(v.originX) || 0,
            y: Number(v.originY) || 0,
            w: Number(v.width),
            h: Number(v.height),
        };
        return context.virtualScreen;
    }

    // 落点随机偏移：以 (x, y) 为圆心、radius（全局设置，默认 0）为半径的圆内均匀取整数偏移点。
    // 用拒绝采样保证 dx^2+dy^2 <= radius^2，结果钳制在虚拟桌面内。
    async function jitterMoveTarget(x, y, rawRadius, context) {
        const radius = rawRadius === undefined || rawRadius === null || rawRadius === '' ? 0 : Number(rawRadius);
        if (!Number.isInteger(radius) || radius < 0) {
            return fail('落点随机偏移半径必须是非负整数（像素）');
        }
        if (radius === 0) return ok({ x, y });
        let offset = { x: 0, y: 0 };
        for (let i = 0; i < 128; i += 1) {
            const dx = randomIntInclusive(-radius, radius);
            const dy = randomIntInclusive(-radius, radius);
            if (dx * dx + dy * dy <= radius * radius) {
                offset = { x: dx, y: dy };
                break;
            }
        }
        let tx = x + offset.x;
        let ty = y + offset.y;
        const screen = await getVirtualScreenRect(context);
        if (screen) {
            tx = Math.min(screen.x + screen.w - 1, Math.max(screen.x, tx));
            ty = Math.min(screen.y + screen.h - 1, Math.max(screen.y, ty));
        }
        return ok({ x: tx, y: ty });
    }

    // 「移动鼠标到」的共用执行：接收已解析好的绝对坐标并交给 native。
    // 「相对移动鼠标（相对基点）」先把基点坐标 + 相对点偏移换算成绝对坐标，再走同一个入口，
    // 保证轨迹、移动延时、速度与模式与「移动鼠标到」共用同一实现。
    // 过冲修正仅在当前移动模式为贝塞尔曲线（模式 2）且已开启时生效：拆为两段
    // 「移动鼠标到」——先到起点→终点延长线后方随机的过冲点，再回拉到目标点；
    // 每段都走现成的 movemouseto（两段各自生成贝塞尔轨迹），距离受行程一半与屏幕边界约束。
    async function executeMoveMouseTo(x, y, context, signal) {
        const overshoot = context && context.overshoot;
        if (overshoot && overshoot.enabled && context.movementMode === 2
            && overshoot.maxPx > 0 && !(signal && signal.aborted)) {
            const rx = await callNative('getmousex');
            const ry = rx.ok ? await callNative('getmousey') : rx;
            const sx = rx.ok ? Number(rx.value) : NaN;
            const sy = ry.ok ? Number(ry.value) : NaN;
            if (Number.isFinite(sx) && Number.isFinite(sy)) {
                const vx = x - sx;
                const vy = y - sy;
                const dist = Math.hypot(vx, vy);
                if (dist >= 4) {
                    const maxByDist = Math.max(1, Math.floor(dist * 0.5));
                    const maxD = Math.min(overshoot.maxPx, maxByDist);
                    const minD = Math.min(Math.max(1, overshoot.minPx), maxD);
                    let d = randomIntInclusive(minD, maxD);
                    const ux = vx / dist;
                    const uy = vy / dist;
                    const screen = await getVirtualScreenRect(context);
                    let ox = Math.round(x + ux * d);
                    let oy = Math.round(y + uy * d);
                    while (d > 0 && screen
                        && (ox < screen.x || ox > screen.x + screen.w - 1
                            || oy < screen.y || oy > screen.y + screen.h - 1)) {
                        d -= 1;
                        ox = Math.round(x + ux * d);
                        oy = Math.round(y + uy * d);
                    }
                    if (d >= 1 && (ox !== x || oy !== y) && !(signal && signal.aborted)) {
                        await callNative('movemouseto', { x: ox, y: oy });
                        if (signal && signal.aborted) return ok(0);
                        return await callNative('movemouseto', { x, y });
                    }
                }
            }
        }
        return await callNative('movemouseto', { x, y });
    }

    // 目标窗口查找：与参数弹窗的窗口列表保持同样排序（进程名、标题），按保存的窗口名匹配，
    // 同标题优先匹配保存时的进程名，找不到再退回标题包含匹配；仍找不到返回 null。
    function normalizeWindowList(list) {
        return (Array.isArray(list) ? list : [])
            .map((item) => ({
                hwnd: Number(item && item.hwnd) || 0,
                title: String((item && item.title) ?? ''),
                processName: String((item && item.processName) ?? ''),
                minimized: !!(item && item.minimized),
            }))
            .filter((item) => item.hwnd)
            .sort((a, b) => {
                const proc = a.processName.localeCompare(b.processName, 'zh-CN');
                if (proc !== 0) return proc;
                return a.title.localeCompare(b.title, 'zh-CN');
            });
    }

    function pickWindowByName(windows, title, processName) {
        const wanted = String(title ?? '').trim();
        if (!wanted) return null;
        const procWanted = String(processName ?? '').trim();
        const sameProc = (w) => !procWanted || w.processName === procWanted;
        const exact = windows.filter((w) => w.title === wanted);
        const exactProc = exact.find(sameProc);
        if (exactProc) return exactProc;
        if (exact.length) return exact[0];
        const lower = wanted.toLowerCase();
        const contained = windows.filter((w) => w.title.toLowerCase().includes(lower));
        const containedProc = contained.find(sameProc);
        return containedProc || contained[0] || null;
    }

    // 「获取窗口基点」：按窗口名实时查找窗口并返回可见外框左上角 {x,y}（物理像素）。
    // 最小化时先尝试还原，还原失败或窗口不存在则报错中止脚本。
    async function getWindowBaseCoord(params, signal) {
        const title = String(params.windowName ?? params.windowTitle ?? '').trim();
        const processName = String(params.windowProcess ?? '').trim();
        if (!title) return fail('请选择目标窗口');
        const listed = await callNative('listwindows');
        if (!listed.ok) return fail(`获取窗口列表失败：${listed.error || ''}`);
        const windows = normalizeWindowList(listed.value && listed.value.windows);
        const found = pickWindowByName(windows, title, processName);
        if (!found) return fail(`未找到目标窗口：${title}`);
        let info = await callNative('getwindowinfo', { hwnd: found.hwnd });
        if (!info.ok) return fail('目标窗口不存在或已关闭');
        if (info.value && info.value.minimized) {
            const restored = await callNative('windowstate', { hwnd: found.hwnd, state: 'restore' });
            if (!restored.ok) return fail('目标窗口已最小化且还原失败');
            for (let i = 0; i < 20; i += 1) {
                await waitMs(30, signal);
                if (signal && signal.aborted) return fail('脚本已停止');
                info = await callNative('getwindowinfo', { hwnd: found.hwnd });
                if (!info.ok) return fail('目标窗口不存在或已关闭');
                if (!info.value || !info.value.minimized) break;
            }
            if (!info.ok) return fail('目标窗口不存在或已关闭');
            if (info.value && info.value.minimized) return fail('目标窗口已最小化且还原失败');
        }
        const rect = info.value && info.value.rect;
        const bx = Number(rect && rect.x);
        const by = Number(rect && rect.y);
        if (!Number.isFinite(bx) || !Number.isFinite(by)) return fail('无法读取目标窗口基点');
        return ok({ x: Math.round(bx), y: Math.round(by) });
    }

    async function executeCommand(command, signal, context) {
        const p = command.params || {};
        try {
            switch (command.type) {
                // 键盘：主动产生按键输入
                case 'keyPress':
                case 'keyDown':
                case 'keyUp': {
                    const key = keyParams(p);
                    if (command.type === 'keyPress') {
                        return await callNative(key.byValue ? 'pressandreleasekeybyvalue' : 'pressandreleasekeybyname', { key: key.key });
                    }
                    if (command.type === 'keyDown') {
                        return await callNative(key.byValue ? 'presskeybyvalue' : 'presskeybyname', { key: key.key });
                    }
                    return await callNative(key.byValue ? 'releasekeybyvalue' : 'releasekeybyname', { key: key.key });
                }
                case 'inputString':
                    if (typeof p.str !== 'string') throw new Error('invalid str');
                    return await callNative('inputstring', { str: p.str });
                case 'releaseAllKeys':
                    return await callNative('releaseallkey');

                // 鼠标：主动操作鼠标
                case 'mouseClick':
                    return await callNative('pressandreleasemousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
                case 'mouseDown':
                    return await callNative('pressmousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
                case 'mouseUp':
                    return await callNative('releasemousebutton', { mbtn: requireNumber(p.mbtn, 'mbtn') });
                case 'releaseAllMouseButtons':
                    return await callNative('releaseallmousebutton');
                case 'moveMouseTo':
                case 'moveMouseRelative': {
                    const coord = resolveMoveCoords(p, context);
                    if (!coord.ok) return coord;
                    if (command.type === 'moveMouseRelative') {
                        return await callNative('movemouserelative', { x: coord.value.x, y: coord.value.y });
                    }
                    const target = await jitterMoveTarget(coord.value.x, coord.value.y, context.jitterRadius, context);
                    if (!target.ok) return target;
                    return await executeMoveMouseTo(target.value.x, target.value.y, context, signal);
                }
                case 'moveMouseRelativeToBase': {
                    // 基点由全局「设置鼠标基点」设置，本命令只提供相对点坐标。
                    if (!context.baseCoord) {
                        return fail('未设置鼠标基点，请先执行「设置鼠标基点」命令');
                    }
                    const offset = resolveMoveCoords(p, context, '相对点');
                    if (!offset.ok) return offset;
                    if (!Number.isInteger(offset.value.x) || !Number.isInteger(offset.value.y)) {
                        return fail('相对点偏移必须是整数');
                    }
                    // 目标 = 已设基点 + 相对点偏移；落点随机偏移取自全局设置，再走「移动鼠标到」共用的执行入口。
                    const target = await jitterMoveTarget(
                        context.baseCoord.x + offset.value.x,
                        context.baseCoord.y + offset.value.y,
                        context.jitterRadius,
                        context,
                    );
                    if (!target.ok) return target;
                    return await executeMoveMouseTo(target.value.x, target.value.y, context, signal);
                }
                case 'mouseWheel':
                    return await callNative('movemousewheel', { z: requireNumber(p.z, 'z') });

                // 其它 / 脚本级：查询、配置与流程控制
                case 'wait': {
                    const range = resolveWaitRange(p);
                    if (!range.ok) return fail(range.error);
                    await waitMs(randomIntInclusive(range.minMs, range.maxMs), signal);
                    return ok(null);
                }
                case 'isKeyPressed': {
                    const key = keyParams(p);
                    return await callNative(key.byValue ? 'iskeypressedbyvalue' : 'iskeypressedbyname', { key: key.key });
                }
                case 'isMouseButtonPressed':
                    return await callNative('ismousebuttonpressed', { mbtn: requireNumber(p.mbtn, 'mbtn') });
                case 'getMouseX':
                    return await callNative('getmousex');
                case 'getMouseY':
                    return await callNative('getmousey');
                case 'getWindowBase':
                    return await getWindowBaseCoord(p, signal);
                case 'getCapsLock':
                    return await callNative('getcapslock');
                case 'getNumLock':
                    return await callNative('getnumlock');
                case 'getPixelColor': {
                    let x;
                    let y;
                    const coordSource = p.coordSource || 'literal';
                    if (coordSource === 'variable') {
                        const name = String(p.coordVariable ?? '').trim();
                        if (!isValidVariableName(name)) return fail('取色坐标变量名不合法');
                        if (!Object.prototype.hasOwnProperty.call(context.variables, name)) {
                            return fail(`取色坐标变量 ${name} 未定义`);
                        }
                        const coord = context.variables[name];
                        if (!coord || typeof coord !== 'object'
                            || typeof coord.x !== 'number' || typeof coord.y !== 'number') {
                            return fail(`取色坐标变量 ${name} 不是有效坐标对象（需含数值 x、y）`);
                        }
                        x = coord.x;
                        y = coord.y;
                    } else {
                        x = requireNumber(p.coordX, 'coordX');
                        y = requireNumber(p.coordY, 'coordY');
                        if (!Number.isInteger(x) || !Number.isInteger(y)) {
                            return fail('取色坐标必须是整数');
                        }
                    }
                    return await callNative('getpixel', { x, y });
                }
                case 'setCaseSensitive':
                    return await callNative('setcasesensitive', { cs: requireNumber(p.cs, 'cs') });
                case 'setKeyDelay':
                    return await callNative('setpresskeydelay', {
                        mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                    });
                case 'setInputStringInterval':
                    return await callNative('setinputstringintervaltime', {
                        mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                    });
                case 'setMouseButtonDelay':
                    return await callNative('setpressmousebuttondelay', {
                        mind: requireNumber(p.mind, 'mind'), maxd: requireNumber(p.maxd, 'maxd'),
                    });
                case 'setMouseMovementDelay': {
                    const mind = requireNumber(p.mind, 'mind');
                    const maxd = requireNumber(p.maxd, 'maxd');
                    if (mind < 4) return fail('鼠标移动延迟的最小值不能低于 4 毫秒');
                    if (maxd < mind) return fail('鼠标移动延迟的最大值不能小于最小值');
                    return await callNative('setmousemovementdelay', { mind, maxd });
                }
                case 'setMouseMovementSpeed':
                    return await callNative('setmousemovementspeed', { speedvalue: requireNumber(p.speedvalue, 'speedvalue') });
                case 'setRandomLongRest': {
                    const restMinMinutes = requireNumber(p.restMinMinutes, 'restMinMinutes');
                    const restMaxMinutes = requireNumber(p.restMaxMinutes, 'restMaxMinutes');
                    if (!Number.isInteger(restMinMinutes) || !Number.isInteger(restMaxMinutes)
                        || restMinMinutes < 1 || restMaxMinutes < 1) {
                        return fail('单次休息时长必须是不小于 1 的整数（分钟）');
                    }
                    if (restMinMinutes > restMaxMinutes) return fail('单次休息最小分钟数不能大于最大分钟数');
                    const triggerMode = p.triggerMode === 'commands' ? 'commands' : 'time';
                    const restMinMs = restMinMinutes * 60000;
                    const restMaxMs = restMaxMinutes * 60000;
                    if (triggerMode === 'time') {
                        const timeMinMinutes = requireNumber(p.timeMinMinutes, 'timeMinMinutes');
                        const timeMaxMinutes = requireNumber(p.timeMaxMinutes, 'timeMaxMinutes');
                        if (!Number.isInteger(timeMinMinutes) || !Number.isInteger(timeMaxMinutes)
                            || timeMinMinutes < 1 || timeMaxMinutes < 1) {
                            return fail('按时间触发的间隔必须是不小于 1 的整数（分钟）');
                        }
                        if (timeMinMinutes > timeMaxMinutes) return fail('按时间触发的最小分钟数不能大于最大分钟数');
                        const timeMinMs = timeMinMinutes * 60000;
                        const timeMaxMs = timeMaxMinutes * 60000;
                        context.longRest = {
                            triggerMode: 'time',
                            restMinMs,
                            restMaxMs,
                            timeMinMs,
                            timeMaxMs,
                            nextTimeAt: Date.now() + randomIntInclusive(timeMinMs, timeMaxMs),
                        };
                    } else {
                        const commandMin = requireNumber(p.commandMin, 'commandMin');
                        const commandMax = requireNumber(p.commandMax, 'commandMax');
                        if (!Number.isInteger(commandMin) || !Number.isInteger(commandMax)
                            || commandMin < 1 || commandMax < 1) {
                            return fail('按命令数触发的间隔必须是不小于 1 的整数');
                        }
                        if (commandMin > commandMax) return fail('按命令数触发的最小条数不能大于最大条数');
                        context.longRest = {
                            triggerMode: 'commands',
                            restMinMs,
                            restMaxMs,
                            commandMin,
                            commandMax,
                            count: 0,
                            nextCount: randomIntInclusive(commandMin, commandMax),
                        };
                    }
                    return ok({ triggerMode, restMinMinutes, restMaxMinutes });
                }
                case 'setBaseCoord': {
                    const base = resolveMoveCoords(p, context, '基点');
                    if (!base.ok) return base;
                    if (!Number.isInteger(base.value.x) || !Number.isInteger(base.value.y)) {
                        return fail('基点坐标必须是整数');
                    }
                    context.baseCoord = { x: base.value.x, y: base.value.y };
                    return ok({ x: base.value.x, y: base.value.y });
                }
                case 'setMouseJitter': {
                    const radius = requireNumber(p.radius, 'radius');
                    if (!Number.isInteger(radius) || radius < 0) {
                        return fail('落点随机偏移半径必须是非负整数（像素）');
                    }
                    context.jitterRadius = radius;
                    return ok({ radius });
                }
                case 'setMouseMovementMode': {
                    const mode = requireNumber(p.mode, 'mode');
                    const res = await callNative('setmousemovementmode', { mode });
                    if (res.ok) context.movementMode = mode;
                    return res;
                }
                case 'setMouseOvershoot': {
                    const enabled = Number(p.enabled) !== 0;
                    const minPx = requireNumber(p.minPx, 'minPx');
                    const maxPx = requireNumber(p.maxPx, 'maxPx');
                    if (!Number.isInteger(minPx) || !Number.isInteger(maxPx) || minPx < 0 || maxPx < 0) {
                        return fail('过冲距离必须是非负整数（像素）');
                    }
                    if (minPx > maxPx) return fail('最小过冲距离不能大于最大过冲距离');
                    context.overshoot = { enabled, minPx, maxPx };
                    return ok({ enabled, minPx, maxPx });
                }

                // 编程命令：变量与输出弹窗
                case 'setVariable': {
                    const name = String(p.name ?? '').trim();
                    if (!isValidVariableName(name)) {
                        return fail('变量名只能包含字母、数字和下划线，且不能以数字开头');
                    }
                    if (name === 'lastResult') {
                        return fail('lastResult 是内置名称，不能作为变量名');
                    }
                    let value;
                    if (p.source === 'lastResult') {
                        value = context.lastResult;
                    } else if (p.source === 'literal') {
                        const parsed = parseVariableLiteral(p.literal, '固定值');
                        if (!parsed.ok) return parsed;
                        value = parsed.value;
                    } else if (p.source === 'variable') {
                        const sourceName = String(p.variable ?? '').trim();
                        if (!isValidVariableName(sourceName)) return fail('来源变量名不合法');
                        if (!Object.prototype.hasOwnProperty.call(context.variables, sourceName)) {
                            return fail(`变量 ${sourceName} 未定义`);
                        }
                        value = context.variables[sourceName];
                    } else if (p.source === 'command') {
                        const query = await executeQueryCommand(p.command, p, signal, context);
                        if (!query.ok) return query;
                        value = query.value;
                    } else {
                        return fail(`未知变量来源: ${p.source}`);
                    }
                    context.variables[name] = value;
                    return ok(value);
                }
                case 'showInfo': {
                    const message = resolveTemplate(p.message, context);
                    const ret = await requestCommandDialog('info', { message });
                    if (!ret.ok) return ret;
                    if (ret.value.reason === 'stopped') return fail('脚本已停止');
                    return ok(message);
                }
                case 'showConfirm': {
                    const message = resolveTemplate(p.message, context);
                    const ret = await requestCommandDialog('confirm', { message });
                    if (!ret.ok) return ret;
                    if (ret.value.reason === 'stopped') return fail('脚本已停止');
                    return ok(ret.value.accepted === true);
                }
                case 'showInput': {
                    const message = resolveTemplate(p.message, context);
                    const defaultValue = resolveTemplate(p.defaultValue, context);
                    const ret = await requestCommandDialog('input', { message, defaultValue });
                    if (!ret.ok) return ret;
                    if (ret.value.reason === 'stopped') return fail('脚本已停止');
                    return ok(ret.value.cancelled ? null : ret.value.value);
                }
                default:
                    return fail(`unknown command type: ${command.type}`);
            }
        } catch (err) {
            return fail(err?.message || err);
        }
    }

    // 递归执行一个命令块。if/ifElse 的条件分支在这里展开，
    // 子块中的 break/continue/error 需要原样向上传递。
    async function executeCommandList(commands, signal, context) {
        if (!Array.isArray(commands)) return { status: 'normal' };
        for (const command of commands) {
            if (signal.aborted) return { status: 'cancelled' };
            if (!command || typeof command !== 'object') {
                return { status: 'error', error: '无效命令' };
            }
            if (command.type === 'break') return { status: 'break' };
            if (command.type === 'continue') return { status: 'continue' };
            // 按时间触发的随机长等待：在每条命令执行前检查是否到点。
            if (context.longRest && context.longRest.triggerMode === 'time') {
                if (await maybeLongRest(context, signal, null)) return { status: 'cancelled' };
            }

            if (command.type === 'if' || command.type === 'ifElse') {
                const condition = await evaluateCondition(command.params || {}, context, signal);
                if (signal.aborted) return { status: 'cancelled' };
                if (!condition.ok) return { status: 'error', error: condition.error };
                context.lastResult = condition.value;
                let block = null;
                if (condition.value) block = command.thenCommands;
                else if (command.type === 'ifElse') block = command.elseCommands;
                if (!block) continue;
                const outcome = await executeCommandList(block, signal, context);
                if (outcome.status !== 'normal') return outcome;
                continue;
            }

            if (command.type === 'for') {
                const outcome = await executeForLoop(command, signal, context);
                if (outcome.status !== 'normal') return outcome;
                continue;
            }

            if (command.type === 'switch') {
                const outcome = await executeSwitch(command, signal, context);
                if (outcome.status !== 'normal') return outcome;
                continue;
            }

            if (command.type === 'while') {
                while (!signal.aborted) {
                    const condition = await evaluateCondition(command.params || {}, context, signal);
                    if (signal.aborted) return { status: 'cancelled' };
                    if (!condition.ok) return { status: 'error', error: condition.error };
                    context.lastResult = condition.value;
                    if (!truthy(condition.value)) break;
                    if (!Array.isArray(command.bodyCommands)) continue;
                    const outcome = await executeCommandList(command.bodyCommands, signal, context);
                    if (outcome.status === 'break') break;
                    if (outcome.status === 'continue') continue;
                    if (outcome.status !== 'normal') return outcome;
                }
                if (signal.aborted) return { status: 'cancelled' };
                continue;
            }

            const result = await executeCommand(command, signal, context);
            if (signal.aborted) return { status: 'cancelled' };
            context.lastResult = result.value ?? null;
            if (!result.ok) return { status: 'error', error: result.error };
            // 按命令数触发的随机长等待：只累计鼠标/键盘操作类命令，达到条数后休息。
            if (context.longRest && context.longRest.triggerMode === 'commands') {
                if (await maybeLongRest(context, signal, command.type)) return { status: 'cancelled' };
            }
        }
        return { status: 'normal' };
    }

    async function applyScriptDefaultParams(signal) {
        for (const item of SCRIPT_DEFAULT_NATIVE_PARAMS) {
            if (signal.aborted) return fail('脚本已停止');
            const res = await callNative(item.method, item.params);
            if (!res.ok) return fail(`应用默认参数失败（${item.method}）：${res.error || ''}`);
        }
        return ok(true);
    }

    async function runCustomScript(record, signal, token) {
        const settings = customScripts.normalizeSettings(record.settings);
        const ready = await waitForStartDelay(settings.delayMs, token);
        if (!ready || signal.aborted) return { status: 'cancelled' };
        // 每次运行都从文档默认参数开始，避免上一份脚本遗留的参数影响本次运行；
        // 脚本内显式添加的参数命令会在后续执行时覆盖这里设置的默认值。
        const defaultsApplied = await applyScriptDefaultParams(signal);
        if (signal.aborted) return { status: 'cancelled' };
        if (!defaultsApplied.ok) return { status: 'error', error: defaultsApplied.error };
        armRuntimeLimit(token);
        // 变量表、lastResult 与脚本级鼠标设置每次运行重置一次；脚本级循环内共享同一份。
        const context = {
            lastResult: null,
            variables: Object.create(null),
            // 移动模式默认直线；落点偏移默认 0（精确落点）；基点默认未设置；过冲修正默认关闭。
            movementMode: 1,
            jitterRadius: 0,
            baseCoord: null,
            overshoot: { enabled: false, minPx: 0, maxPx: 0 },
            // 随机长等待默认关闭，仅在脚本内执行「设置随机长等待」命令后生效。
            longRest: null,
            virtualScreen: null,
        };
        let loop = 0;
        while (!signal.aborted && (settings.loopCount === 0 || loop < settings.loopCount)) {
            const outcome = await executeCommandList(record.commands, signal, context);
            if (outcome.status === 'break' || outcome.status === 'continue') {
                return { status: 'error', error: `${outcome.status} 只能用在循环中` };
            }
            if (outcome.status === 'error') {
                console.error('[script] command block failed:', outcome.error);
                return { status: 'error', error: outcome.error };
            }
            if (outcome.status === 'cancelled') return { status: 'cancelled' };
            loop++;
            if (signal.aborted) return { status: 'cancelled' };
            if (settings.loopCount !== 0 && loop >= settings.loopCount) break;
            if (settings.intervalMs > 0) await waitMs(settings.intervalMs, signal);
        }
        return signal.aborted ? { status: 'cancelled' } : { status: 'success' };
    }

    function startCustom(selection) {
        if (!customScripts) throw new Error('custom scripts unavailable');
        const record = customScripts.get(selection.id);
        if (!record) throw new Error('custom script not found');
        if (!record.commands.length) throw new Error('空脚本不能启动');

        stopCurrent('silent');
        const token = {};
        const abortController = new AbortController();
        const kind = `custom:${record.id}`;
        current = { kind, token, timer: null, durationTimer: null, runtimeTimer: null, countdownTimer: null, delayResolve: null, abortController };
        onRunningChanged(true);

        runCustomScript(record, abortController.signal, token)
            .then((outcome) => {
                if (!outcome || (outcome.status !== 'success' && outcome.status !== 'error')) return;
                if (!current || current.token !== token) return;
                try { onFinished(outcome.status, outcome.error || ''); }
                catch (err) { console.error('[script] finish callback failed:', err); }
            })
            .catch((err) => {
                if (abortController.signal.aborted) return;
                console.error(`[${kind}] script stopped by error:`, err);
                if (current && current.token === token) {
                    try { onFinished('error', err?.message || String(err)); }
                    catch (callbackErr) { console.error('[script] finish callback failed:', callbackErr); }
                }
            })
            .finally(() => {
                if (current && current.token === token) {
                    if (current.runtimeTimer) clearTimeout(current.runtimeTimer);
                    current = null;
                    onRunningChanged(false);
                    // 自然结束（success/error）不经过 stopCurrent，需在此释放残留的按键/鼠标键。
                    releaseHeldInputs();
                }
            });

        return { started: true, kind, scriptId: record.id, name: record.name, delayMs: customScripts.normalizeSettings(record.settings).delayMs };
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
        hasSelectedScript,
    };
}

module.exports = { createBaseScripts };
