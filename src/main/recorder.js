// 将 native 上报的全局键鼠事件转换为自定义脚本 AST。
// 录制结果只使用按下/释放、等待、滚轮和绝对定位命令，不生成“点击”类命令。

const RECORDING_MODES = new Set(['all', 'keyboard', 'mouse']);

function eventMatchesMode(event, mode) {
    if (mode === 'all') return true;
    if (mode === 'keyboard') return event.kind === 'keyDown' || event.kind === 'keyUp';
    if (mode === 'mouse') return typeof event.kind === 'string' && event.kind.startsWith('mouse');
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
                commands.push({ type: 'wait', params: { durationMs: waitMs } });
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
                commands.push({ type: 'setMousePosition', params: { x, y } });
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
