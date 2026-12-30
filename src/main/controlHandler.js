// 控制接口操作分发：把 CLI 的 op 映射到正在运行的主进程能力。
// 依赖由 main.js 注入（闭包内已有脚本/设置/取色窗口/录制逻辑），这里只负责
// 参数校验、结构统一和错误包装，不直接操作 Electron 窗口或 native 进程。

const fs = require('node:fs');
const path = require('node:path');

function fail(error, extra = {}) {
    return { ok: false, error: String(error || '未知错误'), ...extra };
}

function requireString(value, label, { allowEmpty = false } = {}) {
    if (typeof value !== 'string') throw new Error(`${label}必须是字符串`);
    if (!allowEmpty && !value.trim()) throw new Error(`${label}不能为空`);
    return value;
}

function requireInteger(value, label, { min = -Infinity, max = Infinity } = {}) {
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
        const range = Number.isFinite(min) && Number.isFinite(max)
            ? `${min} 到 ${max} 之间的整数`
            : Number.isFinite(min) ? `不小于 ${min} 的整数` : Number.isFinite(max) ? `不大于 ${max} 的整数` : '整数';
        throw new Error(`${label}必须是${range}`);
    }
    return n;
}

function normalizeDecision(decision) {
    if (decision === undefined || decision === null || decision === '') return null;
    const value = String(decision).trim().toLowerCase();
    if (!['overwrite', 'keep-both', 'skip'].includes(value)) {
        throw new Error('decision 只能是 overwrite、keep-both 或 skip');
    }
    return value;
}

function ensureExtension(filePath, ext) {
    return filePath.toLowerCase().endsWith(ext) ? filePath : `${filePath}${ext}`;
}

function createControlHandler(deps) {
    const {
        app,
        settings,
        customScripts,
        scripts,
        easykm,
        logServer,
        commandDialog,
    } = deps;

    function runtime() {
        return deps.getRuntimeState();
    }

    function runtimeSnapshot() {
        const rt = runtime();
        return {
            recording: rt.recording,
            window: rt.window,
            hotkeys: rt.hotkeys,
            lastRun: rt.lastRun,
        };
    }

    function statusPayload() {
        return {
            ok: true,
            pid: process.pid,
            version: app.getVersion(),
            isPackaged: app.isPackaged,
            isAdmin: deps.isAdmin(),
            scriptRunning: scripts.isRunning(),
            selected: scripts.getSelectedScript(),
            ...runtimeSnapshot(),
            backend: easykm.getBackendInfo(),
            settings: settings.get(),
            scriptsDir: customScripts.getDirInfo(),
            log: {
                ...logServer.getState(),
                urls: logServer.urls(),
            },
            update: deps.getUpdateState ? deps.getUpdateState() : undefined,
            control: { port: deps.getControlPort() },
        };
    }

    function guardScriptEditable() {
        if (scripts.isRunning()) throw new Error('脚本运行中不能修改脚本');
    }

    function broadcastScriptsChanged() {
        try { deps.broadcastScriptsChanged(); } catch (_) { /* ignore */ }
    }

    function broadcastSelected() {
        try { deps.broadcastSelection(scripts.getSelectedScript()); } catch (_) { /* ignore */ }
    }

    async function handleSettingsSet(payload) {
        const key = requireString(payload.key, '设置键名');
        const rawValue = payload.value;
        const rt = runtime();
        const hotkeyKeyMap = {
            recordStartHotkey: 'recordStart',
            recordStopHotkey: 'recordStop',
            startHotkey: 'start',
            stopHotkey: 'stop',
            pickerToggleHotkey: 'pickerToggle',
        };
        if (Object.prototype.hasOwnProperty.call(hotkeyKeyMap, key)) {
            const next = { ...rt.hotkeys, [hotkeyKeyMap[key]]: String(rawValue ?? '').trim() };
            return await deps.updateHotkeysSetting(next.recordStart, next.recordStop, next.start, next.stop, next.pickerToggle);
        }
        if (key === 'hotkeys') {
            if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
                throw new Error('hotkeys 必须是包含 recordStart / recordStop / start / stop / pickerToggle 的对象');
            }
            const next = { ...rt.hotkeys, ...rawValue };
            return await deps.updateHotkeysSetting(next.recordStart, next.recordStop, next.start, next.stop, next.pickerToggle);
        }
        return await deps.setSettingByKey(key, rawValue);
    }

    async function handleScriptsImport(payload) {
        if (scripts.isRunning()) return fail('脚本运行中不能导入脚本');
        if (!Array.isArray(payload.paths) || !payload.paths.length) return fail('未选择要导入的文件');
        const filePaths = payload.paths.map((item) => requireString(item, '导入文件路径'));
        for (const filePath of filePaths) {
            if (!path.isAbsolute(filePath)) return fail(`导入路径必须是绝对路径：${filePath}`);
        }
        const decision = normalizeDecision(payload.decision);
        const prepared = customScripts.prepareImport(filePaths);
        if (!prepared || !prepared.ok) return prepared || fail('导入失败');
        if (!prepared.pending) {
            broadcastScriptsChanged();
            return prepared;
        }
        if (!decision) {
            return { ...prepared, needsDecision: true };
        }
        const committed = customScripts.commitImport(prepared.importId, decision === 'skip' ? 'skip' : decision);
        if (committed && committed.ok && (committed.imported || committed.overwritten || committed.renamed)) {
            broadcastScriptsChanged();
        }
        return committed;
    }

    async function handleScriptsImportCommit(payload) {
        if (scripts.isRunning()) return fail('脚本运行中不能导入脚本');
        const importId = requireString(payload.importId, 'importId');
        const decision = normalizeDecision(payload.decision);
        if (!decision) throw new Error('必须指定 decision（overwrite / keep-both / skip）');
        const result = customScripts.commitImport(importId, decision === 'skip' ? 'skip' : decision);
        if (result && result.ok && (result.imported || result.overwritten || result.renamed)) {
            broadcastScriptsChanged();
        }
        return result;
    }

    async function handle(op, payload = {}) {
        try {
            switch (op) {
                // ── 应用 ────────────────────────────────────
                case 'app.status':
                    return statusPayload();
                case 'app.show':
                    deps.showMainWindow();
                    return { ok: true };
                case 'app.hide':
                    deps.hideMainWindow();
                    return { ok: true };
                case 'app.openSettings':
                    deps.showSettingsWindow();
                    return { ok: true };
                case 'app.quit':
                    setTimeout(() => { try { deps.requestAppQuit('cli'); } catch (_) { /* ignore */ } }, 150);
                    return { ok: true, quitting: true };
                case 'app.restartAdmin': {
                    const result = await deps.restartAsAdmin();
                    return result && typeof result === 'object' ? result : { ok: !!result };
                }

                // ── 自定义脚本 ───────────────────────────────
                case 'scripts.list': {
                    const list = customScripts.list();
                    return {
                        ok: true,
                        selected: scripts.getSelectedScript(),
                        scripts: list,
                    };
                }
                case 'scripts.get': {
                    const id = requireString(payload.id, '脚本 ID');
                    const record = customScripts.get(id);
                    if (!record) return fail(`脚本不存在：${id}`);
                    if (record.broken) return fail(`脚本文件已损坏：${id}`);
                    return { ok: true, script: record };
                }
                case 'scripts.selected':
                    return { ok: true, selected: scripts.getSelectedScript() };
                case 'scripts.create': {
                    guardScriptEditable();
                    const name = requireString(payload.name, '脚本名称');
                    const created = customScripts.create(name);
                    let script = created;
                    const hasContent = payload.settings !== undefined || payload.commands !== undefined;
                    if (hasContent) {
                        script = customScripts.update(created.id, {
                            name: payload.name,
                            settings: payload.settings === undefined ? created.settings : payload.settings,
                            commands: payload.commands === undefined ? created.commands : payload.commands,
                        });
                    }
                    broadcastScriptsChanged();
                    return { ok: true, script };
                }
                case 'scripts.update': {
                    guardScriptEditable();
                    const id = requireString(payload.id, '脚本 ID');
                    const existing = customScripts.get(id);
                    if (!existing) return fail(`脚本不存在：${id}`);
                    if (existing.broken) return fail(`脚本文件已损坏：${id}`);
                    if (!payload.patch || typeof payload.patch !== 'object' || Array.isArray(payload.patch)) {
                        return fail('patch 必须是对象');
                    }
                    const script = customScripts.update(id, payload.patch);
                    broadcastScriptsChanged();
                    return { ok: true, script };
                }
                case 'scripts.delete': {
                    guardScriptEditable();
                    const id = requireString(payload.id, '脚本 ID');
                    if (!customScripts.get(id)) return fail(`脚本不存在：${id}`);
                    const selected = scripts.getSelectedScript();
                    const wasSelected = !!(selected && typeof selected === 'object' && selected.type === 'custom' && selected.id === id);
                    const result = customScripts.remove(id);
                    if (wasSelected) {
                        scripts.setSelectedScript(null);
                        broadcastSelected();
                        deps.refreshTrayMenu();
                    }
                    broadcastScriptsChanged();
                    return { ok: true, ...result, selectionCleared: wasSelected };
                }
                case 'scripts.select': {
                    const kind = payload.kind === undefined ? null : payload.kind;
                    const result = scripts.setSelectedScript(kind);
                    deps.broadcastSelection(result.selected);
                    deps.refreshTrayMenu();
                    return { ok: true, ...result };
                }
                case 'scripts.configure': {
                    const kind = requireString(payload.kind, '内置脚本类型');
                    const params = payload.params;
                    if (!params || typeof params !== 'object' || Array.isArray(params)) {
                        return fail('params 必须是对象');
                    }
                    const result = scripts.configureScript(kind, params);
                    return { ok: true, ...result };
                }
                case 'scripts.start':
                case 'scripts.run': {
                    if (op === 'scripts.run' && payload.kind !== undefined) {
                        scripts.setSelectedScript(payload.kind);
                        deps.broadcastSelection(scripts.getSelectedScript());
                        deps.refreshTrayMenu();
                    }
                    const ret = deps.startSelectedScript();
                    if (ret && ret.started === false) {
                        const reasons = {
                            'no script selected': '没有选中的脚本，请先用 script select 选择脚本',
                            recording: '正在录制，不能启动脚本',
                        };
                        return {
                            ok: false,
                            started: false,
                            reason: ret.reason || '',
                            error: reasons[ret.reason] || ret.reason || '启动失败',
                            selected: scripts.getSelectedScript(),
                        };
                    }
                    return { ok: true, ...(ret || {}), selected: scripts.getSelectedScript() };
                }
                case 'scripts.stop': {
                    const stopped = deps.stopCurrentScript();
                    return { ok: true, stopped: !!stopped };
                }
                case 'scripts.export': {
                    if (!Array.isArray(payload.ids) || !payload.ids.length) return fail('请提供要导出的脚本 ID');
                    const ids = [];
                    const seen = new Set();
                    for (const rawId of payload.ids) {
                        const id = requireString(rawId, '脚本 ID');
                        if (seen.has(id)) continue;
                        seen.add(id);
                        const exportRecord = customScripts.get(id);
                        if (!exportRecord) return fail(`脚本不存在：${id}`);
                        if (exportRecord.broken) return fail(`脚本文件已损坏：${id}`);
                        ids.push(id);
                    }
                    const outPath = requireString(payload.outPath, '导出路径');
                    if (!path.isAbsolute(outPath)) return fail('导出路径必须是绝对路径');
                    // 单个脚本与多选导出统一使用 zip（含脚本图片文件夹）。
                    const filePath = ensureExtension(outPath, '.zip');
                    const exported = customScripts.exportScriptsToZip(ids, filePath);
                    return { ok: true, ...exported, filePath, format: 'zip', count: exported.count ?? ids.length };
                }
                case 'scripts.import':
                    return await handleScriptsImport(payload);
                case 'scripts.importCommit':
                    return await handleScriptsImportCommit(payload);

                // ── 录制 ────────────────────────────────────
                case 'recording.start': {
                    const name = requireString(payload.name, '录制脚本名称');
                    const mode = payload.mode === undefined ? 'all' : String(payload.mode);
                    const delayMs = payload.delayMs === undefined ? 3000 : requireInteger(payload.delayMs, '录制倒计时', { min: 0 });
                    const result = await deps.prepareRecordingFlow(name, mode, delayMs);
                    return { ...result, recording: runtime().recording };
                }
                case 'recording.stop': {
                    const result = await deps.stopRecordingFlow({ autoCreate: true });
                    return { ...result, recording: runtime().recording };
                }
                case 'recording.status':
                    return { ok: true, ...runtime().recording };

                // ── 设置 ────────────────────────────────────
                case 'settings.get': {
                    try { await easykm.waitForReady(3000); } catch (_) { /* ignore */ }
                    return deps.getSettingsPayload();
                }
                case 'settings.set':
                    return await handleSettingsSet(payload);
                // ── 屏幕、像素、窗口 ──────────────────────────
                case 'pixel.get': {
                    const x = requireInteger(payload.x, 'X 坐标');
                    const y = requireInteger(payload.y, 'Y 坐标');
                    const raw = await easykm.getPixelColor(x, y);
                    if (raw && raw.ok === false) return fail(raw.error || '取色失败');
                    if (!raw || typeof raw.r !== 'number' || typeof raw.g !== 'number' || typeof raw.b !== 'number') {
                        return fail('取色结果格式异常');
                    }
                    return { ok: true, x, y, color: { r: raw.r, g: raw.g, b: raw.b, a: Number.isInteger(raw.a) ? raw.a : 255 } };
                }
                case 'cursor.get': {
                    const [x, y] = await Promise.all([
                        easykm.invokeNative('getmousex'),
                        easykm.invokeNative('getmousey'),
                    ]);
                    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return fail('读取鼠标位置失败');
                    return { ok: true, x: Number(x), y: Number(y) };
                }
                case 'screen.info':
                    return await deps.getScreenInfo();
                case 'windows.list': {
                    const raw = await easykm.invokeNative('listwindows');
                    if (raw && raw.ok === false) return fail(raw.error || '获取窗口列表失败');
                    return { ok: true, windows: Array.isArray(raw && raw.windows) ? raw.windows : [] };
                }
                case 'windows.info': {
                    const hwnd = requireInteger(payload.hwnd, '窗口句柄', { min: 1 });
                    const info = await deps.getWindowInfo(hwnd);
                    if (!info || info.ok === false) return fail((info && info.error) || '窗口不存在或已关闭');
                    const win = deps.windowPayload(info);
                    if (!win) return fail('窗口信息格式异常');
                    return { ok: true, window: win };
                }
                case 'windows.action': {
                    const hwnd = requireInteger(payload.hwnd, '窗口句柄', { min: 1 });
                    const action = requireString(payload.action, '窗口操作');
                    const extra = { hwnd };
                    if (action === 'move') {
                        extra.x = requireInteger(payload.x, 'X 坐标');
                        extra.y = requireInteger(payload.y, 'Y 坐标');
                    }
                    return await deps.windowAction(hwnd, action, extra);
                }
                case 'picker.open':
                    deps.showColorPickerWindow();
                    return { ok: true };

                // ── 日志与脚本弹窗 ────────────────────────────
                case 'logs.list': {
                    const after = payload.after === undefined ? 0 : requireInteger(payload.after, 'after', { min: 0 });
                    const result = logServer.listSince(after);
                    if (payload.limit !== undefined) {
                        const limit = requireInteger(payload.limit, 'limit', { min: 1 });
                        result.entries = result.entries.slice(-limit);
                    }
                    return { ok: true, ...result };
                }
                case 'dialog.list':
                    return { ok: true, dialogs: commandDialog.listPending() };
                case 'dialog.respond': {
                    const id = requireString(payload.id, '弹窗 ID');
                    const result = deps.respondDialog(id, payload.response && typeof payload.response === 'object' ? payload.response : {});
                    return result && result.ok ? { ok: true } : result || fail('弹窗响应失败');
                }
                default:
                    return fail(`未知控制操作：${op}`);
            }
        } catch (err) {
            return fail(err && err.message ? err.message : err);
        }
    }

    return handle;
}

module.exports = { createControlHandler };
