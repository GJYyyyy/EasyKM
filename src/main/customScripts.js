// 自定义脚本持久化层。
//
// 存储规则：所有运行形态（安装版、zip 版、开发模式）统一使用
// Electron userData 下的 scripts 目录（打包后为 %APPDATA%\EasyKM\scripts）。
// 这样升级、换用 zip 版或开发调试时看到的是同一份脚本，不再区分来源。
// 首次启动会自动把旧版遗留目录迁移过来：
// - 旧安装版：%LOCALAPPDATA%\EasyKM\scripts
// - 旧免安装版：打包后 exe 同级 scripts

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const fflate = require('fflate');
const { app } = require('electron/main');

const DEFAULT_SETTINGS = {
    scriptType: 'normal',
    loopCount: 1,
    delayMs: 3000,
    intervalMs: 3000,
};

const EXPORT_FORMAT = 'easykm-script';
const EXPORT_VERSION = 1;
const IMPORT_LIMITS = {
    jsonFileBytes: 5 * 1024 * 1024,
    zipFileBytes: 50 * 1024 * 1024,
    scriptBytes: 5 * 1024 * 1024,
    totalScriptBytes: 50 * 1024 * 1024,
    maxScripts: 500,
    maxZipEntries: 1000,
};
const SCRIPT_ID_RE = /^[A-Za-z0-9_-]+$/;
// 变量名与参数名：首字符为英文字母、中文或下划线，后续可接英文字母、ASCII 数字、中文与下划线。
const VARIABLE_NAME_RE = /^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$/;
const PENDING_IMPORT_TTL_MS = 10 * 60 * 1000;

const VALID_COMMAND_TYPES = new Set([
    // 键盘：主动按键输入
    'keyPress', 'keyDown', 'keyUp', 'releaseAllKeys', 'inputString',
    // 鼠标：主动操作鼠标
    'mouseClick', 'mouseDown', 'mouseUp', 'releaseAllMouseButtons',
    'moveMouseTo', 'moveMouseRelative', 'moveMouseRelativeToBase', 'mouseWheel',
    // 其它 / 脚本级：查询、配置与流程控制
    'wait', 'isKeyPressed', 'isMouseButtonPressed', 'getMouseX', 'getMouseY',
    'getCapsLock', 'getNumLock', 'getWindowBase', 'getPixelColor', 'getRelativePixelColor', 'isScriptExists',
    'launchProgram', 'isProgramRunning', 'setCaseSensitive', 'setKeyDelay',
    'setInputStringInterval', 'setMouseButtonDelay', 'setMouseMovementDelay', 'setMouseMovementSpeed', 'setMouseMovementMode', 'setMouseOvershoot',
    'setBaseCoord', 'setMouseJitter', 'setRandomLongRest',
    // 编程命令：变量、参数、函数调用、返回、注释、判断、循环、分支与输出弹窗
    'if', 'ifElse', 'switch', 'while', 'for', 'break', 'continue', 'return', 'comment',
    'setVariable', 'setParam', 'callScript', 'showInfo', 'showConfirm', 'showInput',
]);

// 判断/循环/分支命令会带嵌套命令块；保存时递归校验白名单，避免非法类型进入脚本文件。
const NESTED_COMMAND_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands'];

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function normalizeScriptName(name) {
    if (typeof name !== 'string') throw new Error('脚本名必须是字符串');
    const trimmed = name.trim();
    if (!trimmed) throw new Error('脚本名不能为空');
    if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符');
    if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
        throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线');
    }
    if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称');
    return trimmed;
}

function createCustomScripts(options = {}) {
    const getConfiguredDir = typeof options.getConfiguredDir === 'function' ? options.getConfiguredDir : () => '';
    const defaultDir = path.join(app.getPath('userData'), 'scripts');
    const samePath = (a, b) => {
        const ra = path.resolve(a);
        const rb = path.resolve(b);
        return process.platform === 'win32'
            ? ra.toLowerCase() === rb.toLowerCase()
            : ra === rb;
    };
    let scriptsDir = defaultDir;
    {
        const configured = getConfiguredDir();
        if (typeof configured === 'string' && configured.trim() && path.isAbsolute(configured)) {
            scriptsDir = path.resolve(configured);
        }
    }
    // 等待用户决定冲突处理方式的导入会话（仅保存在内存中，过期自动清理）。
    const pendingImports = new Map();

    function getDirInfo() {
        return {
            currentDir: scriptsDir,
            defaultDir,
            isCustom: !samePath(scriptsDir, defaultDir),
        };
    }

    // 切换脚本存放目录：把当前目录的脚本文件移动到新目录。
    // 目标目录已有脚本时合并：同 ID 保留 updatedAt 较新的一份。
    // 任一复制失败都会回滚新目录中已写入的文件，并保持当前目录不变。
    function migrateToDir(targetDir) {
        if (typeof targetDir !== 'string' || !targetDir.trim()) {
            return { ok: false, error: '目录路径无效' };
        }
        const target = path.resolve(targetDir);
        const source = path.resolve(scriptsDir);
        if (samePath(target, source)) {
            return { ok: true, changed: false, dir: scriptsDir, migrated: 0, kept: 0 };
        }
        try {
            ensureDir(target);
        } catch (err) {
            return { ok: false, error: `无法创建或访问目标目录：${err.message}` };
        }
        let files = [];
        if (fs.existsSync(source)) {
            try {
                files = fs.readdirSync(source).filter((name) => name.endsWith('.json'));
            } catch (err) {
                return { ok: false, error: `无法读取当前脚本目录：${err.message}` };
            }
        }
        const plan = [];
        for (const file of files) {
            const srcPath = path.join(source, file);
            const dstPath = path.join(target, file);
            const incoming = readRawJson(srcPath);
            if (!incoming) continue; // 非脚本或非法文件留在原目录，不迁移
            let action = 'create';
            let backup = null;
            if (fs.existsSync(dstPath)) {
                const existing = readRawJson(dstPath);
                const incomingTime = Number.isFinite(incoming.updatedAt) ? incoming.updatedAt : 0;
                const existingTime = existing && Number.isFinite(existing.updatedAt) ? existing.updatedAt : 0;
                if (existing && existingTime >= incomingTime) {
                    action = 'keep';
                } else {
                    action = 'overwrite';
                    try {
                        backup = fs.readFileSync(dstPath);
                    } catch (err) {
                        return { ok: false, error: `无法读取目标文件 ${file}：${err.message}` };
                    }
                }
            }
            plan.push({ file, srcPath, dstPath, action, backup });
        }
        const applied = [];
        try {
            for (const item of plan) {
                if (item.action === 'keep') continue;
                fs.copyFileSync(item.srcPath, item.dstPath);
                applied.push(item);
            }
        } catch (err) {
            for (const item of applied.reverse()) {
                try {
                    if (item.action === 'create') {
                        fs.unlinkSync(item.dstPath);
                    } else if (item.backup) {
                        fs.writeFileSync(item.dstPath, item.backup);
                    }
                } catch (rollbackErr) {
                    console.error(`[custom-scripts] rollback failed ${item.dstPath}:`, rollbackErr);
                }
            }
            return { ok: false, error: `迁移脚本失败：${err.message}` };
        }
        // 新目录内容全部写入成功后再清理原目录中的已迁移脚本。
        let cleanupFailed = 0;
        for (const item of plan) {
            try {
                fs.unlinkSync(item.srcPath);
            } catch (err) {
                cleanupFailed += 1;
                console.error(`[custom-scripts] remove migrated source failed ${item.srcPath}:`, err);
            }
        }
        scriptsDir = target;
        return {
            ok: true,
            changed: true,
            dir: scriptsDir,
            migrated: applied.length,
            kept: plan.filter((item) => item.action === 'keep').length,
            cleanupFailed,
        };
    }

    function legacyScriptsDirs() {
        const dirs = [];
        const localAppData = process.env.LOCALAPPDATA || app.getPath('localAppData');
        // 旧版安装版目录（Squirrel 更新只清理 app-* 版本目录，不会删 root 下的 scripts）。
        dirs.push(path.join(localAppData, app.getName(), 'scripts'));
        // 旧版 zip 版目录（exe 同级 scripts）。
        if (app.isPackaged) dirs.push(path.join(path.dirname(process.execPath), 'scripts'));
        const canonical = path.resolve(scriptsDir).toLowerCase();
        const seen = new Set();
        return dirs
            .map((dir) => path.resolve(dir))
            .filter((dir) => {
                const key = dir.toLowerCase();
                if (key === canonical || seen.has(key)) return false;
                seen.add(key);
                return true;
            });
    }

    function readRawJson(filePath) {
        try {
            const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (!raw || typeof raw !== 'object') return null;
            if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(raw.id)) return null;
            if (typeof raw.name !== 'string') return null;
            if (raw.id !== path.basename(filePath, '.json')) return null;
            return raw;
        } catch {
            return null;
        }
    }

    function migrateLegacyScripts() {
        for (const dir of legacyScriptsDirs()) {
            if (!fs.existsSync(dir)) continue;
            let files = [];
            try {
                files = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
            } catch (err) {
                console.error(`[custom-scripts] cannot read legacy dir ${dir}:`, err);
                continue;
            }
            for (const file of files) {
                const src = path.join(dir, file);
                const dst = path.join(scriptsDir, file);
                try {
                    const incoming = readRawJson(src);
                    if (!incoming) continue;
                    const existing = fs.existsSync(dst) ? readRawJson(dst) : null;
                    // 统一目录已有同 ID 脚本时，保留更新时间较新的那一份。
                    const incomingTime = Number.isFinite(incoming.updatedAt) ? incoming.updatedAt : 0;
                    const existingTime = existing && Number.isFinite(existing.updatedAt) ? existing.updatedAt : 0;
                    if (!existing || incomingTime > existingTime) {
                        ensureDir(scriptsDir);
                        fs.copyFileSync(src, dst);
                    }
                    // 副本已落在统一目录后移除旧文件，避免下次重复迁移。
                    fs.unlinkSync(src);
                } catch (err) {
                    console.error(`[custom-scripts] migrate failed ${src} -> ${dst}:`, err);
                }
            }
        }
    }

    function ensureDir(dir) {
        fs.mkdirSync(dir, { recursive: true });
    }

    function readScriptFile(filePath) {
        try {
            const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (!raw || typeof raw !== 'object') return null;
            if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(raw.id)) return null;
            if (typeof raw.name !== 'string') return null;
            const now = Date.now();
            const settings = normalizeSettings(raw.settings);
            const commands = Array.isArray(raw.commands) ? raw.commands : [];
            return {
                id: raw.id,
                name: raw.name,
                createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
                updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
                settings,
                commands,
                filePath,
            };
        } catch (err) {
            console.error(`[custom-scripts] skip invalid file ${filePath}:`, err);
            return null;
        }
    }

    function list() {
        const records = [];
        if (!fs.existsSync(scriptsDir)) return records;
        let files = [];
        try {
            files = fs.readdirSync(scriptsDir).filter((name) => name.endsWith('.json'));
        } catch (err) {
            console.error(`[custom-scripts] cannot read ${scriptsDir}:`, err);
            return records;
        }
        for (const file of files) {
            const record = readScriptFile(path.join(scriptsDir, file));
            if (record) records.push(record);
        }

        records.sort((a, b) => {
            if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
            return b.createdAt - a.createdAt;
        });
        return records;
    }

    function find(id) {
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
        const filePath = path.join(scriptsDir, `${id}.json`);
        if (!fs.existsSync(filePath)) return null;
        return readScriptFile(filePath);
    }

    function validateName(name, excludeId = null) {
        const trimmed = normalizeScriptName(name);
        const duplicate = list().some((record) =>
            record.id !== excludeId &&
            record.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (duplicate) throw new Error('已存在同名脚本');
        return trimmed;
    }

    function normalizeSettings(input) {
        const s = input && typeof input === 'object' ? input : {};
        const scriptType = s.scriptType === 'function' ? 'function' : 'normal';
        // 函数脚本由「调用其它脚本」在运行期调用（也可直接启动测试），循环/启动延迟/循环间隔固定为 1/0/0。
        if (scriptType === 'function') {
            return { scriptType, loopCount: 1, delayMs: 0, intervalMs: 0 };
        }
        return {
            scriptType,
            loopCount: Number.isInteger(s.loopCount) && s.loopCount >= 0 ? s.loopCount : DEFAULT_SETTINGS.loopCount,
            delayMs: Number.isFinite(s.delayMs) && s.delayMs >= 0 ? s.delayMs : DEFAULT_SETTINGS.delayMs,
            intervalMs: Number.isFinite(s.intervalMs) && s.intervalMs >= 0 ? s.intervalMs : DEFAULT_SETTINGS.intervalMs,
        };
    }

    function normalizeCommands(commands) {
        if (!Array.isArray(commands)) throw new Error('commands 必须是数组');
        return commands.map((command) => {
            if (!command || typeof command !== 'object') throw new Error('无效命令');
            if (!VALID_COMMAND_TYPES.has(command.type)) throw new Error(`未知命令类型: ${command.type}`);
            const id = typeof command.id === 'string' && /^[A-Za-z0-9_-]+$/.test(command.id)
                ? command.id
                : crypto.randomUUID();
            let params = command.params && typeof command.params === 'object' ? command.params : {};
            // 兼容旧脚本：等待命令旧的固定 durationMs 迁移为 minMs = maxMs = durationMs。
            if (command.type === 'wait' && params.durationMs !== undefined
                && params.minMs === undefined && params.maxMs === undefined) {
                params = { ...params, minMs: params.durationMs, maxMs: params.durationMs };
                delete params.durationMs;
            }
            // 兼容旧循环脚本：缺少「每次循环等待时间」时显式写入 0（不等待），保持升级前行为。
            if ((command.type === 'while' || command.type === 'for')
                && params.loopWaitMinMs === undefined && params.loopWaitMaxMs === undefined) {
                params = { ...params, loopWaitMinMs: 0, loopWaitMaxMs: 0 };
            }
            // 调用其它脚本的参数列表只保留结构合法的条目，避免导入/手改文件带入脏数据。
            if (command.type === 'callScript') {
                const rawArgs = Array.isArray(params.args) ? params.args : [];
                const args = [];
                for (const item of rawArgs) {
                    if (!item || typeof item !== 'object') continue;
                    const name = typeof item.name === 'string' ? item.name.trim() : '';
                    if (!VARIABLE_NAME_RE.test(name) || name === 'lastResult') continue;
                    const source = item.source === 'literal' || item.source === 'variable' || item.source === 'lastResult'
                        ? item.source
                        : 'unset';
                    if (source === 'unset') continue;
                    const entry = { name, source };
                    if (source === 'literal') entry.literal = item.literal === undefined || item.literal === null ? '' : String(item.literal);
                    if (source === 'variable') {
                        entry.variable = typeof item.variable === 'string' ? item.variable.trim() : '';
                        if (!VARIABLE_NAME_RE.test(entry.variable)) continue;
                    }
                    args.push(entry);
                }
                params = { ...params, args };
            }
            const normalized = { id, type: command.type, params };
            // 命令禁用标记：与注释类似，运行时跳过该命令（分支命令含其子命令块）。
            if (command.disabled === true) normalized.disabled = true;
            for (const field of NESTED_COMMAND_FIELDS) {
                if (command[field] !== undefined) normalized[field] = normalizeCommands(command[field]);
            }
            // switch 的匹配表达式字段与其它命令一样放在 params 里，无需额外处理。
            // cases 是 [{ value, commands }]：校验每个分支的值与嵌套命令块。
            if (command.type === 'switch') {
                if (Array.isArray(command.cases)) {
                    normalized.cases = command.cases.map((item) => {
                        const entry = item && typeof item === 'object' ? item : {};
                        return {
                            value: entry.value === undefined || entry.value === null ? '' : String(entry.value),
                            commands: normalizeCommands(entry.commands),
                        };
                    });
                } else {
                    normalized.cases = [];
                }
            }
            return normalized;
        });
    }

    function writeAtomic(filePath, data) {
        ensureDir(path.dirname(filePath));
        const tmp = `${filePath}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
        try {
            fs.renameSync(tmp, filePath);
        } catch (err) {
            // Windows 下极少数文件锁场景 rename 失败，退化为直接写入。
            try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
            fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
        }
    }

    function validateNewName(name) {
        return validateName(name);
    }

    function create(name) {
        const safeName = validateName(name);
        const id = crypto.randomUUID();
        const now = Date.now();
        const record = {
            id,
            name: safeName,
            createdAt: now,
            updatedAt: now,
            settings: { ...DEFAULT_SETTINGS },
            commands: [],
        };
        const filePath = path.join(scriptsDir, `${id}.json`);
        writeAtomic(filePath, record);
        return { ...record, filePath };
    }

    function update(id, patch) {
        const record = find(id);
        if (!record) throw new Error('脚本不存在');
        const safeName = validateName(patch.name === undefined ? record.name : patch.name, id);
        const next = {
            id: record.id,
            name: safeName,
            createdAt: record.createdAt,
            updatedAt: Date.now(),
            settings: normalizeSettings(patch.settings === undefined ? record.settings : patch.settings),
            commands: normalizeCommands(patch.commands === undefined ? record.commands : patch.commands),
        };
        writeAtomic(record.filePath, next);
        return { ...next, filePath: record.filePath };
    }

    function remove(id) {
        const record = find(id);
        if (!record) throw new Error('脚本不存在');
        fs.unlinkSync(record.filePath);
        return { removed: true, id };
    }

    function get(id) {
        return find(id);
    }

    // ── 脚本导入 / 导出 ────────────────────────────────
    function buildExportDocument(record) {
        return {
            format: EXPORT_FORMAT,
            version: EXPORT_VERSION,
            exportedAt: Date.now(),
            script: {
                id: record.id,
                name: record.name,
                createdAt: record.createdAt,
                updatedAt: record.updatedAt,
                settings: normalizeSettings(record.settings),
                commands: Array.isArray(record.commands) ? record.commands : [],
            },
        };
    }

    function exportScriptToFile(id, filePath) {
        if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('导出路径无效');
        const record = find(id);
        if (!record) throw new Error('脚本不存在');
        const doc = buildExportDocument(record);
        fs.writeFileSync(filePath, JSON.stringify(doc, null, 2), 'utf8');
        return { filePath, name: record.name };
    }

    function exportScriptsToZip(ids, filePath) {
        if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('导出路径无效');
        if (!Array.isArray(ids) || !ids.length) throw new Error('未选择要导出的脚本');
        const seen = new Set();
        const records = [];
        for (const id of ids) {
            if (typeof id !== 'string' || !id || seen.has(id)) continue;
            seen.add(id);
            const record = find(id);
            if (!record) throw new Error('所选脚本不存在');
            records.push(record);
        }
        if (!records.length) throw new Error('未选择要导出的脚本');
        const entries = {};
        for (const record of records) {
            entries[`${record.id}.json`] = fflate.strToU8(
                JSON.stringify(buildExportDocument(record), null, 2)
            );
        }
        const zipped = fflate.zipSync(entries, { level: 6 });
        fs.writeFileSync(filePath, Buffer.from(zipped));
        return { filePath, count: records.length };
    }

    function parseExportDocument(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            throw new Error('文件内容不是有效的脚本');
        }
        if (raw.format !== EXPORT_FORMAT) {
            throw new Error('不是 EasyKM 导出的脚本文件');
        }
        if (raw.version !== EXPORT_VERSION) {
            throw new Error(`不支持的脚本文件版本：${raw.version}`);
        }
        const script = raw.script;
        if (!script || typeof script !== 'object' || Array.isArray(script)) {
            throw new Error('脚本内容缺失或格式错误');
        }
        if (typeof script.id !== 'string' || !SCRIPT_ID_RE.test(script.id)) {
            throw new Error('脚本 ID 无效');
        }
        const name = normalizeScriptName(script.name);
        const now = Date.now();
        let settings;
        let commands;
        try {
            settings = normalizeSettings(script.settings);
            commands = normalizeCommands(script.commands);
        } catch (err) {
            throw new Error(err.message || '脚本内容格式错误');
        }
        return {
            id: script.id,
            name,
            createdAt: Number.isFinite(script.createdAt) ? script.createdAt : now,
            updatedAt: Number.isFinite(script.updatedAt) ? script.updatedAt : now,
            settings,
            commands,
        };
    }

    function readJsonFile(filePath) {
        let text;
        try {
            text = fs.readFileSync(filePath, 'utf8');
        } catch (err) {
            throw new Error(`无法读取文件：${err.message}`);
        }
        try {
            return JSON.parse(text.replace(/^\uFEFF/, ''));
        } catch (err) {
            throw new Error('JSON 解析失败');
        }
    }

    function readSingleImportFile(filePath) {
        let stat;
        try {
            stat = fs.statSync(filePath);
        } catch (err) {
            throw new Error('无法访问文件');
        }
        if (!stat.isFile()) throw new Error('不是文件');
        if (stat.size > IMPORT_LIMITS.jsonFileBytes) throw new Error('文件过大');
        return parseExportDocument(readJsonFile(filePath));
    }

    function readZipImportFile(filePath) {
        let stat;
        try {
            stat = fs.statSync(filePath);
        } catch (err) {
            throw new Error('无法访问文件');
        }
        if (!stat.isFile()) throw new Error('不是文件');
        if (stat.size > IMPORT_LIMITS.zipFileBytes) throw new Error('备份文件过大');
        const raw = fs.readFileSync(filePath);
        let jsonEntries = 0;
        let totalBytes = 0;
        let limitError = null;
        let files;
        try {
            files = fflate.unzipSync(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), {
                filter(file) {
                    if (file.name.endsWith('/') || !/\.json$/i.test(file.name)) return false;
                    if (file.name.startsWith('__MACOSX/') || /(^|\/)\.[^/]+$/.test(file.name)) return false;
                    if (/\.DS_Store$/i.test(file.name)) return false;
                    jsonEntries += 1;
                    const size = Number(file.originalSize) || 0;
                    if (jsonEntries > IMPORT_LIMITS.maxZipEntries) {
                        limitError = '备份中的文件数量超过上限';
                        return false;
                    }
                    if (size > IMPORT_LIMITS.scriptBytes) {
                        limitError = '备份中存在过大的脚本文件';
                        return false;
                    }
                    totalBytes += size;
                    if (totalBytes > IMPORT_LIMITS.totalScriptBytes) {
                        limitError = '备份解压后的内容过大';
                        return false;
                    }
                    return true;
                },
            });
        } catch (err) {
            throw new Error(`ZIP 解析失败：${err.message || err}`);
        }
        if (limitError) throw new Error(limitError);
        const names = Object.keys(files);
        if (!names.length) throw new Error('备份中没有找到脚本文件');
        const scripts = [];
        for (const entryName of names) {
            let text;
            try {
                text = fflate.strFromU8(files[entryName]);
            } catch (err) {
                throw new Error(`无法读取备份中的 ${entryName}`);
            }
            let parsed;
            try {
                parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
            } catch (err) {
                throw new Error(`备份中的 ${entryName}：JSON 解析失败`);
            }
            try {
                scripts.push(parseExportDocument(parsed));
            } catch (err) {
                throw new Error(`备份中的 ${entryName}：${err.message}`);
            }
        }
        return scripts;
    }

    function nextUniqueName(baseName, isTaken) {
        const chars = [...baseName];
        let index = 2;
        while (true) {
            const suffix = `-${index}`;
            const stem = chars.slice(0, Math.max(1, 32 - suffix.length)).join('').trimEnd();
            const candidate = `${stem}${suffix}`;
            if (!isTaken(candidate)) return candidate;
            index += 1;
            if (index > 100000) throw new Error('无法生成可用的脚本名称');
        }
    }

    function applyImport(incoming, decision) {
        const localRecords = list();
        const originalById = new Map(localRecords.map((record) => [record.id, record]));
        const finalById = new Map(localRecords.map((record) => [record.id, record]));
        const finalByName = new Map(localRecords.map((record) => [record.name.trim().toLowerCase(), record]));

        const detach = (record) => {
            if (!record) return;
            finalById.delete(record.id);
            const key = record.name.trim().toLowerCase();
            const current = finalByName.get(key);
            if (current && current.id === record.id) finalByName.delete(key);
        };
        const attach = (record) => {
            finalById.set(record.id, record);
            finalByName.set(record.name.trim().toLowerCase(), record);
        };

        const now = Date.now();
        let overwritten = 0;
        let renamed = 0;
        for (const script of incoming) {
            const nameKey = script.name.trim().toLowerCase();
            if (decision === 'overwrite') {
                const sameId = finalById.get(script.id) || null;
                const sameName = finalByName.get(nameKey) || null;
                if (!sameId && !sameName) {
                    attach({ ...script });
                    continue;
                }
                overwritten += 1;
                if (sameId) detach(sameId);
                // 同 ID 与同名可能是两条不同的本地脚本：覆盖时一并替换，确保同名唯一。
                const remainingSameName = finalByName.get(nameKey);
                if (remainingSameName && remainingSameName.id !== script.id) detach(remainingSameName);
                attach({ ...script });
            } else {
                let id = script.id;
                if (finalById.has(id)) id = crypto.randomUUID();
                let name = script.name;
                if (finalByName.has(nameKey)) {
                    name = nextUniqueName(name, (candidate) => finalByName.has(candidate.trim().toLowerCase()));
                    renamed += 1;
                }
                attach({
                    id,
                    name,
                    createdAt: now,
                    updatedAt: now,
                    settings: normalizeSettings(script.settings),
                    commands: script.commands,
                });
            }
        }

        const comparable = (record) => JSON.stringify({
            name: record.name,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
            settings: normalizeSettings(record.settings),
            commands: record.commands,
        });
        const writes = [];
        const deletes = [];
        for (const [id, record] of finalById) {
            const original = originalById.get(id);
            if (!original || comparable(original) !== comparable(record)) writes.push(record);
        }
        for (const [id, record] of originalById) {
            if (!finalById.has(id)) deletes.push(record);
        }

        // 写入前快照受影响文件；任一文件写入/删除失败时恢复原状。
        const snapshots = new Map();
        for (const record of [...writes, ...deletes]) {
            const filePath = path.join(scriptsDir, `${record.id}.json`);
            let content = null;
            if (fs.existsSync(filePath)) {
                try {
                    content = fs.readFileSync(filePath);
                } catch (err) {
                    throw new Error(`无法读取本地脚本 ${record.name}：${err.message}`);
                }
            }
            snapshots.set(record.id, { filePath, content });
        }
        try {
            for (const record of writes) {
                writeAtomic(path.join(scriptsDir, `${record.id}.json`), {
                    id: record.id,
                    name: record.name,
                    createdAt: record.createdAt,
                    updatedAt: record.updatedAt,
                    settings: normalizeSettings(record.settings),
                    commands: record.commands,
                });
            }
            for (const record of deletes) {
                const filePath = path.join(scriptsDir, `${record.id}.json`);
                if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            }
        } catch (err) {
            for (const snapshot of snapshots.values()) {
                try {
                    if (snapshot.content === null) {
                        if (fs.existsSync(snapshot.filePath)) fs.unlinkSync(snapshot.filePath);
                    } else {
                        fs.writeFileSync(snapshot.filePath, snapshot.content);
                    }
                } catch (rollbackErr) {
                    console.error(`[custom-scripts] import rollback failed ${snapshot.filePath}:`, rollbackErr);
                }
            }
            throw new Error(`写入脚本失败：${err.message}`);
        }
        return { imported: incoming.length, overwritten, renamed };
    }

    function prunePendingImports() {
        const expireBefore = Date.now() - PENDING_IMPORT_TTL_MS;
        for (const [key, item] of pendingImports) {
            if (item.createdAt < expireBefore) pendingImports.delete(key);
        }
    }

    function prepareImport(paths) {
        try {
            if (!Array.isArray(paths) || !paths.length) {
                return { ok: false, error: '未选择要导入的文件' };
            }
            if (paths.length > 50) {
                return { ok: false, error: '一次选择的文件过多' };
            }
            prunePendingImports();
            const incoming = [];
            for (const input of paths) {
                if (typeof input !== 'string' || !input.trim()) {
                    return { ok: false, error: '文件路径无效' };
                }
                const filePath = path.resolve(input);
                const displayName = path.basename(filePath);
                const ext = path.extname(filePath).toLowerCase();
                if (ext !== '.json' && ext !== '.zip') {
                    return { ok: false, error: `不支持的文件类型：${displayName}（仅支持 .json 和 .zip）` };
                }
                try {
                    const scripts = ext === '.zip'
                        ? readZipImportFile(filePath)
                        : [readSingleImportFile(filePath)];
                    incoming.push(...scripts);
                } catch (err) {
                    return { ok: false, error: `导入失败（${displayName}）：${err.message}` };
                }
            }
            if (!incoming.length) return { ok: false, error: '没有可导入的脚本' };
            if (incoming.length > IMPORT_LIMITS.maxScripts) {
                return { ok: false, error: `一次最多导入 ${IMPORT_LIMITS.maxScripts} 个脚本` };
            }
            const seenIds = new Set();
            const seenNames = new Map();
            for (const script of incoming) {
                if (seenIds.has(script.id)) {
                    return { ok: false, error: `导入内容中存在重复的脚本 ID：${script.name}` };
                }
                seenIds.add(script.id);
                const nameKey = script.name.trim().toLowerCase();
                if (seenNames.has(nameKey)) {
                    return { ok: false, error: `导入内容中存在重复的脚本名称：${script.name}` };
                }
                seenNames.set(nameKey, script);
            }

            const local = list();
            const localById = new Map(local.map((record) => [record.id, record]));
            const localByName = new Map(local.map((record) => [record.name.trim().toLowerCase(), record]));
            const conflicts = [];
            for (const script of incoming) {
                const sameIdLocal = localById.get(script.id) || null;
                const sameNameLocal = localByName.get(script.name.trim().toLowerCase()) || null;
                if (!sameIdLocal && !sameNameLocal) continue;
                const sameNameButOther = !!(sameNameLocal && (!sameIdLocal || sameNameLocal.id !== sameIdLocal.id));
                conflicts.push({
                    name: script.name,
                    existingName: (sameIdLocal || sameNameLocal).name,
                    sameId: !!sameIdLocal,
                    sameName: sameNameButOther,
                });
            }
            if (!conflicts.length) {
                return { ok: true, pending: false, ...applyImport(incoming, 'overwrite') };
            }
            const importId = crypto.randomUUID();
            pendingImports.set(importId, { scripts: incoming, createdAt: Date.now() });
            while (pendingImports.size > 3) {
                pendingImports.delete(pendingImports.keys().next().value);
            }
            return {
                ok: true,
                pending: true,
                importId,
                conflicts,
                count: incoming.length,
            };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    function commitImport(importId, decision) {
        const pending = typeof importId === 'string' ? pendingImports.get(importId) : null;
        if (!pending) {
            return { ok: false, error: '导入会话已失效，请重新选择要导入的文件' };
        }
        pendingImports.delete(importId);
        if (decision !== 'overwrite' && decision !== 'keep-both') {
            return { ok: true, canceled: true, imported: 0, overwritten: 0, renamed: 0 };
        }
        try {
            return { ok: true, ...applyImport(pending.scripts, decision) };
        } catch (err) {
            return { ok: false, error: `导入失败：${err.message || err}` };
        }
    }

    // 启动时先把旧版目录里的脚本迁到当前目录，再对外提供读写。
    // 自定义目录已生效时不再扫描旧版遗留目录，避免把关不相关的旧脚本重复导入。
    if (samePath(scriptsDir, defaultDir)) migrateLegacyScripts();

    return {
        list,
        get,
        validateNewName,
        create,
        update,
        remove,
        normalizeSettings,
        normalizeCommands,
        getDirInfo,
        migrateToDir,
        exportScriptToFile,
        exportScriptsToZip,
        prepareImport,
        commitImport,
        DEFAULT_SETTINGS,
    };
}

module.exports = { createCustomScripts };
