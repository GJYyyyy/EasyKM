// 脚本命令弹窗通道。
// 主进程脚本执行到 showInfo/showConfirm/showInput 时等待这里的 Promise，
// 渲染层通过全局 CommandDialogHost 显示 Ant Design Vue Modal 并回传结果。

function createCommandDialog({ broadcast = () => {}, showWindow = () => {}, hideWindow = () => {} } = {}) {
    let nextId = 1;
    const pending = new Map();

    function request(kind, payload = {}) {
        if (pending.size > 0) {
            return Promise.resolve({
                ok: false,
                value: null,
                cancelled: true,
                reason: 'busy',
                error: '已有弹窗等待响应',
            });
        }

        const id = `cmd_dialog_${nextId++}`;
        return new Promise((resolve) => {
            pending.set(id, resolve);
            showWindow();
            broadcast('command-dialog:show', {
                id,
                kind,
                message: String(payload.message ?? ''),
                defaultValue: String(payload.defaultValue ?? ''),
            });
        });
    }

    function respond(id, payload = {}) {
        const resolve = pending.get(id);
        if (!resolve) return { ok: false, error: 'unknown dialog id' };
        pending.delete(id);
        hideWindow();
        resolve({
            ok: true,
            accepted: payload.ok !== false,
            value: payload.value ?? null,
            cancelled: !!payload.cancelled,
            reason: payload.reason || (payload.cancelled ? 'user' : null),
        });
        return { ok: true };
    }

    function cancelAll() {
        if (!pending.size) return 0;
        const ids = [...pending.keys()];
        for (const id of ids) {
            const resolve = pending.get(id);
            pending.delete(id);
            resolve({ ok: false, value: null, cancelled: true, reason: 'stopped' });
            broadcast('command-dialog:cancel', { id });
        }
        hideWindow();
        return ids.length;
    }

    return { request, respond, cancelAll };
}

module.exports = { createCommandDialog };
