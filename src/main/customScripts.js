// 自定义脚本持久化层。
//
// 存储规则：
// - 安装版（Squirrel）：%LOCALAPPDATA%\EasyKM\scripts\<id>.json，位于版本目录之外，升级不丢。
// - 免安装版：exe 同级 scripts\<id>.json，同时扫描安装版稳定目录。
// - 开发模式：userData\scripts\<id>.json，避免污染项目目录。
//
// 内部用「来源 + 脚本 ID」标识记录；不同来源允许同名，由渲染层用 tag 区分。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron/main');

const SOURCE_INSTALLED = 'installed';
const SOURCE_PORTABLE = 'portable';

const DEFAULT_SETTINGS = {
    loopCount: 1,
    delayMs: 3000,
    intervalMs: 3000,
};

const VALID_COMMAND_TYPES = new Set([
    // 键盘：主动按键输入
    'keyPress', 'keyDown', 'keyUp', 'releaseAllKeys', 'inputString',
    // 鼠标：主动操作鼠标
    'mouseClick', 'mouseDown', 'mouseUp', 'releaseAllMouseButtons',
    'moveMouseTo', 'moveMouseRelative', 'setMousePosition', 'mouseWheel',
    // 其它 / 脚本级：查询、配置与流程控制
    'wait', 'isKeyPressed', 'isMouseButtonPressed', 'getMouseX', 'getMouseY',
    'getCapsLock', 'getNumLock', 'getPixelColor', 'setCaseSensitive', 'setKeyDelay',
    'setInputStringInterval', 'setMouseButtonDelay', 'setMouseMovementDelay', 'setMouseMovementSpeed',
    // 编程命令：变量、判断、循环、分支与输出弹窗
    'if', 'ifElse', 'switch', 'while', 'for', 'break', 'continue', 'setVariable', 'showInfo', 'showConfirm', 'showInput',
]);

// 判断/循环/分支命令会带嵌套命令块；保存时递归校验白名单，避免非法类型进入脚本文件。
const NESTED_COMMAND_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands'];

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function createCustomScripts() {
    function installedScriptsDir() {
        const localAppData = process.env.LOCALAPPDATA || app.getPath('localAppData');
        return path.join(localAppData, app.getName(), 'scripts');
    }

    function isSquirrelInstalled() {
        if (!app.isPackaged) return false;
        const updateExe = path.join(path.dirname(process.execPath), '..', 'Update.exe');
        return fs.existsSync(updateExe);
    }

    function portableScriptsDir() {
        if (app.isPackaged) return path.join(path.dirname(process.execPath), 'scripts');
        return path.join(app.getPath('userData'), 'scripts');
    }

    function sources() {
        if (!app.isPackaged) {
            return [{ source: SOURCE_PORTABLE, dir: portableScriptsDir() }];
        }
        if (isSquirrelInstalled()) {
            return [{ source: SOURCE_INSTALLED, dir: installedScriptsDir() }];
        }
        // 免安装版：自身目录 + 安装版稳定目录
        return [
            { source: SOURCE_PORTABLE, dir: portableScriptsDir() },
            { source: SOURCE_INSTALLED, dir: installedScriptsDir() },
        ];
    }

    function ensureDir(dir) {
        fs.mkdirSync(dir, { recursive: true });
    }

    function readScriptFile(filePath, source) {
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
                source,
                filePath,
            };
        } catch (err) {
            console.error(`[custom-scripts] skip invalid file ${filePath}:`, err);
            return null;
        }
    }

    function list() {
        const records = [];
        for (const entry of sources()) {
            if (!fs.existsSync(entry.dir)) continue;
            let files = [];
            try {
                files = fs.readdirSync(entry.dir).filter((name) => name.endsWith('.json'));
            } catch (err) {
                console.error(`[custom-scripts] cannot read ${entry.dir}:`, err);
                continue;
            }
            for (const file of files) {
                const record = readScriptFile(path.join(entry.dir, file), entry.source);
                if (record) records.push(record);
            }
        }

        records.sort((a, b) => {
            if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
            return b.createdAt - a.createdAt;
        });

        const nameCounts = new Map();
        for (const record of records) {
            const key = record.name.trim().toLowerCase();
            nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
        }
        for (const record of records) {
            record.nameConflict = (nameCounts.get(record.name.trim().toLowerCase()) || 0) > 1;
        }
        return records;
    }

    function find(source, id) {
        return list().find((record) => record.source === source && record.id === id) || null;
    }

    function validateName(name, source, excludeId = null) {
        if (typeof name !== 'string') throw new Error('脚本名必须是字符串');
        const trimmed = name.trim();
        if (!trimmed) throw new Error('脚本名不能为空');
        if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符');
        if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
            throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线');
        }
        if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称');

        const duplicate = list().some((record) =>
            record.source === source &&
            record.id !== excludeId &&
            record.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (duplicate) throw new Error('同一来源下已存在同名脚本');
        return trimmed;
    }

    function normalizeSettings(input) {
        const s = input && typeof input === 'object' ? input : {};
        return {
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
            const params = command.params && typeof command.params === 'object' ? command.params : {};
            const normalized = { id, type: command.type, params };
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
        return validateName(name, sources()[0].source);
    }

    function create(name) {
        const sourceEntry = sources()[0];
        const safeName = validateName(name, sourceEntry.source);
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
        const filePath = path.join(sourceEntry.dir, `${id}.json`);
        writeAtomic(filePath, record);
        return { ...record, source: sourceEntry.source, filePath };
    }

    function update(source, id, patch) {
        const record = find(source, id);
        if (!record) throw new Error('脚本不存在');
        const safeName = validateName(patch.name === undefined ? record.name : patch.name, source, id);
        const next = {
            id: record.id,
            name: safeName,
            createdAt: record.createdAt,
            updatedAt: Date.now(),
            settings: normalizeSettings(patch.settings === undefined ? record.settings : patch.settings),
            commands: normalizeCommands(patch.commands === undefined ? record.commands : patch.commands),
        };
        writeAtomic(record.filePath, next);
        return { ...next, source, filePath: record.filePath };
    }

    function remove(source, id) {
        const record = find(source, id);
        if (!record) throw new Error('脚本不存在');
        fs.unlinkSync(record.filePath);
        return { removed: true, source, id };
    }

    function get(source, id) {
        return find(source, id);
    }

    return {
        list,
        get,
        validateNewName,
        create,
        update,
        remove,
        normalizeSettings,
        normalizeCommands,
        DEFAULT_SETTINGS,
        SOURCE_INSTALLED,
        SOURCE_PORTABLE,
    };
}

module.exports = { createCustomScripts };
