// 将 native 上报的全局键鼠事件转换为自定义脚本 AST。
// 录制结果只使用按下/释放、等待、滚轮和“移动鼠标到”屏幕坐标定位命令，不生成“点击”类命令。
// 按键/鼠标按键/滚轮命令不读取移动参数，只有鼠标移动类命令会受 native 长驻设置影响；
// 录到鼠标移动时，开头补上“极速 + 4~4 延时”的移动参数，保持原操作节奏、避免回放添油加醋；
// 不录移动时不添加。

const RECORDING_MODES = new Set(['all', 'keyboard', 'mouse', 'mouseNoMove']);

function eventMatchesMode(event, mode) {
    if (mode === 'all') return true;
    if (mode === 'keyboard') return event.kind === 'keyDown' || event.kind === 'keyUp';
    if (mode === 'mouse') return typeof event.kind === 'string' && event.kind.startsWith('mouse');
    if (mode === 'mouseNoMove') {
        return typeof event.kind === 'string' && event.kind.startsWith('mouse') && event.kind !== 'mouseMove';
    }
    return false;
}

// 低级钩子上报的是左右键专用 VK（如 162=左 Ctrl），后端 byValue 接口
// 接受通用 VK（17=Ctrl）。录制时统一归一化，避免回放无效。
function normalizeVk(vk) {
    return ({ 160: 16, 161: 16, 162: 17, 163: 17, 164: 18, 165: 18 })[vk] || vk
}

const MODIFIER_VK_SET = new Set([16, 17, 18]);

// 从录制事件流中剔除录制启动/停止快捷键自身的按键，避免按组合键停止录制时把
// Ctrl/Alt/Shift 等修饰键也录进脚本。单 F 键（无修饰键）同样按主键剔除。
// 规则：
// - 修饰键按下先暂存，直到出现普通键或鼠标按键再决定是否提交；
// - 基础键按下时若与某个排除快捷键匹配（所需修饰键均已按下），丢弃本次暂存的
//   修饰键按下事件与基础键事件，并在对应按键抬起前持续忽略它们的重复/抬起事件；
// - 未匹配时按原顺序提交暂存事件，保证正常录制流程不受影响。
function filterExcludedHotkeyEvents(events, excludedHotkeys) {
    if (!Array.isArray(events) || !events.length) return events || [];
    const specs = (Array.isArray(excludedHotkeys) ? excludedHotkeys : [])
        .map((spec) => {
            if (!spec || !Number.isInteger(spec.vk)) return null;
            const modVks = Array.isArray(spec.modifierVks)
                ? spec.modifierVks.filter((vk) => MODIFIER_VK_SET.has(vk))
                : [];
            return { vk: normalizeVk(spec.vk), modVks: new Set(modVks) };
        })
        .filter(Boolean);
    if (!specs.length) return events.slice();

    const result = [];
    const pressedMods = new Set();
    // 暂存尚未被“使用”的修饰键按下事件，等下一个普通键/鼠标动作决定提交或丢弃。
    let pendingMods = [];
    const suppressedMods = new Set();
    const suppressedKeys = new Set();

    function flushPendingMods() {
        if (!pendingMods.length) return;
        for (const entry of pendingMods) result.push(entry.event);
        pendingMods = [];
    }

    for (const event of events) {
        if (!event || typeof event !== 'object') continue;
        if (event.kind === 'keyDown' || event.kind === 'keyUp') {
            const rawVk = Number(event.key);
            if (!Number.isInteger(rawVk)) continue;
            const vk = normalizeVk(rawVk);

            if (MODIFIER_VK_SET.has(vk)) {
                if (event.kind === 'keyDown') {
                    if (pressedMods.has(vk)) continue; // 忽略按住产生的自动重复
                    pressedMods.add(vk);
                    pendingMods.push({ modVk: vk, event });
                } else {
                    pressedMods.delete(vk);
                    if (suppressedMods.has(vk)) {
                        suppressedMods.delete(vk);
                        continue;
                    }
                    const hadPending = pendingMods.some((entry) => entry.modVk === vk);
                    if (hadPending) flushPendingMods();
                    result.push(event);
                }
                continue;
            }

            if (event.kind === 'keyDown') {
                if (suppressedKeys.has(vk)) continue; // 被排除快捷键主键的自动重复
                const match = specs.find(
                    (spec) => spec.vk === vk && [...spec.modVks].every((modVk) => pressedMods.has(modVk))
                );
                if (match) {
                    const dropped = new Set();
                    for (const entry of pendingMods) {
                        if (match.modVks.has(entry.modVk)) {
                            dropped.add(entry.modVk);
                        } else {
                            result.push(entry.event);
                        }
                    }
                    pendingMods = [];
                    for (const modVk of dropped) suppressedMods.add(modVk);
                    suppressedKeys.add(vk);
                    continue;
                }
                flushPendingMods();
                result.push(event);
            } else {
                if (suppressedKeys.has(vk)) {
                    suppressedKeys.delete(vk);
                    continue;
                }
                flushPendingMods();
                result.push(event);
            }
            continue;
        }

        // 鼠标移动不消耗修饰键暂存（按住修饰键移动鼠标很常见）；按键/滚轮动作则按真实输入提交。
        if (event.kind === 'mouseDown' || event.kind === 'mouseUp' || event.kind === 'mouseWheel') {
            flushPendingMods();
        }
        result.push(event);
    }
    flushPendingMods();
    return result;
}

function createRecorder() {
    let active = false;
    let name = '';
    let mode = 'all';
    let excludedHotkeys = [];
    let events = [];

    function begin(scriptName, recordingMode = 'all', options = {}) {
        if (!RECORDING_MODES.has(recordingMode)) throw new Error(`未知录制命令分类: ${recordingMode}`);
        active = true;
        name = scriptName;
        mode = recordingMode;
        excludedHotkeys = Array.isArray(options.excludedHotkeys) ? options.excludedHotkeys : [];
        events = [];
    }

    function push(event) {
        if (!active || !event || typeof event !== 'object') return;
        if (!eventMatchesMode(event, mode)) return;
        events.push(event);
    }

    function buildCommands() {
        const commands = [];
        let cursorTime = 0;
        let lastMoveX = null;
        let lastMoveY = null;
        const downKeys = new Set();

        function addWait(targetTime) {
            const waitMs = Math.max(0, Number(targetTime || 0) - cursorTime);
            if (waitMs >= 10) {
                // 录制得到的等待时间是固定延时，最小与最大都写当前值。
                commands.push({ type: 'wait', params: { minMs: waitMs, maxMs: waitMs } });
            }
            cursorTime = Math.max(cursorTime, Number(targetTime || 0));
        }

        for (const event of filterExcludedHotkeyEvents(events, excludedHotkeys).slice().sort((a, b) => (a.t || 0) - (b.t || 0))) {
            const time = Number(event.t || 0);
            if (event.kind === 'mouseMove') {
                const x = Number(event.x);
                const y = Number(event.y);
                if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
                if (lastMoveX === x && lastMoveY === y) continue;
                lastMoveX = x;
                lastMoveY = y;
                addWait(time);
                commands.push({ type: 'moveMouseTo', params: { x, y } });
                continue;
            }

            if (event.kind === 'keyDown') {
                const rawKey = Number(event.key);
                if (!Number.isInteger(rawKey)) continue;
                const key = normalizeVk(rawKey);
                if (downKeys.has(key)) continue;
                downKeys.add(key);
                addWait(time);
                commands.push({ type: 'keyDown', params: { key } });
                continue;
            }

            if (event.kind === 'keyUp') {
                const rawKey = Number(event.key);
                if (!Number.isInteger(rawKey)) continue;
                const key = normalizeVk(rawKey);
                downKeys.delete(key);
                addWait(time);
                commands.push({ type: 'keyUp', params: { key } });
                continue;
            }

            if (event.kind === 'mouseDown' || event.kind === 'mouseUp') {
                const mbtn = Number(event.mbtn);
                if (!Number.isInteger(mbtn)) continue;
                addWait(time);
                commands.push({
                    type: event.kind === 'mouseDown' ? 'mouseDown' : 'mouseUp',
                    params: { mbtn },
                });
                continue;
            }

            if (event.kind === 'mouseWheel') {
                const z = Number(event.z);
                if (!Number.isInteger(z) || z === 0) continue;
                addWait(time);
                commands.push({
                    type: 'mouseWheel',
                    params: { z: z > 0 ? 1 : -1 },
                });
            }
        }

        // 录到鼠标移动才写入移动参数命令：延时 4~4、速度 7、极速模式 3。
        // 按键、鼠标按键、滚轮命令不受这些移动参数影响；极速模式不读取速度等级，
        // 4~4 是命令层允许的最小延迟下限，兼顾回放节奏与 gbil 时序稳定性。
        const hasMouseMove = commands.some((command) => command.type === 'moveMouseTo');
        if (hasMouseMove) {
            commands.unshift(
                { type: 'setMouseMovementDelay', params: { mind: 4, maxd: 4 } },
                { type: 'setMouseMovementSpeed', params: { speedvalue: 7 } },
                { type: 'setMouseMovementMode', params: { mode: 3 } },
            );
        }

        return commands;
    }

    function finish() {
        active = false;
        const result = { name, commands: buildCommands() };
        name = '';
        excludedHotkeys = [];
        events = [];
        return result;
    }

    function cancel() {
        active = false;
        name = '';
        mode = 'all';
        excludedHotkeys = [];
        events = [];
    }

    function isActive() {
        return active;
    }

    return { begin, push, finish, cancel, isActive };
}

// 录制时头部的全局移动参数命令；复制到已有脚本时不应重复写入，避免覆盖目标脚本的全局设置。
const RECORDING_GLOBAL_SETTING_TYPES = new Set([
    'setMouseMovementDelay',
    'setMouseMovementSpeed',
    'setMouseMovementMode',
]);

// 供「保存到命令剪贴板」使用：只保留实际鼠键操作与必要的等待命令。
function filterClipboardCommands(commands) {
    return (Array.isArray(commands) ? commands : [])
        .filter((command) => command && !RECORDING_GLOBAL_SETTING_TYPES.has(command.type));
}

module.exports = {
    createRecorder,
    RECORDING_MODES,
    filterExcludedHotkeyEvents,
    filterClipboardCommands,
};
