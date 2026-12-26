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

function createRecorder() {
    let active = false;
    let name = '';
    let mode = 'all';
    let events = [];

    function begin(scriptName, recordingMode = 'all') {
        if (!RECORDING_MODES.has(recordingMode)) throw new Error(`未知录制命令分类: ${recordingMode}`);
        active = true;
        name = scriptName;
        mode = recordingMode;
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

        for (const event of events.slice().sort((a, b) => (a.t || 0) - (b.t || 0))) {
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
        events = [];
        return result;
    }

    function cancel() {
        active = false;
        name = '';
        mode = 'all';
        events = [];
    }

    function isActive() {
        return active;
    }

    return { begin, push, finish, cancel, isActive };
}

module.exports = { createRecorder, RECORDING_MODES };
