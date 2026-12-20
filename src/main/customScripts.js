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
const { app } = require('electron/main');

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
    const scriptsDir = path.join(app.getPath('userData'), 'scripts');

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
        if (typeof name !== 'string') throw new Error('脚本名必须是字符串');
        const trimmed = name.trim();
        if (!trimmed) throw new Error('脚本名不能为空');
        if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符');
        if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
            throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线');
        }
        if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称');

        const duplicate = list().some((record) =>
            record.id !== excludeId &&
            record.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (duplicate) throw new Error('已存在同名脚本');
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

    // 启动时先把旧版目录里的脚本迁到统一目录，再对外提供读写。
    migrateLegacyScripts();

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
    };
}

module.exports = { createCustomScripts };
