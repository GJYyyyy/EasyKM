// 脚本命令弹窗通道。
// 主进程脚本执行到 showInfo/showConfirm/showInput 时等待这里的 Promise，
// 渲染层通过全局 CommandDialogHost 显示 Ant Design Vue Modal 并回传结果。
// CLI 也可通过 listPending/respond 查看并响应弹窗（响应后广播取消以关闭界面弹窗）。

function createCommandDialog({ broadcast = () => {}, showWindow = () => {}, hideWindow = () => {} } = {}) {
    let nextId = 1;
    const pending = new Map(); // id -> { resolve, meta }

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
        const meta = {
            id,
            kind,
            message: String(payload.message ?? ''),
            defaultValue: String(payload.defaultValue ?? ''),
            createdAt: Date.now(),
        };
        return new Promise((resolve) => {
            pending.set(id, { resolve, meta });
            showWindow();
            broadcast('command-dialog:show', { ...meta });
        });
    }

    function respond(id, payload = {}) {
        const entry = pending.get(id);
        if (!entry) return { ok: false, error: 'unknown dialog id' };
        pending.delete(id);
        hideWindow();
        entry.resolve({
            ok: true,
            accepted: payload.ok !== false,
            value: payload.value ?? null,
            cancelled: !!payload.cancelled,
            reason: payload.reason || (payload.cancelled ? 'user' : null),
        });
        // 关闭渲染层已显示的同一弹窗（CLI 响应时界面 Modal 也需要消失）。
        broadcast('command-dialog:cancel', { id });
        return { ok: true };
    }

    function cancelAll() {
        if (!pending.size) return 0;
        const ids = [...pending.keys()];
        for (const id of ids) {
            const entry = pending.get(id);
            pending.delete(id);
            entry.resolve({ ok: false, value: null, cancelled: true, reason: 'stopped' });
            broadcast('command-dialog:cancel', { id });
        }
        hideWindow();
        return ids.length;
    }

    function listPending() {
        return [...pending.values()].map((entry) => ({ ...entry.meta }));
    }

    return { request, respond, cancelAll, listPending };
}

module.exports = { createCommandDialog };
