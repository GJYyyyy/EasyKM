// EasyKM 命令行入口（`EasyKM.exe <子命令>`）。
//
// 设计要点：
// - 统一入口是 EasyKM.exe（打包版为 app-<版本>\EasyKM.exe，经 Squirrel 安装后的
//   根目录 EasyKM.exe 也会转发到它）；不直接暴露 easymkm-native.exe 作为 CLI。
// - 大多数命令转发到正在运行的 GUI 实例的本机控制接口（127.0.0.1 + control.json 令牌）；
//   help/version/doctor/validate/schema 可离线执行。
// - 所有数据命令输出单个 JSON 文本到 stdout；退出码：0 成功，1 失败，2 应用未运行/控制接口不可用，3 用法错误。
// - 本文件不依赖 Electron（仅由 main.js 注入 ctx），便于用 Node 直接测试。

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { callControl, checkHealth, readRunningInfo } = require('./controlClient');
const {
    validateScript,
    unwrapScriptDocument,
    DEFAULT_SCHEMA,
    COMMAND_MAP,
} = require('./scriptValidate');

const BUILTIN_SCRIPT_KINDS = new Set(['spamMouseClick', 'spamKeyPress']);
const BOOLEAN_OPTIONS = new Set([
    'help', 'hidden', 'zip', 'json', 'yes', 'none', 'ok', 'cancel', 'force', 'all', 'stdin',
]);
const KNOWN_COMMANDS = new Set([
    'help', 'version', 'doctor', 'validate', 'schema',
    'app', 'script', 'record', 'settings', 'pixel', 'cursor', 'screen',
    'windows', 'picker', 'logs', 'dialog',
]);
const ALIASES = new Map([
    ['--help', 'help'], ['-h', 'help'],
    ['--version', 'version'],
    ['scripts', 'script'],
    ['recording', 'record'],
    ['setting', 'settings'],
    ['color', 'pixel'],
    ['window', 'windows'],
    ['log', 'logs'],
]);

function usageError(message) {
    const err = new Error(message);
    err.code = 'USAGE';
    return err;
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── CLI 参数分流 ────────────────────────────────────────
// 开发模式（electron <appPath> ...）与打包模式（EasyKM.exe ...）的 argv 形状不同：
// 开发模式第二个参数是应用路径，需要跳过；显式 `--cli` 可强制进入 CLI 模式。
function splitCli(argv, isPackaged) {
    const rest = Array.isArray(argv) ? argv.slice(1) : [];
    let index = 0;
    if (!isPackaged && rest[index] && !rest[index].startsWith('-')) index += 1;
    let tokens = rest.slice(index);
    let forced = false;
    if (tokens[0] === '--cli') {
        forced = true;
        tokens = tokens.slice(1);
    }
    return { forced, tokens };
}

function isCliInvocation(argv, options = {}) {
    const isPackaged = options.isPackaged === undefined
        ? !process.defaultApp
        : !!options.isPackaged;
    const { forced, tokens } = splitCli(argv, isPackaged);
    if (forced) return true;
    if (!tokens.length) return false;
    const head = tokens[0];
    if (!KNOWN_COMMANDS.has(head)) return false;
    // 仅当命令行确实由 EasyKM.exe（打包版）或 electron .（开发版）启动时才按 CLI 处理；
    // 直接运行其它脚本时由调用方显式传 options.isPackaged 控制。
    return true;
}

function defaultContext() {
    let version = process.env.EASYKM_CLI_VERSION || '';
    let appPath = process.cwd();
    let isPackaged = !process.defaultApp;
    let userDataDir = '';
    const execPath = process.execPath;
    try {
        // 在 Electron 主进程中 require('electron') 返回 API；普通 Node 中返回可执行文件路径字符串。
        const electron = require('electron');
        if (electron && typeof electron === 'object' && electron.app) {
            version = version || electron.app.getVersion();
            appPath = electron.app.getAppPath();
            isPackaged = electron.app.isPackaged;
            userDataDir = electron.app.getPath('userData');
        }
    } catch (_) { /* 非 Electron 环境 */ }
    if (!userDataDir) {
        const base = process.env.EASYKM_USER_DATA_DIR
            || path.join(process.env.APPDATA || process.env.HOME || process.cwd(), 'EasyKM');
        userDataDir = path.resolve(base);
    }
    if (!version) version = '0.0.0';
    return { version, appPath, isPackaged, userDataDir: path.resolve(userDataDir), execPath };
}

function extractGlobalOptions(tokens) {
    const rest = [];
    let userDataDir = null;
    let resultFile = null;
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        let match = /^--(?:user-data-dir|data-dir)=(.*)$/.exec(token);
        if (match) { userDataDir = match[1]; continue; }
        if (token === '--user-data-dir' || token === '--data-dir') {
            if (i + 1 >= tokens.length) throw usageError(`选项 ${token} 缺少值`);
            userDataDir = tokens[++i];
            continue;
        }
        match = /^--result-file=(.*)$/.exec(token);
        if (match) { resultFile = match[1]; continue; }
        if (token === '--result-file') {
            if (i + 1 >= tokens.length) throw usageError('选项 --result-file 缺少值');
            resultFile = tokens[++i];
            continue;
        }
        rest.push(token);
    }
    return { tokens: rest, userDataDir, resultFile };
}

function parseOptions(tokens, booleanNames = []) {
    const boolSet = new Set([...BOOLEAN_OPTIONS, ...booleanNames]);
    const positionals = [];
    const options = {};
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (token === '--') {
            positionals.push(...tokens.slice(i + 1));
            break;
        }
        if (token === '-h' || token === '--help') {
            options.help = true;
            continue;
        }
        if (token.startsWith('--')) {
            const eq = token.indexOf('=');
            if (eq > 0) {
                options[token.slice(2, eq)] = token.slice(eq + 1);
                continue;
            }
            const key = token.slice(2);
            if (boolSet.has(key)) {
                options[key] = true;
                continue;
            }
            if (i + 1 >= tokens.length) throw usageError(`选项 --${key} 缺少值`);
            options[key] = tokens[++i];
            continue;
        }
        positionals.push(token);
    }
    return { positionals, options };
}

function requirePositional(positionals, index, label) {
    const value = positionals[index];
    if (value === undefined || value === '') throw usageError(`缺少参数：${label}`);
    return String(value);
}

function parseIntStrict(value, label, { min = -Infinity, max = Infinity } = {}) {
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
        const range = Number.isFinite(min) && Number.isFinite(max)
            ? `${min} 到 ${max} 之间的整数`
            : Number.isFinite(min) ? `不小于 ${min} 的整数`
                : Number.isFinite(max) ? `不大于 ${max} 的整数` : '整数';
        throw usageError(`${label} 必须是${range}，收到：${String(value)}`);
    }
    return n;
}

function parseJsonOrString(text) {
    const raw = String(text);
    try { return JSON.parse(raw); } catch (_) { return raw; }
}

function readJsonSource(options, label = '内容') {
    const sources = ['file', 'data'].filter((key) => options[key] !== undefined).length
        + (options.stdin ? 1 : 0);
    if (sources === 0) return undefined;
    if (sources > 1) throw usageError(`--file、--data、--stdin 只能使用一个（${label}）`);
    let text;
    let from = '';
    if (options.file !== undefined) {
        from = path.resolve(String(options.file));
        try { text = fs.readFileSync(from, 'utf8'); }
        catch (err) { throw new Error(`读取文件失败：${from}（${err.message}）`); }
    } else if (options.stdin) {
        from = 'stdin';
        try { text = fs.readFileSync(0, 'utf8'); }
        catch (err) { throw new Error(`读取标准输入失败：${err.message}`); }
    } else {
        from = '--data';
        text = String(options.data);
    }
    try {
        return JSON.parse(String(text).replace(/^\uFEFF/, ''));
    } catch (err) {
        throw new Error(`${label}不是合法 JSON（来源 ${from}）：${err.message}`);
    }
}

// ── 控制接口调用辅助 ────────────────────────────────────
async function rpc(ctx, op, payload = {}, timeoutMs = 120000) {
    return await callControl({ userDataDir: ctx.userDataDir, op, payload, timeoutMs });
}

async function listScripts(ctx) {
    const res = await rpc(ctx, 'scripts.list', {});
    if (!res || res.ok === false) throw new Error((res && res.error) || '读取脚本列表失败');
    return Array.isArray(res.scripts) ? res.scripts : [];
}

async function resolveScriptId(ctx, ref) {
    const list = await listScripts(ctx);
    const byId = list.find((item) => item.id === ref);
    if (byId) return byId.id;
    const byName = list.filter((item) => item.name === ref);
    if (byName.length === 1) return byName[0].id;
    if (byName.length > 1) {
        throw new Error(`存在多个同名脚本「${ref}」，请改用脚本 ID：${byName.map((item) => item.id).join('、')}`);
    }
    throw new Error(`脚本不存在：${ref}`);
}

function validationFailure(result) {
    return {
        ok: false,
        code: 'VALIDATION',
        error: '脚本校验未通过',
        errors: result.errors || [],
        warnings: result.warnings || [],
        summary: result.summary || null,
    };
}

function normalizeScriptContent(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        throw new Error('脚本内容必须是 JSON 对象');
    }
    let script;
    if (doc.format !== undefined) {
        script = unwrapScriptDocument(doc).script;
    } else if (doc.script && typeof doc.script === 'object' && !Array.isArray(doc.script) && doc.commands === undefined) {
        script = doc.script;
    } else {
        script = doc;
    }
    if (!script || typeof script !== 'object' || Array.isArray(script)) {
        throw new Error('脚本内容缺少脚本对象');
    }
    return script;
}

// ── 离线命令 ────────────────────────────────────────────
function versionPayload(ctx) {
    return {
        ok: true,
        name: 'EasyKM',
        version: ctx.version,
        isPackaged: ctx.isPackaged,
        execPath: ctx.execPath,
        appPath: ctx.appPath,
        userDataDir: ctx.userDataDir,
    };
}

function cmdValidate(rest) {
    const { positionals, options } = parseOptions(rest);
    const file = positionals[0] || options.file;
    if (!file) throw usageError('缺少要校验的脚本文件路径');
    const filePath = path.resolve(String(file));
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
    } catch (err) {
        throw new Error(`读取脚本文件失败：${filePath}（${err.message}）`);
    }
    const result = validateScript(raw, { allowMissingId: true });
    return { ok: result.ok, file: filePath, ...result, error: result.ok ? undefined : '脚本校验未通过' };
}

function cmdSchema(rest) {
    const { positionals, options } = parseOptions(rest);
    const type = positionals[0] || options.type;
    if (type) {
        const def = COMMAND_MAP.get(String(type));
        if (!def) return { ok: false, code: 'NOT_FOUND', error: `未知命令类型：${type}` };
        return { ok: true, command: def };
    }
    const groups = (DEFAULT_SCHEMA.groups || []).map((group) => ({
        key: group.key,
        label: group.label,
        commands: (group.commands || []).map((command) => ({
            type: command.type,
            label: command.label,
            fields: (command.fields || []).map((field) => ({
                key: field.key,
                label: field.label,
                type: field.type,
                required: !!field.required,
                ...(field.min !== undefined ? { min: field.min } : {}),
                ...(field.max !== undefined ? { max: field.max } : {}),
                ...(field.precision !== undefined ? { precision: field.precision } : {}),
                ...(field.options ? { options: field.options } : {}),
                ...(field.visibleWhenAll ? { visibleWhenAll: field.visibleWhenAll } : {}),
            })),
        })),
    }));
    return {
        ok: true,
        format: DEFAULT_SCHEMA.format,
        commandCount: COMMAND_MAP.size,
        groups,
        defaults: DEFAULT_SCHEMA.defaults,
        branchTypes: DEFAULT_SCHEMA.branchTypes,
        mouseMoveTypes: DEFAULT_SCHEMA.mouseMoveTypes,
        pixelColorTypes: DEFAULT_SCHEMA.pixelColorTypes,
    };
}

async function cmdDoctor(ctx) {
    const checks = [];
    const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });
    add('cli', true, `EasyKM CLI ${ctx.version}`);
    add('platform', process.platform === 'win32', process.platform);
    let userDataExists = false;
    try { userDataExists = fs.existsSync(ctx.userDataDir); } catch (_) { userDataExists = false; }
    add('userDataDir', userDataExists, ctx.userDataDir);

    const info = readRunningInfo(ctx.userDataDir);
    const health = await checkHealth({ userDataDir: ctx.userDataDir, timeoutMs: 1500 });
    add(
        'appRunning',
        health.running,
        health.running
            ? `pid=${health.pid} port=${health.port} version=${health.version}`
            : (info ? '发现 control.json 但控制接口无响应（可能残留或正在退出）' : 'EasyKM 未运行，可执行 app start 启动')
    );
    let status = null;
    if (health.running) {
        try {
            status = await rpc(ctx, 'app.status', {}, 5000);
            add('controlRpc', !!status && status.ok !== false, status && status.ok !== false ? `version=${status.version}` : '控制接口返回失败');
            if (status && status.ok !== false && status.version && status.version !== ctx.version) {
                add('versionMatch', false, `CLI ${ctx.version} 与运行实例 ${status.version} 不一致`);
            }
        } catch (err) {
            add('controlRpc', false, err && err.message ? err.message : String(err));
        }
    }
    return {
        ok: checks.every((item) => item.ok || item.name === 'appRunning' || item.name === 'versionMatch'),
        ready: !!(health.running && status && status.ok !== false),
        running: !!health.running,
        cli: {
            version: ctx.version,
            isPackaged: ctx.isPackaged,
            execPath: ctx.execPath,
            userDataDir: ctx.userDataDir,
        },
        checks,
        status: status && status.ok !== false ? status : null,
        ...(health.running ? {} : { hint: '执行 EasyKM.exe app start 启动后台实例后再调用其它命令' }),
    };
}

// ── 应用命令 ────────────────────────────────────────────
async function spawnGui(ctx, { hidden = false } = {}) {
    let command = ctx.execPath;
    let args = [];
    if (ctx.isPackaged) {
        args = hidden ? ['--hidden'] : [];
    } else {
        command = ctx.execPath;
        args = [ctx.appPath, ...(hidden ? ['--hidden'] : [])];
    }
    const env = { ...process.env, EASYKM_USER_DATA_DIR: ctx.userDataDir };
    delete env.ELECTRON_RUN_AS_NODE;
    let child;
    try {
        child = spawn(command, args, {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
            env,
        });
    } catch (err) {
        throw new Error(`启动 EasyKM 失败：${err.message || err}`);
    }
    await new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve();
        }, 1500);
        child.once('spawn', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
        });
        child.once('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(new Error(`启动 EasyKM 失败：${err.message || err}`));
        });
    });
    child.unref();
    return { execPath: command, args, pid: child.pid || 0 };
}

async function waitForHealth(ctx, { up = true, timeoutMs = 5000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        const health = await checkHealth({ userDataDir: ctx.userDataDir, timeoutMs: 800 });
        last = health;
        if (up ? health.running : !health.running) return health;
        await delay(150);
    }
    return last || { running: false };
}

async function cmdApp(ctx, rest) {
    const sub = rest[0] && !rest[0].startsWith('-') ? rest[0] : 'status';
    const { positionals, options } = parseOptions(rest.slice(rest[0] && !rest[0].startsWith('-') ? 1 : 0), ['hidden']);
    if (options.help) return { __text: helpText() };

    if (sub === 'status') {
        const health = await checkHealth({ userDataDir: ctx.userDataDir, timeoutMs: 1500 });
        if (!health.running) {
            return { ok: true, running: false, version: ctx.version, userDataDir: ctx.userDataDir };
        }
        const status = await rpc(ctx, 'app.status', {});
        return { ...status, ok: status.ok !== false, running: true };
    }
    if (sub === 'start') {
        const waitMs = options.wait !== undefined ? parseIntStrict(options.wait, '--wait', { min: 500 }) : 20000;
        const health = await checkHealth({ userDataDir: ctx.userDataDir, timeoutMs: 1000 });
        if (health.running) {
            const status = await rpc(ctx, 'app.status', {});
            return { ok: true, running: true, alreadyRunning: true, status };
        }
        const launched = await spawnGui(ctx, { hidden: !!options.hidden });
        const deadline = Date.now() + waitMs;
        while (Date.now() < deadline) {
            await delay(200);
            const state = await checkHealth({ userDataDir: ctx.userDataDir, timeoutMs: 800 });
            if (state.running) {
                let status = null;
                try { status = await rpc(ctx, 'app.status', {}); } catch (_) { status = null; }
                return { ok: true, running: true, started: true, launched, status };
            }
        }
        return {
            ok: false,
            code: 'START_TIMEOUT',
            error: `等待 EasyKM 启动超时（${waitMs}ms）`,
            launched,
        };
    }
    if (sub === 'show') return await rpc(ctx, 'app.show', {});
    if (sub === 'hide') return await rpc(ctx, 'app.hide', {});
    if (sub === 'open-settings' || sub === 'settings-window') return await rpc(ctx, 'app.openSettings', {});
    if (sub === 'quit' || sub === 'stop') {
        const result = await rpc(ctx, 'app.quit', {}, 10000);
        if (!result || result.ok === false) return result || { ok: false, error: '退出请求失败' };
        const started = Date.now();
        const health = await waitForHealth(ctx, { up: false, timeoutMs: 6000 });
        return { ok: true, quitting: true, exited: !health.running, waitedMs: Date.now() - started };
    }
    if (sub === 'restart-admin') return await rpc(ctx, 'app.restartAdmin', {});
    throw usageError(`未知 app 子命令：${sub}`);
}

// ── 脚本命令 ────────────────────────────────────────────
async function cmdScript(ctx, rest) {
    const sub = rest[0];
    const args = rest.slice(1);
    if (!sub) throw usageError('缺少 script 子命令（list/get/selected/create/update/delete/select/configure/start/stop/export/import/validate/schema）');

    if (sub === 'list') {
        const { options } = parseOptions(args);
        if (options.help) return { __text: helpText() };
        return await rpc(ctx, 'scripts.list', {});
    }
    if (sub === 'get') {
        const { positionals } = parseOptions(args);
        const ref = requirePositional(positionals, 0, '脚本 ID 或名称');
        const id = await resolveScriptId(ctx, ref);
        const res = await rpc(ctx, 'scripts.get', { id });
        return res && res.script ? { ...res, id } : res;
    }
    if (sub === 'selected') {
        return await rpc(ctx, 'scripts.selected', {});
    }
    if (sub === 'select') {
        const { positionals, options } = parseOptions(args, ['none', 'builtin']);
        if (options.none || positionals[0] === 'none' || positionals[0] === '') {
            return await rpc(ctx, 'scripts.select', { kind: null });
        }
        if (options.builtin) {
            const kind = String(options.builtin);
            if (!BUILTIN_SCRIPT_KINDS.has(kind)) throw usageError(`未知内置脚本类型：${kind}`);
            return await rpc(ctx, 'scripts.select', { kind });
        }
        const ref = requirePositional(positionals, 0, '脚本 ID、名称或内置类型');
        if (BUILTIN_SCRIPT_KINDS.has(ref)) return await rpc(ctx, 'scripts.select', { kind: ref });
        const id = await resolveScriptId(ctx, ref);
        return await rpc(ctx, 'scripts.select', { kind: { type: 'custom', id } });
    }
    if (sub === 'create') {
        const { positionals, options } = parseOptions(args);
        const nameArg = positionals[0];
        const doc = readJsonSource(options, '脚本内容');
        if (doc === undefined) {
            const name = requirePositional(positionals, 0, '脚本名称');
            return await rpc(ctx, 'scripts.create', { name });
        }
        const script = normalizeScriptContent(doc);
        const name = nameArg || script.name;
        if (!name) throw usageError('缺少脚本名称（位置参数或文件内 script.name）');
        const raw = {
            name,
            settings: script.settings,
            commands: script.commands,
        };
        const check = validateScript(raw, { allowMissingId: true });
        if (!check.ok) return validationFailure(check);
        const res = await rpc(ctx, 'scripts.create', {
            name,
            settings: script.settings,
            commands: script.commands,
        });
        return { ...res, warnings: check.warnings, summary: check.summary };
    }
    if (sub === 'update') {
        const { positionals, options } = parseOptions(args);
        const ref = requirePositional(positionals, 0, '脚本 ID 或名称');
        const doc = readJsonSource(options, '脚本内容');
        if (doc === undefined && options.name === undefined) {
            throw usageError('需要 --file、--data、--stdin 或 --name 至少一项');
        }
        const id = await resolveScriptId(ctx, ref);
        const currentRes = await rpc(ctx, 'scripts.get', { id });
        if (!currentRes || currentRes.ok === false || !currentRes.script) {
            return currentRes || { ok: false, error: `脚本不存在：${id}` };
        }
        const current = currentRes.script;
        const patch = {};
        if (doc !== undefined) {
            const script = normalizeScriptContent(doc);
            patch.settings = script.settings === undefined ? current.settings : script.settings;
            patch.commands = script.commands === undefined ? current.commands : script.commands;
            patch.name = options.name !== undefined ? String(options.name) : (script.name || current.name);
        } else {
            patch.name = String(options.name);
        }
        const merged = { ...current, ...patch };
        const check = validateScript(merged, { allowMissingId: true });
        if (!check.ok) return validationFailure(check);
        const res = await rpc(ctx, 'scripts.update', { id, patch });
        return { ...res, warnings: check.warnings, summary: check.summary };
    }
    if (sub === 'delete' || sub === 'remove') {
        const { positionals } = parseOptions(args);
        const ref = requirePositional(positionals, 0, '脚本 ID 或名称');
        const id = await resolveScriptId(ctx, ref);
        return await rpc(ctx, 'scripts.delete', { id });
    }
    if (sub === 'configure') {
        const { positionals, options } = parseOptions(args);
        const kind = requirePositional(positionals, 0, '内置脚本类型（spamMouseClick / spamKeyPress）');
        if (!BUILTIN_SCRIPT_KINDS.has(kind)) throw usageError(`未知内置脚本类型：${kind}`);
        const params = readJsonSource(options, '内置脚本参数');
        if (!params || typeof params !== 'object' || Array.isArray(params)) {
            throw usageError('必须通过 --data 或 --file 提供 JSON 参数对象，例如 --data "{\\"intervalMs\\":500}"');
        }
        return await rpc(ctx, 'scripts.configure', { kind, params });
    }
    if (sub === 'start' || sub === 'run') {
        const { positionals, options } = parseOptions(args, ['builtin']);
        let ref = positionals[0];
        if (options.builtin) ref = String(options.builtin);
        if (ref === undefined) {
            return await rpc(ctx, 'scripts.start', {});
        }
        let kind;
        if (BUILTIN_SCRIPT_KINDS.has(ref)) {
            kind = ref;
        } else {
            const id = await resolveScriptId(ctx, ref);
            kind = { type: 'custom', id };
        }
        return await rpc(ctx, 'scripts.run', { kind });
    }
    if (sub === 'stop') {
        return await rpc(ctx, 'scripts.stop', {});
    }
    if (sub === 'export') {
        const { positionals, options } = parseOptions(args, ['zip']);
        if (!positionals.length) throw usageError('缺少要导出的脚本（ID 或名称）');
        const outRaw = options.out;
        if (!outRaw) throw usageError('缺少 --out <导出文件绝对路径>');
        const outPath = String(outRaw);
        if (!path.isAbsolute(outPath)) throw usageError('--out 必须是绝对路径');
        const ids = [];
        for (const ref of positionals) {
            ids.push(await resolveScriptId(ctx, ref));
        }
        return await rpc(ctx, 'scripts.export', { ids, outPath, zip: !!options.zip });
    }
    if (sub === 'import') {
        const { positionals, options } = parseOptions(args, ['zip']);
        if (!positionals.length) throw usageError('缺少要导入的文件路径（.json 或 .zip）');
        const paths = positionals.map((item) => {
            const resolved = path.resolve(String(item));
            if (!fs.existsSync(resolved)) throw new Error(`导入文件不存在：${resolved}`);
            return resolved;
        });
        const decision = options.decision !== undefined ? String(options.decision) : undefined;
        if (decision !== undefined && !['overwrite', 'keep-both', 'skip'].includes(decision)) {
            throw usageError('--decision 只能是 overwrite、keep-both 或 skip');
        }
        const res = await rpc(ctx, 'scripts.import', { paths, decision });
        if (res && res.needsDecision && !decision) {
            return {
                ...res,
                ok: false,
                code: 'NEEDS_DECISION',
                error: '导入存在同名脚本冲突，请选择 --decision overwrite / keep-both / skip 后重新执行，或使用 script import-commit <importId> --decision <decision>',
            };
        }
        return res;
    }
    if (sub === 'import-commit') {
        const { positionals, options } = parseOptions(args);
        const importId = requirePositional(positionals, 0, 'importId');
        const decision = options.decision !== undefined ? String(options.decision) : '';
        if (!['overwrite', 'keep-both', 'skip'].includes(decision)) {
            throw usageError('--decision 只能是 overwrite、keep-both 或 skip');
        }
        return await rpc(ctx, 'scripts.importCommit', { importId, decision });
    }
    if (sub === 'validate') {
        return cmdValidate(args);
    }
    if (sub === 'schema') {
        return cmdSchema(args);
    }
    throw usageError(`未知 script 子命令：${sub}`);
}

// ── 录制命令 ────────────────────────────────────────────
async function cmdRecord(ctx, rest) {
    const sub = rest[0] || 'status';
    const { positionals, options } = parseOptions(rest.slice(rest[0] ? 1 : 0), ['now']);
    if (sub === 'status') return await rpc(ctx, 'recording.status', {});
    if (sub === 'start') {
        const name = requirePositional(positionals, 0, '录制脚本名称');
        const mode = options.mode !== undefined ? String(options.mode) : 'all';
        let delayMs = options.delay !== undefined ? parseIntStrict(options.delay, '--delay', { min: 0 }) : (options.now ? 0 : 3000);
        return await rpc(ctx, 'recording.start', { name, mode, delayMs });
    }
    if (sub === 'stop') return await rpc(ctx, 'recording.stop', {});
    throw usageError(`未知 record 子命令：${sub}`);
}

// ── 设置命令 ────────────────────────────────────────────
async function cmdSettings(ctx, rest) {
    const sub = rest[0] || 'get';
    const args = rest.slice(rest[0] ? 1 : 0);
    if (sub === 'get') return await rpc(ctx, 'settings.get', {});
    if (sub === 'set') {
        const { positionals, options } = parseOptions(args);
        const key = requirePositional(positionals, 0, '设置键名');
        let raw;
        if (positionals.length > 1) raw = positionals[1];
        else if (options.value !== undefined) raw = options.value;
        else if (options.data !== undefined) raw = options.data;
        else throw usageError(`缺少设置值：settings set ${key} <value>`);
        return await rpc(ctx, 'settings.set', { key, value: parseJsonOrString(raw) });
    }
    throw usageError(`未知 settings 子命令：${sub}`);
}

// ── 屏幕 / 像素 / 窗口 / 取色 / 日志 / 弹窗 ─────────────
async function cmdPixel(ctx, rest) {
    const { positionals, options } = parseOptions(rest);
    const args = positionals[0] === 'get' ? positionals.slice(1) : positionals;
    const xRaw = args[0] !== undefined ? args[0] : options.x;
    const yRaw = args[1] !== undefined ? args[1] : options.y;
    if (xRaw === undefined || yRaw === undefined) throw usageError('用法：pixel <x> <y>');
    const x = parseIntStrict(xRaw, 'x');
    const y = parseIntStrict(yRaw, 'y');
    return await rpc(ctx, 'pixel.get', { x, y });
}

async function cmdCursor(ctx) {
    return await rpc(ctx, 'cursor.get', {});
}

async function cmdScreen(ctx) {
    return await rpc(ctx, 'screen.info', {});
}

async function cmdWindows(ctx, rest) {
    const sub = rest[0] || 'list';
    const { positionals, options } = parseOptions(rest.slice(rest[0] ? 1 : 0));
    if (sub === 'list') return await rpc(ctx, 'windows.list', {});
    if (sub === 'info') {
        const hwnd = parseIntStrict(requirePositional(positionals, 0, '窗口句柄 hwnd'), 'hwnd', { min: 1 });
        return await rpc(ctx, 'windows.info', { hwnd });
    }
    if (sub === 'action') {
        const hwnd = parseIntStrict(requirePositional(positionals, 0, '窗口句柄 hwnd'), 'hwnd', { min: 1 });
        const action = requirePositional(positionals, 1, '窗口操作（activate/move/minimize/maximize/restore/close）');
        const payload = { hwnd, action };
        if (action === 'move') {
            const xRaw = positionals[2] !== undefined ? positionals[2] : options.x;
            const yRaw = positionals[3] !== undefined ? positionals[3] : options.y;
            if (xRaw === undefined || yRaw === undefined) throw usageError('window action move 需要 x y 坐标');
            payload.x = parseIntStrict(xRaw, 'x');
            payload.y = parseIntStrict(yRaw, 'y');
        }
        return await rpc(ctx, 'windows.action', payload);
    }
    throw usageError(`未知 windows 子命令：${sub}`);
}

async function cmdPicker(ctx, rest) {
    const sub = rest[0] || 'open';
    if (sub === 'open' || sub === 'show') return await rpc(ctx, 'picker.open', {});
    throw usageError(`未知 picker 子命令：${sub}`);
}

async function cmdLogs(ctx, rest) {
    const { positionals, options } = parseOptions(rest[0] === 'list' ? rest.slice(1) : rest);
    const payload = {};
    if (options.after !== undefined) payload.after = parseIntStrict(options.after, '--after', { min: 0 });
    if (options.limit !== undefined) payload.limit = parseIntStrict(options.limit, '--limit', { min: 1 });
    if (positionals.length) throw usageError(`logs 不接受位置参数：${positionals[0]}`);
    return await rpc(ctx, 'logs.list', payload);
}

async function cmdDialog(ctx, rest) {
    const sub = rest[0] || 'list';
    const { positionals, options } = parseOptions(rest.slice(rest[0] ? 1 : 0), ['ok', 'cancel']);
    if (sub === 'list') return await rpc(ctx, 'dialog.list', {});
    if (sub === 'respond') {
        const id = requirePositional(positionals, 0, '弹窗 ID');
        let response;
        if (options.response !== undefined) {
            try { response = JSON.parse(String(options.response)); }
            catch (err) { throw usageError(`--response 不是合法 JSON：${err.message}`); }
        } else {
            const cancel = !!options.cancel;
            const accepted = !cancel;
            response = {
                ok: accepted,
                cancelled: cancel,
                value: options.value !== undefined ? options.value : null,
            };
        }
        return await rpc(ctx, 'dialog.respond', { id, response });
    }
    throw usageError(`未知 dialog 子命令：${sub}`);
}

// ── 帮助文本 ────────────────────────────────────────────
function helpText() {
    return [
        'EasyKM 命令行（本机控制接口 CLI）',
        '',
        '用法：',
        '  EasyKM.exe <命令> [子命令] [参数] [选项]',
        '  开发模式：electron . <命令> [子命令] ...（或 electron . --cli ...）',
        '',
        '通用全局选项（可放在命令前或后）：',
        '  --user-data-dir <目录>   指定 EasyKM userData 目录（默认当前用户 %APPDATA%\\EasyKM）',
        '  --result-file <文件>     额外把本次 JSON 结果写入指定文件',
        '  --help                  显示本帮助（或 help）',
        '',
        '所有数据命令向 stdout 输出单个 JSON 对象；退出码 0 成功、1 失败、2 应用未运行、3 用法错误。',
        '',
        '离线命令（无需 EasyKM 在运行）：',
        '  help [命令]                            显示帮助',
        '  version                                显示 CLI / 应用版本与环境',
        '  doctor                                 检查运行环境与运行中实例的连接状态',
        '  validate <文件>                        离线校验脚本 JSON（导出文件或原始记录）',
        '  schema [命令类型]                      输出命令目录 schema（字段、默认值、范围）',
        '  script validate <文件>                 同 validate',
        '  script schema [命令类型]               同 schema',
        '',
        '应用控制（需要 EasyKM 已运行；app start 会自动启动）：',
        '  app status                             查看运行中实例状态（未运行返回 running:false）',
        '  app start [--hidden] [--wait 毫秒]     启动 EasyKM 并等待控制接口就绪',
        '  app show | hide                        显示 / 隐藏主窗口',
        '  app open-settings                      打开设置窗口',
        '  app quit                               退出 EasyKM',
        '  app restart-admin                      以管理员身份重启（触发 UAC）',
        '',
        '脚本管理（脚本用 ID 或精确名称引用）：',
        '  script list',
        '  script get <ID|名称>',
        '  script selected',
        '  script select <ID|名称|内置类型|none> [--builtin <类型>]',
        '  script create [名称] [--file 文件 | --data JSON | --stdin]',
        '  script update <ID|名称> [--name 新名称] [--file 文件 | --data JSON | --stdin]',
        '  script delete <ID|名称>',
        '  script configure <spamMouseClick|spamKeyPress> --data JSON',
        '  script start [ID|名称|内置类型]       不传参数时启动当前选中脚本',
        '  script stop',
        '  script export <ID|名称...> --out <绝对路径.zip>   统一导出为 zip（含脚本 JSON 与图片）',
        '  script import <文件...> [--decision overwrite|keep-both|skip]',
        '  script import-commit <importId> --decision overwrite|keep-both|skip',
        '  内置脚本类型：spamMouseClick（鼠标连点）、spamKeyPress（键盘连点）',
        '',
        '录制：',
        '  record start <名称> [--mode all|keyboard|mouse|mouseNoMove] [--delay 毫秒|--now]',
        '  record stop',
        '  record status',
        '',
        '设置：',
        '  settings get',
        '  settings set <键名> <值>               值按 JSON 解析，解析失败按字符串',
        '  可用键名：recordStartHotkey、recordStopHotkey、startHotkey、stopHotkey、pickerToggleHotkey、',
        '            hotkeys（对象）、hideWindowOnRun、maxRuntimeHours、logEnabled、logPort、commandViewMode、',
        '            autoStart、backend、ocrEngine（windows|tesseract）、imageMatchEngine（opencv|native）、',
        '            scriptsDir（绝对路径，空串恢复默认）',
        '',
        '屏幕 / 像素 / 窗口：',
        '  pixel <x> <y>                          读取屏幕像素 RGBA 颜色',
        '  cursor                                 读取当前鼠标坐标',
        '  screen                                 虚拟桌面尺寸与原点',
        '  windows list                           列出顶层窗口（含 hwnd / 标题 / 进程 / 矩形）',
        '  windows info <hwnd>',
        '  windows action <hwnd> activate|move|minimize|maximize|restore|close [x y]',
        '  picker open                            打开「取点取色」窗口',
        '',
        '日志与脚本弹窗：',
        '  logs [--after 序号] [--limit 条数]     读取运行日志（内存环形日志）',
        '  dialog list                            列出等待响应的脚本弹窗',
        '  dialog respond <id> [--ok|--cancel] [--value 文本] [--response JSON]',
        '',
        '示例：',
        '  EasyKM.exe app start --hidden',
        '  EasyKM.exe script list',
        '  EasyKM.exe script get <id> > script.json',
        '  EasyKM.exe script validate script.json',
        '  EasyKM.exe script update <id> --file script.json',
        '  EasyKM.exe script select <id>',
        '  EasyKM.exe script start',
        '  EasyKM.exe pixel 960 540',
    ].join('\n');
}

// ── 主分发 ──────────────────────────────────────────────
async function dispatch(ctx, tokens) {
    if (!tokens.length) return { __text: helpText() };
    let head = tokens[0];
    if (ALIASES.has(head)) head = ALIASES.get(head);
    if (head === 'help' || head === '-h') return { __text: helpText() };
    if (head === 'version') return versionPayload(ctx);

    const rest = tokens.slice(1);
    switch (head) {
        case 'doctor': return await cmdDoctor(ctx);
        case 'validate': return cmdValidate(rest);
        case 'schema': return cmdSchema(rest);
        case 'app': return await cmdApp(ctx, rest);
        case 'script': return await cmdScript(ctx, rest);
        case 'record': return await cmdRecord(ctx, rest);
        case 'settings': return await cmdSettings(ctx, rest);
        case 'pixel': return await cmdPixel(ctx, rest);
        case 'cursor': return await cmdCursor(ctx, rest);
        case 'screen': return await cmdScreen(ctx, rest);
        case 'windows': return await cmdWindows(ctx, rest);
        case 'picker': return await cmdPicker(ctx, rest);
        case 'logs': return await cmdLogs(ctx, rest);
        case 'dialog': return await cmdDialog(ctx, rest);
        default:
            // 子命令内部使用 --help 时由各命令返回完整帮助文本
            throw usageError(`未知命令：${tokens[0]}`);
    }
}

function writeStdout(text) {
    const data = text.endsWith('\n') ? text : `${text}\n`;
    // 用同步写 fd 1：CLI 结束后主进程立即 app.exit，异步 stdout 管道可能尚未刷出就被截断。
    try {
        fs.writeSync(1, Buffer.from(data, 'utf8'));
        return;
    } catch (_) { /* fd 1 不可写（无控制台/无重定向）时回退到 process.stdout */ }
    try {
        process.stdout.write(data);
    } catch (_) { /* 忽略 */ }
}

async function runCliMain(argv, ctx = {}) {
    const base = { ...defaultContext(), ...(ctx || {}) };
    base.userDataDir = path.resolve(String(base.userDataDir));
    const { tokens, forced } = splitCli(argv, base.isPackaged);
    void forced;

    let globals;
    try {
        globals = extractGlobalOptions(tokens);
    } catch (err) {
        const failed = { ok: false, code: err.code || 'ERROR', error: err.message || String(err) };
        writeStdout(JSON.stringify(failed, null, 2));
        return err.code === 'USAGE' ? 3 : 1;
    }
    if (globals.userDataDir) base.userDataDir = path.resolve(String(globals.userDataDir));
    if (base.userDataDir) base.userDataDir = path.resolve(String(base.userDataDir));

    let output;
    let exitCode = 0;
    try {
        const result = await dispatch(base, globals.tokens);
        if (result && typeof result.__text === 'string') {
            output = result.__text;
            exitCode = 0;
        } else {
            const ok = !!(result && result.ok === true);
            output = JSON.stringify(result, null, 2);
            exitCode = ok ? 0 : (result && result.code === 'NOT_RUNNING' ? 2 : result && result.code === 'USAGE' ? 3 : 1);
        }
    } catch (err) {
        const code = err && err.code ? err.code : 'ERROR';
        output = JSON.stringify({ ok: false, code, error: (err && err.message) || String(err) }, null, 2);
        exitCode = code === 'NOT_RUNNING' ? 2 : code === 'USAGE' ? 3 : 1;
    }
    if (globals.resultFile) {
        try {
            const outPath = path.resolve(String(globals.resultFile));
            fs.writeFileSync(outPath, `${output}\n`, 'utf8');
        } catch (_) { /* 写结果文件失败不影响 stdout 输出 */ }
    }
    writeStdout(output);
    return exitCode;
}

module.exports = {
    isCliInvocation,
    runCliMain,
    splitCli,
    helpText,
    parseOptions,
    KNOWN_COMMANDS,
    BUILTIN_SCRIPT_KINDS,
};
