// 运行后端（gbil 专用硬件 / win32 模拟）与 gbil 硬件插拔的动态协调。
//
// 规则：
//   - 有脚本运行时不做任何实时调整：硬件事件忽略，等脚本结束后统一对账；
//   - 没有脚本运行时：
//       * 硬件拔出：若当前是 gbil 立即降级 win32 并提示界面隐藏「运行后端」；
//       * 硬件插入：仅当用户偏好为专用硬件（settings.backend === 'gbil'）时自动升回 gbil；
//         用户手动选过 Win32 模拟则保持 Win32，只显示「运行后端」选项。
//   - 脚本结束后：
//       * 硬件不在位：自动降级 win32；
//       * 硬件在位、当前不是 gbil、偏好为专用硬件：弹确认框询问是否切换到 gbil；
//         用户选择保持当前后端后，本次硬件连接期间不再重复提醒，直到硬件拔出或重启。
//   - settings.backend 只表示用户偏好：自动切换不修改偏好，只有用户在设置页/CLI
//     明确选择时才写入。

function createBackendManager({
    easykm,
    settings,
    isScriptRunning = () => false,
    broadcastSettingsChanged = () => {},
    promptSwitch = () => {},
    logger = console,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    reconcileDelayMs = 200,
    promptTimeoutMs = 60000,
} = {}) {
    let declined = false;        // 本次连接已选择保持 Win32
    let promptPending = false;   // 已发出提示等待用户选择
    let promptTimer = null;
    let runTimer = null;
    let lastRunning = false;
    let disposed = false;
    let queue = Promise.resolve();

    function preferred() {
        return settings.get().backend === 'win32' ? 'win32' : 'gbil';
    }

    function clearPromptTimer() {
        if (promptTimer) {
            clearTimeoutFn(promptTimer);
            promptTimer = null;
        }
    }

    function resetPromptState() {
        clearPromptTimer();
        promptPending = false;
        declined = false;
    }

    function schedulePromptTimeout() {
        promptTimer = setTimeoutFn(() => {
            promptTimer = null;
            promptPending = false;
        }, promptTimeoutMs);
        if (promptTimer && typeof promptTimer.unref === 'function') promptTimer.unref();
    }

    function enqueueReconcile(options) {
        const task = queue.then(async () => {
            if (disposed) return { action: 'disposed' };
            if (isScriptRunning()) return { action: 'deferred' };
            return await reconcileNow(options);
        }).catch((err) => {
            try { logger.error('[backend] reconcile failed:', err); } catch (_) { /* ignore */ }
            return { action: 'error', error: (err && err.message) || String(err) };
        });
        queue = task;
        return task;
    }

    async function reconcileNow({ afterScript = false } = {}) {
        let info;
        try {
            info = await easykm.refreshBackendInfo();
        } catch (err) {
            return { action: 'error', error: (err && err.message) || String(err) };
        }
        if (isScriptRunning()) return { action: 'deferred', info };

        // 硬件不在位：无论偏好如何都降级 Win32，并重置本次连接的提示状态。
        if (!info.hardware) {
            resetPromptState();
            let switched = false;
            if (info.backend !== 'win32') {
                try {
                    const ret = await easykm.setBackend('win32');
                    if (ret && ret.info) info = ret.info;
                    else info = easykm.getBackendInfo();
                    switched = !!(ret && ret.ok);
                } catch (err) {
                    try { logger.error('[backend] auto downgrade failed:', err); } catch (_) { /* ignore */ }
                }
            }
            try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
            return { action: switched ? 'downgraded' : 'none', info };
        }

        // 硬件在位且已经在用 gbil：无需处理，清空提示状态。
        if (info.backend === 'gbil') {
            resetPromptState();
            try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
            return { action: 'none', info };
        }

        // 硬件在位但当前是 win32。
        if (afterScript) {
            if (!isScriptRunning() && preferred() === 'gbil' && !declined && !promptPending) {
                promptPending = true;
                try {
                    promptSwitch({ hardware: true, backend: info.backend });
                } catch (err) {
                    try { logger.error('[backend] prompt failed:', err); } catch (_) { /* ignore */ }
                    promptPending = false;
                }
                if (promptPending) schedulePromptTimeout();
            }
            try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
            return { action: promptPending ? 'prompt' : 'none', info };
        }

        // 空闲时插入硬件：尊重用户手动选择，只有偏好为专用硬件才自动升级。
        if (preferred() === 'gbil') {
            let ret = null;
            try {
                ret = await easykm.setBackend('gbil');
            } catch (err) {
                try { logger.error('[backend] auto upgrade failed:', err); } catch (_) { /* ignore */ }
            }
            if (ret && ret.ok) {
                resetPromptState();
                if (ret.info) info = ret.info;
                try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
                return { action: 'upgraded', info };
            }
            if (ret && ret.info) info = ret.info;
            try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
            return { action: 'none', info };
        }

        try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
        return { action: 'none', info };
    }

    // 无脚本运行时的硬件插拔事件。脚本运行中直接忽略，结束后统一对账。
    function handleHardwareEvent() {
        if (isScriptRunning()) return Promise.resolve({ action: 'deferred' });
        return enqueueReconcile({ afterScript: false });
    }

    // 脚本运行态变化：自然结束/手动停止/静默停止都会经过这里。
    // 运行中记录状态；变为未运行时延迟一小段再对账，确保 script:finished 等事件先发出。
    function notifyRunningChanged(runningState) {
        const running = !!runningState;
        if (running) {
            lastRunning = true;
            if (runTimer) {
                clearTimeoutFn(runTimer);
                runTimer = null;
            }
            return;
        }
        const wasRunning = lastRunning;
        lastRunning = false;
        if (!wasRunning || disposed) return;
        if (runTimer) clearTimeoutFn(runTimer);
        runTimer = setTimeoutFn(() => {
            runTimer = null;
            if (disposed || isScriptRunning()) return;
            enqueueReconcile({ afterScript: true });
        }, reconcileDelayMs);
        if (runTimer && typeof runTimer.unref === 'function') runTimer.unref();
    }

    // 设置页/CLI 明确选择了运行后端：视为用户偏好更新，清空本次连接的一次性提示状态。
    function notifyUserSelected() {
        resetPromptState();
    }

    // 脚本结束后提示框的用户选择。accept=true 时切换到 gbil 并广播设置同步设置页。
    async function respondSwitchPrompt(accept) {
        clearPromptTimer();
        promptPending = false;
        if (!accept) {
            declined = true;
            return { ok: true, switched: false };
        }
        if (isScriptRunning()) {
            return { ok: false, error: '脚本运行中不能修改设置' };
        }
        try {
            const ret = await easykm.setBackend('gbil');
            if (!ret || !ret.ok) {
                return {
                    ok: false,
                    error: (ret && ret.reason) || 'gbil 后端不可用',
                    backend: ret && ret.info,
                };
            }
            declined = false;
            try { broadcastSettingsChanged(); } catch (_) { /* ignore */ }
            return { ok: true, switched: true, backend: ret.info };
        } catch (err) {
            return { ok: false, error: (err && err.message) || String(err) };
        }
    }

    function getState() {
        return {
            declined,
            promptPending,
            preferred: preferred(),
            lastRunning,
        };
    }

    function dispose() {
        disposed = true;
        clearPromptTimer();
        if (runTimer) {
            clearTimeoutFn(runTimer);
            runTimer = null;
        }
    }

    return {
        handleHardwareEvent,
        notifyRunningChanged,
        notifyUserSelected,
        respondSwitchPrompt,
        reconcileNow,
        getState,
        dispose,
    };
}

module.exports = { createBackendManager };
