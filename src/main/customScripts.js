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
const { parseImageValue } = require('./imageObject');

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
// 图片对象：脚本目录下以脚本 ID 命名的文件夹中的 PNG 文件名（也允许位于临时图片目录的未保存图片）。
const IMAGE_NAME_RE = /^[A-Za-z0-9_-]+\.png$/;
// 命令参数 / 条件叶子中承载图片对象文件名的字段。
const IMAGE_LIMITS = {
    perFileBytes: 10 * 1024 * 1024,
    totalBytes: 100 * 1024 * 1024,
    maxImages: 500,
};

const VALID_COMMAND_TYPES = new Set([
    // 键盘：主动按键输入
    'keyPress', 'keyDown', 'keyUp', 'releaseAllKeys', 'inputString',
    // 鼠标：主动操作鼠标
    'mouseClick', 'mouseDown', 'mouseUp', 'releaseAllMouseButtons',
    'moveMouseTo', 'moveMouseRelative', 'moveMouseRelativeToBase', 'mouseWheel',
    // 图像识别：取色、区域取图、文字识别与图片查找
    'getRegionImage', 'getRelativeRegionImage', 'ocrText', 'ocrRelativeText',
    'findImageLocation', 'findRelativeImageLocation',
    // 其它 / 脚本级：查询、配置与流程控制
    'wait', 'isKeyPressed', 'isMouseButtonPressed', 'getMouseX', 'getMouseY',
    'getCapsLock', 'getNumLock', 'getWindowBase', 'getPixelColor', 'getRelativePixelColor', 'isScriptExists',
    'launchProgram', 'isProgramRunning', 'setCaseSensitive', 'setKeyDelay',
    'setInputStringInterval', 'setMouseButtonDelay', 'setMouseMovementDelay', 'setMouseMovementSpeed', 'setMouseMovementMode', 'setMouseOvershoot',
    'setBaseCoord', 'setMouseJitter', 'setRandomLongRest', 'randomNumber',
    // 编程命令：变量、参数、函数调用、返回、注释、判断、循环、分支与输出弹窗
    'if', 'ifElse', 'switch', 'while', 'for', 'break', 'continue', 'return', 'comment',
    'setVariable', 'setParam', 'callScript', 'showInfo', 'showConfirm', 'showInput',
]);

// 判断/循环/分支命令会带嵌套命令块；保存时递归校验白名单，避免非法类型进入脚本文件。
const NESTED_COMMAND_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands'];

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// 外部手动修改脚本 JSON 后解析失败或结构非法时的统一提示文案。
const SCRIPT_FILE_CORRUPTED_MESSAGE = '脚本文件已损坏';
// 外部改动检测：轮询目录内 .json 的 mtime+size，发现变化后等文件写完再解析。
const WATCH_DEFAULTS = {
    intervalMs: 450,
    settleMs: 120,
    parseRetryDelayMs: 150,
    parseRetryCount: 2,
};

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
    // 临时图片目录：取点取色窗口复制图片对象、运行期「取区域图片」命令生成的 PNG 先落在这里，
    // 脚本保存时被命令实际引用到的图片移入 `<scriptsDir>/<脚本ID>/` 永久保存；退出时清空剩余临时图。
    const tempImagesDir = path.join(app.getPath('userData'), 'temp-images');

    // ── 外部文件改动监听 ──────────────────────────────────
    // 轮询脚本目录（Windows 上 fs.watch 在编辑器替换保存时容易漏事件），发现变化后
    // 等短暂时间让写入稳定再解析，避免读到编辑器保存到一半的临时内容而误报损坏。
    // 应用自身写入（create/update/import/delete/目录迁移）会同步更新 watchKnown，
    // 因此不会触发外部变更通知。
    let watchTimer = null;
    let watchCheckTimer = null;
    let watchHandler = null;
    let watchOptions = { ...WATCH_DEFAULTS };
    let watchKnown = null;
    let watchChecking = false;
    let watchGeneration = 0;

    function watchFileSignature(filePath) {
        try {
            const st = fs.statSync(filePath);
            if (!st.isFile()) return '';
            return `${st.mtimeMs}:${st.size}`;
        } catch (_) {
            return '';
        }
    }

    function statMtimeMs(filePath) {
        try {
            return fs.statSync(filePath).mtimeMs;
        } catch (_) {
            return 0;
        }
    }

    function snapshotScriptsDir() {
        const snap = new Map();
        if (!fs.existsSync(scriptsDir)) return snap;
        let files = [];
        try {
            files = fs.readdirSync(scriptsDir).filter((name) => name.endsWith('.json'));
        } catch (_) {
            return snap;
        }
        for (const name of files) {
            if (!SCRIPT_ID_RE.test(path.basename(name, '.json'))) continue;
            const sig = watchFileSignature(path.join(scriptsDir, name));
            if (sig) snap.set(name, sig);
        }
        return snap;
    }

    function noteSelfWrite(filePath) {
        if (!watchKnown) return;
        const name = path.basename(filePath);
        const sig = watchFileSignature(filePath);
        if (sig) watchKnown.set(name, sig);
        else watchKnown.delete(name);
    }

    function noteSelfDelete(filePath) {
        if (!watchKnown) return;
        watchKnown.delete(path.basename(filePath));
    }

    function resetWatchSnapshot() {
        if (!watchHandler) return;
        // 作废进行中的检查并重建基线（例如目录迁移、导入回滚后）。
        watchGeneration += 1;
        watchChecking = false;
        watchKnown = snapshotScriptsDir();
    }

    function snapshotEqual(a, b) {
        if (a.size !== b.size) return false;
        for (const [key, value] of a) {
            if (b.get(key) !== value) return false;
        }
        return true;
    }

    function sleep(ms) {
        return new Promise((resolve) => {
            const timer = setTimeout(resolve, ms);
            if (typeof timer.unref === 'function') timer.unref();
        });
    }

    async function performWatchCheck() {
        if (!watchHandler || watchChecking || !watchKnown) return;
        watchChecking = true;
        const generation = watchGeneration;
        try {
            let current = snapshotScriptsDir();
            if (snapshotEqual(watchKnown, current)) return;
            // 等待写入稳定：连续两次快照一致再处理，最多等待 3 轮。
            for (let i = 0; i < 3; i++) {
                await sleep(watchOptions.settleMs);
                if (generation !== watchGeneration || !watchHandler) return;
                const next = snapshotScriptsDir();
                const stable = snapshotEqual(current, next);
                current = next;
                if (stable) break;
            }
            const known = watchKnown;
            if (!known) return;
            const pending = [];
            for (const [name, sig] of current) {
                if (!known.has(name)) pending.push({ type: 'added', name, baseSig: undefined });
                else if (known.get(name) !== sig) pending.push({ type: 'updated', name, baseSig: known.get(name) });
            }
            for (const name of [...known.keys()]) {
                if (!current.has(name)) pending.push({ type: 'removed', name, baseSig: known.get(name) });
            }
            if (!pending.length) return;

            const changes = [];
            for (const item of pending) {
                if (generation !== watchGeneration || watchKnown !== known) return;
                const id = path.basename(item.name, '.json');
                const filePath = path.join(scriptsDir, item.name);
                const unchangedBySelf = () => known.get(item.name) === item.baseSig;
                if (item.type === 'removed') {
                    if (!unchangedBySelf()) continue;
                    known.delete(item.name);
                    changes.push({ id, type: 'removed' });
                    continue;
                }
                let sigAtRead = watchFileSignature(filePath);
                let result = readScriptFileResult(filePath);
                let attempts = 0;
                // 可能刚好撞上编辑器仍在写入：短暂重试，仍是损坏才按损坏处理。
                while (result.record && result.record.broken && attempts < watchOptions.parseRetryCount) {
                    await sleep(watchOptions.parseRetryDelayMs);
                    if (generation !== watchGeneration || watchKnown !== known) return;
                    if (!unchangedBySelf()) break;
                    sigAtRead = watchFileSignature(filePath);
                    if (!sigAtRead) {
                        result = { ok: false, missing: true, record: null };
                        break;
                    }
                    result = readScriptFileResult(filePath);
                    attempts += 1;
                }
                // 解析期间应用自身又写入了该文件（或监听被重置）：放弃本次结果，避免把旧内容推回界面。
                if (!unchangedBySelf()) continue;
                const sigAfter = watchFileSignature(filePath);
                if (!sigAfter) {
                    known.delete(item.name);
                    changes.push({ id, type: 'removed' });
                    continue;
                }
                if (result.missing) {
                    known.delete(item.name);
                    changes.push({ id, type: 'removed' });
                    continue;
                }
                // 读取期间文件又被外部改动：先记下旧签名，下个周期重新处理最新内容，本次不推旧数据。
                known.set(item.name, sigAtRead || sigAfter);
                if (sigAfter !== sigAtRead) continue;
                if (!result.record) continue;
                if (result.record.broken) {
                    changes.push({ id: result.record.id, type: 'broken', record: result.record });
                } else {
                    changes.push({ id: result.record.id, type: item.type, record: result.record });
                }
            }
            if (changes.length && generation === watchGeneration && watchHandler) {
                try {
                    watchHandler(changes);
                } catch (err) {
                    console.error('[custom-scripts] watch handler failed:', err);
                }
            }
        } catch (err) {
            console.error('[custom-scripts] watch check failed:', err);
        } finally {
            if (generation === watchGeneration) watchChecking = false;
        }
    }

    function scheduleWatchCheck() {
        if (!watchHandler || watchCheckTimer || watchChecking) return;
        watchCheckTimer = setTimeout(() => {
            watchCheckTimer = null;
            performWatchCheck();
        }, watchOptions.settleMs);
        if (typeof watchCheckTimer.unref === 'function') watchCheckTimer.unref();
    }

    function startWatch(onChanges, options = {}) {
        stopWatch();
        if (typeof onChanges !== 'function') return () => {};
        watchHandler = onChanges;
        watchOptions = { ...WATCH_DEFAULTS, ...options };
        watchKnown = snapshotScriptsDir();
        watchTimer = setInterval(scheduleWatchCheck, watchOptions.intervalMs);
        if (typeof watchTimer.unref === 'function') watchTimer.unref();
        return () => stopWatch();
    }

    function stopWatch() {
        watchGeneration += 1;
        if (watchTimer) clearInterval(watchTimer);
        if (watchCheckTimer) clearTimeout(watchCheckTimer);
        watchTimer = null;
        watchCheckTimer = null;
        watchHandler = null;
        watchKnown = null;
        watchChecking = false;
    }

    async function watchCheckNow() {
        if (!watchHandler) return;
        if (watchCheckTimer) {
            clearTimeout(watchCheckTimer);
            watchCheckTimer = null;
        }
        await performWatchCheck();
    }

    // 外部手动修改脚本 JSON 后解析失败或结构非法时生成占位记录（保留在列表中提示损坏）。
    function makeBrokenRecord(filePath, detail, raw) {
        const base = path.basename(filePath, '.json');
        if (!SCRIPT_ID_RE.test(base)) return null;
        let mtime = Date.now();
        try { mtime = fs.statSync(filePath).mtimeMs; } catch (_) { /* 用当前时间 */ }
        const rawName = raw && typeof raw === 'object' && typeof raw.name === 'string' ? raw.name.trim() : '';
        return {
            id: base,
            name: rawName || base,
            createdAt: mtime,
            updatedAt: mtime,
            settings: { ...DEFAULT_SETTINGS },
            commands: [],
            filePath,
            broken: true,
            brokenError: detail || SCRIPT_FILE_CORRUPTED_MESSAGE,
        };
    }

    function guessNameFromRawText(text) {
        const m = /"name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(String(text || ''));
        if (!m) return '';
        try {
            return JSON.parse(`"${m[1]}"`).trim();
        } catch (_) {
            return '';
        }
    }

    // 解析脚本文件，同时区分有效记录与损坏占位记录（不抛异常）。
    function readScriptFileResult(filePath) {
        let text;
        try {
            text = fs.readFileSync(filePath, 'utf8');
        } catch (err) {
            if (err && err.code === 'ENOENT') return { ok: false, missing: true, record: null };
            return { ok: false, record: makeBrokenRecord(filePath, '文件无法读取') };
        }
        let raw;
        try {
            raw = JSON.parse(text);
        } catch (err) {
            const guessed = guessNameFromRawText(text);
            return { ok: false, record: makeBrokenRecord(filePath, 'JSON 格式错误', guessed ? { name: guessed } : null) };
        }
        const base = path.basename(filePath, '.json');
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            return { ok: false, record: makeBrokenRecord(filePath, '脚本内容不是 JSON 对象', raw) };
        }
        let detail = '';
        if (typeof raw.id !== 'string' || !SCRIPT_ID_RE.test(raw.id)) detail = '脚本 ID 无效';
        else if (typeof raw.name !== 'string') detail = '脚本名称无效';
        else if (raw.id !== base) detail = '脚本 ID 与文件名不一致';
        else if (raw.commands !== undefined && !Array.isArray(raw.commands)) detail = 'commands 字段格式错误';
        if (!detail && Array.isArray(raw.commands)) {
            try {
                normalizeCommands(raw.commands);
            } catch (err) {
                detail = `命令格式错误：${err && err.message ? err.message : err}`;
            }
        }
        if (detail) return { ok: false, record: makeBrokenRecord(filePath, detail, raw) };
        const now = Date.now();
        return {
            ok: true,
            record: {
                id: raw.id,
                name: raw.name,
                createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
                updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
                settings: normalizeSettings(raw.settings),
                commands: Array.isArray(raw.commands) ? raw.commands : [],
                filePath,
            },
        };
    }

    function isValidImageName(name) {
        return typeof name === 'string' && IMAGE_NAME_RE.test(name);
    }

    function scriptImageDir(scriptId) {
        if (typeof scriptId !== 'string' || !SCRIPT_ID_RE.test(scriptId)) return '';
        return path.join(scriptsDir, scriptId);
    }

    function ensureTempImagesDir() {
        fs.mkdirSync(tempImagesDir, { recursive: true });
    }

    // 分配一个尚未占用的临时 PNG 路径（取图窗口/运行期取区域图片共用）。
    function allocateTempImagePath() {
        ensureTempImagesDir();
        let name = '';
        do {
            name = `img_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}.png`;
        } while (fs.existsSync(path.join(tempImagesDir, name)) || fs.existsSync(path.join(scriptsDir, name)));
        return { name, path: path.join(tempImagesDir, name) };
    }

    // 当前脚本已永久保存的图片（按修改时间从新到旧）。
    function listScriptImages(scriptId) {
        const dir = scriptImageDir(scriptId);
        if (!dir || !fs.existsSync(dir)) return [];
        try {
            return fs.readdirSync(dir)
                .filter((name) => IMAGE_NAME_RE.test(name))
                .map((name) => {
                    try {
                        const stat = fs.statSync(path.join(dir, name));
                        return { name, size: stat.size, mtimeMs: stat.mtimeMs };
                    } catch (_) {
                        return { name, size: 0, mtimeMs: 0 };
                    }
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
        } catch (err) {
            console.error(`[custom-scripts] list images failed ${dir}:`, err);
            return [];
        }
    }

    function listTempImages() {
        if (!fs.existsSync(tempImagesDir)) return [];
        try {
            return fs.readdirSync(tempImagesDir)
                .filter((name) => IMAGE_NAME_RE.test(name))
                .map((name) => {
                    try {
                        const stat = fs.statSync(path.join(tempImagesDir, name));
                        return { name, size: stat.size, mtimeMs: stat.mtimeMs, temp: true };
                    } catch (_) {
                        return { name, size: 0, mtimeMs: 0, temp: true };
                    }
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
        } catch (err) {
            console.error('[custom-scripts] list temp images failed:', err);
            return [];
        }
    }

    // 命令/条件编辑器的图片下拉候选：当前脚本已保存图片 + 尚未保存的临时图片。
    function listImagesForEditor(scriptId) {
        const out = [];
        const seen = new Set();
        for (const item of listScriptImages(scriptId)) {
            if (seen.has(item.name)) continue;
            seen.add(item.name);
            out.push({ ...item, temp: false });
        }
        for (const item of listTempImages()) {
            if (seen.has(item.name)) continue;
            seen.add(item.name);
            out.push(item);
        }
        return out;
    }

    // 解析脚本运行期引用的图片文件路径：先找脚本文件夹（永久），再找临时图片目录。
    function resolveImagePath(scriptId, name) {
        if (!isValidImageName(name)) return null;
        const dir = scriptImageDir(scriptId);
        if (dir) {
            const permanent = path.join(dir, name);
            if (fs.existsSync(permanent)) return permanent;
        }
        const temp = path.join(tempImagesDir, name);
        if (fs.existsSync(temp)) return temp;
        return null;
    }

    // 渲染层摘要悬停预览：按脚本图片目录/临时图片目录解析图片对象并转成 data URL。
    function readImageForPreview(scriptId, name) {
        if (!isValidImageName(name)) return { ok: false, error: '图片对象名无效' };
        const filePath = resolveImagePath(String(scriptId || ''), name);
        if (!filePath) return { ok: false, error: `找不到图片对象：${name}` };
        try {
            const stat = fs.statSync(filePath);
            if (!stat.isFile()) return { ok: false, error: `找不到图片对象：${name}` };
            if (stat.size > IMAGE_LIMITS.perFileBytes) return { ok: false, error: '图片对象文件过大' };
            const base64 = fs.readFileSync(filePath).toString('base64');
            return { ok: true, dataUrl: `data:image/png;base64,${base64}`, size: stat.size };
        } catch (err) {
            return { ok: false, error: `读取图片对象失败：${err.message}` };
        }
    }

    // 收集命令（含嵌套命令块、switch 分支、组合条件树）中引用的图片对象文件名。
    // 图片对象以 {"imgName":"img_xxx.png"} 文本（或已解析对象）出现在任何字段都算引用；
    // 同时兼容早期纯文件名写法，避免旧脚本保存时误删仍在引用的图片。
    function collectImageRefsFromParams(node, out) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (const item of node) collectImageRefsFromParams(item, out);
            return;
        }
        for (const [, value] of Object.entries(node)) {
            if (typeof value === 'string') {
                const parsed = parseImageValue(value, { allowLegacy: true });
                if (parsed.ok) out.add(parsed.name);
            } else if (value && typeof value === 'object') {
                collectImageRefsFromParams(value, out);
            }
        }
    }

    function collectImageRefs(commands, out = new Set()) {
        if (!Array.isArray(commands)) return out;
        for (const command of commands) {
            if (!command || typeof command !== 'object') continue;
            collectImageRefsFromParams(command.params, out);
            for (const field of NESTED_COMMAND_FIELDS) collectImageRefs(command[field], out);
            if (command.type === 'switch' && Array.isArray(command.cases)) {
                for (const branch of command.cases) collectImageRefs(branch && branch.commands, out);
            }
        }
        return out;
    }

    function moveFileIntoPlace(src, dst) {
        try {
            fs.renameSync(src, dst);
        } catch (err) {
            fs.copyFileSync(src, dst);
            try { fs.unlinkSync(src); } catch (_) { /* ignore */ }
        }
    }

    // 脚本保存（自动保存/更新）时：把命令里引用到的临时图片移入 `<scriptsDir>/<脚本ID>/`。
    function promoteReferencedImages(scriptId, commands) {
        const dir = scriptImageDir(scriptId);
        if (!dir) return;
        for (const name of collectImageRefs(commands)) {
            const src = path.join(tempImagesDir, name);
            if (!fs.existsSync(src)) continue;
            try {
                fs.mkdirSync(dir, { recursive: true });
                moveFileIntoPlace(src, path.join(dir, name));
            } catch (err) {
                console.error(`[custom-scripts] save image ${name} for ${scriptId} failed:`, err);
            }
        }
    }

    // 脚本保存（自动保存/更新）时：删除脚本图片文件夹中没有被当前命令引用的永久图片，避免残留垃圾文件。
    function pruneUnreferencedImages(scriptId, commands) {
        const dir = scriptImageDir(scriptId);
        if (!dir || !fs.existsSync(dir)) return;
        const referenced = collectImageRefs(commands);
        let entries = [];
        try {
            entries = fs.readdirSync(dir);
        } catch (err) {
            console.error(`[custom-scripts] list images for ${scriptId} failed:`, err);
            return;
        }
        for (const name of entries) {
            if (!IMAGE_NAME_RE.test(name) || referenced.has(name)) continue;
            try {
                fs.unlinkSync(path.join(dir, name));
            } catch (err) {
                console.error(`[custom-scripts] remove unreferenced image ${name} for ${scriptId} failed:`, err);
            }
        }
    }

    function deleteScriptImageFolder(scriptId) {
        const dir = scriptImageDir(scriptId);
        if (!dir) return;
        try {
            if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
        } catch (err) {
            console.error(`[custom-scripts] remove image folder ${dir} failed:`, err);
        }
    }

    // 清空临时图片目录（退出/启动时清理未被脚本永久保存的临时图）。
    function cleanupTempImages() {
        try {
            if (fs.existsSync(tempImagesDir)) fs.rmSync(tempImagesDir, { recursive: true, force: true });
        } catch (err) {
            console.error(`[custom-scripts] cleanup temp images failed:`, err);
        }
    }

    function snapshotImageFolder(scriptId) {
        const dir = scriptImageDir(scriptId);
        const snapshot = new Map();
        if (!dir || !fs.existsSync(dir)) return snapshot;
        try {
            for (const name of fs.readdirSync(dir)) {
                if (!IMAGE_NAME_RE.test(name)) continue;
                try { snapshot.set(name, fs.readFileSync(path.join(dir, name))); } catch (_) { /* ignore */ }
            }
        } catch (_) { /* ignore */ }
        return snapshot;
    }

    function restoreImageFolder(scriptId, snapshot) {
        const dir = scriptImageDir(scriptId);
        if (!dir) return;
        try {
            if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
            if (snapshot && snapshot.size) {
                fs.mkdirSync(dir, { recursive: true });
                for (const [name, data] of snapshot) fs.writeFileSync(path.join(dir, name), data);
            }
        } catch (err) {
            console.error(`[custom-scripts] restore image folder ${dir} failed:`, err);
        }
    }

    function copyImageFolder(srcDir, dstDir) {
        if (!fs.existsSync(srcDir)) return;
        fs.cpSync(srcDir, dstDir, { recursive: true, force: true });
    }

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
            const baseId = path.basename(file, '.json');
            if (!SCRIPT_ID_RE.test(baseId)) continue; // 非脚本命名的文件留在原目录，不迁移
            const srcPath = path.join(source, file);
            const dstPath = path.join(target, file);
            const incoming = readRawJson(srcPath);
            // 损坏脚本（手动改坏 JSON）也随目录迁移，避免切换目录后丢失损坏文件。
            const incomingTime = incoming && Number.isFinite(incoming.updatedAt)
                ? incoming.updatedAt
                : statMtimeMs(srcPath);
            let action = 'create';
            let backup = null;
            if (fs.existsSync(dstPath)) {
                const existing = readRawJson(dstPath);
                const existingTime = existing && Number.isFinite(existing.updatedAt)
                    ? existing.updatedAt
                    : statMtimeMs(dstPath);
                if (existingTime >= incomingTime) {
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
        // 脚本图片文件夹（<脚本ID>/）随脚本一起迁移；文件夹复制失败只记录日志，不阻断脚本迁移。
        for (const item of plan) {
            if (item.action === 'keep') continue;
            const id = path.basename(item.file, '.json');
            const srcFolder = path.join(source, id);
            if (!fs.existsSync(srcFolder)) continue;
            const dstFolder = path.join(target, id);
            try {
                if (fs.existsSync(dstFolder)) fs.rmSync(dstFolder, { recursive: true, force: true });
                fs.cpSync(srcFolder, dstFolder, { recursive: true, force: true });
                fs.rmSync(srcFolder, { recursive: true, force: true });
            } catch (err) {
                console.error(`[custom-scripts] migrate image folder ${srcFolder} failed:`, err);
            }
        }
        scriptsDir = target;
        resetWatchSnapshot();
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
            if (!SCRIPT_ID_RE.test(path.basename(file, '.json'))) continue;
            const result = readScriptFileResult(path.join(scriptsDir, file));
            if (result.record) records.push(result.record);
        }

        records.sort((a, b) => {
            if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
            return b.createdAt - a.createdAt;
        });
        return records;
    }

    function find(id) {
        if (typeof id !== 'string' || !SCRIPT_ID_RE.test(id)) return null;
        const filePath = path.join(scriptsDir, `${id}.json`);
        if (!fs.existsSync(filePath)) return null;
        return readScriptFileResult(filePath).record;
    }

    function validateName(name, excludeId = null) {
        const trimmed = normalizeScriptName(name);
        const duplicate = list().some((record) =>
            !record.broken &&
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
        // 应用自身写入同步进监听基线，避免把手动编辑之外的保存当成外部改动再次刷新。
        noteSelfWrite(filePath);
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
        if (record.broken) throw new Error(`${SCRIPT_FILE_CORRUPTED_MESSAGE}，无法保存`);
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
        // 自动保存后：命令里引用到的临时图片正式移入脚本文件夹永久保存；未被引用的永久图片删除。
        promoteReferencedImages(id, next.commands);
        pruneUnreferencedImages(id, next.commands);
        return { ...next, filePath: record.filePath };
    }

    function remove(id) {
        const record = find(id);
        if (!record) throw new Error('脚本不存在');
        fs.unlinkSync(record.filePath);
        noteSelfDelete(record.filePath);
        // 删除脚本时一并删除该脚本 ID 对应的整个图片文件夹。
        deleteScriptImageFolder(record.id);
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

    // 单个脚本导出同样使用 zip（内含 <脚本ID>.json 与 <脚本ID>/*.png 图片）。
    function exportScriptToFile(id, filePath) {
        if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('导出路径无效');
        const record = find(id);
        if (!record) throw new Error('脚本不存在');
        exportScriptsToZip([record.id], filePath);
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
            if (record.broken) throw new Error(`${SCRIPT_FILE_CORRUPTED_MESSAGE}，无法导出`);
            records.push(record);
        }
        if (!records.length) throw new Error('未选择要导出的脚本');
        const entries = {};
        for (const record of records) {
            entries[`${record.id}.json`] = fflate.strToU8(
                JSON.stringify(buildExportDocument(record), null, 2)
            );
            // 单个脚本同样以 zip 导出；连同脚本图片文件夹（<脚本ID>/*.png）一起打包。
            const dir = scriptImageDir(record.id);
            if (dir && fs.existsSync(dir)) {
                for (const name of fs.readdirSync(dir)) {
                    if (!IMAGE_NAME_RE.test(name)) continue;
                    try {
                        entries[`${record.id}/${name}`] = new Uint8Array(fs.readFileSync(path.join(dir, name)));
                    } catch (err) {
                        console.error(`[custom-scripts] export image ${record.id}/${name} failed:`, err);
                    }
                }
            }
        }
        const zipped = fflate.zipSync(entries, { level: 6 });
        fs.writeFileSync(filePath, Buffer.from(zipped));
        return { filePath, count: records.length };
    }

    function normalizeIncomingImages(images) {
        if (!Array.isArray(images) || !images.length) return [];
        const out = [];
        const seen = new Set();
        let total = 0;
        for (const item of images) {
            if (!item || typeof item !== 'object') continue;
            const name = typeof item.name === 'string' ? item.name : '';
            if (!IMAGE_NAME_RE.test(name)) throw new Error(`图片文件名无效：${name || '（空）'}`);
            if (seen.has(name)) continue;
            const bytes = item.data instanceof Uint8Array ? item.data : null;
            if (!bytes) throw new Error(`图片数据无效：${name}`);
            if (bytes.byteLength > IMAGE_LIMITS.perFileBytes) throw new Error(`图片 ${name} 过大`);
            total += bytes.byteLength;
            if (total > IMAGE_LIMITS.totalBytes) throw new Error('脚本图片总大小超过上限');
            if (out.length + 1 > IMAGE_LIMITS.maxImages) throw new Error('脚本图片数量超过上限');
            seen.add(name);
            out.push({ name, data: bytes });
        }
        return out;
    }

    function parseExportDocument(raw, images) {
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
        let imageList = [];
        if (images && images.length) {
            try {
                imageList = normalizeIncomingImages(images);
            } catch (err) {
                throw new Error(err.message || '脚本图片格式错误');
            }
        }
        return {
            id: script.id,
            name,
            createdAt: Number.isFinite(script.createdAt) ? script.createdAt : now,
            updatedAt: Number.isFinite(script.updatedAt) ? script.updatedAt : now,
            settings,
            commands,
            images: imageList,
            // 是否带有图片清单：zip 导入（含空清单）覆盖时替换图片文件夹；旧单个 json 无清单时保留本地图片。
            hasImageManifest: images !== undefined && images !== null,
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
        // 旧版单个脚本导出文件（.json）不含图片，解析结果 hasImageManifest 为 false。
        return parseExportDocument(readJsonFile(filePath), undefined);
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
        let imageEntries = 0;
        let totalBytes = 0;
        let imageTotalBytes = 0;
        let limitError = null;
        let files;
        try {
            files = fflate.unzipSync(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), {
                filter(file) {
                    if (file.name.endsWith('/')) return false;
                    if (file.name.startsWith('__MACOSX/') || /(^|\/)\.[^/]+$/.test(file.name)) return false;
                    if (/\.DS_Store$/i.test(file.name)) return false;
                    const size = Number(file.originalSize) || 0;
                    if (/\.json$/i.test(file.name)) {
                        jsonEntries += 1;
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
                    }
                    // 图片条目：<脚本ID>/<图片名>.png
                    if (/\.png$/i.test(file.name)) {
                        const match = /^([^/]+)\/([^/]+\.png)$/i.exec(file.name);
                        if (!match) return false;
                        imageEntries += 1;
                        if (imageEntries > IMAGE_LIMITS.maxImages) {
                            limitError = '备份中的图片数量超过上限';
                            return false;
                        }
                        if (size > IMAGE_LIMITS.perFileBytes) {
                            limitError = '备份中存在过大的图片文件';
                            return false;
                        }
                        imageTotalBytes += size;
                        if (imageTotalBytes > IMAGE_LIMITS.totalBytes) {
                            limitError = '备份中的图片总大小超过上限';
                            return false;
                        }
                        return true;
                    }
                    return false;
                },
            });
        } catch (err) {
            throw new Error(`ZIP 解析失败：${err.message || err}`);
        }
        if (limitError) throw new Error(limitError);
        const names = Object.keys(files);
        const jsonNames = names.filter((name) => /\.json$/i.test(name));
        if (!jsonNames.length) throw new Error('备份中没有找到脚本文件');
        const imagesByScript = new Map();
        for (const entryName of names) {
            if (/\.json$/i.test(entryName)) continue;
            const match = /^([^/]+)\/([^/]+\.png)$/i.exec(entryName);
            if (!match) continue;
            const scriptId = match[1];
            const imageName = match[2];
            if (!SCRIPT_ID_RE.test(scriptId) || !IMAGE_NAME_RE.test(imageName)) continue;
            if (!imagesByScript.has(scriptId)) imagesByScript.set(scriptId, []);
            imagesByScript.get(scriptId).push({
                name: imageName,
                data: new Uint8Array(files[entryName]),
            });
        }
        const scripts = [];
        for (const entryName of jsonNames) {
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
            const script = (() => {
                try {
                    const id = parsed && parsed.script && parsed.script.id;
                    const images = typeof id === 'string' ? (imagesByScript.get(id) || []) : [];
                    return parseExportDocument(parsed, images);
                } catch (err) {
                    throw new Error(`备份中的 ${entryName}：${err.message}`);
                }
            })();
            scripts.push(script);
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
        // 每个新写入脚本的图片处理计划：replace 用导入包内图片清单替换文件夹；merge 仅补齐缺失图片（旧 json 兼容）。
        const imagePlan = new Map();
        const planFor = (targetId, source) => {
            const hasManifest = source.hasImageManifest === true;
            const images = Array.isArray(source.images) ? source.images : [];
            imagePlan.set(targetId, { replace: hasManifest, images });
        };
        for (const script of incoming) {
            const nameKey = script.name.trim().toLowerCase();
            if (decision === 'overwrite') {
                const sameId = finalById.get(script.id) || null;
                const sameName = finalByName.get(nameKey) || null;
                if (!sameId && !sameName) {
                    attach({ ...script });
                    planFor(script.id, script);
                    continue;
                }
                overwritten += 1;
                if (sameId) detach(sameId);
                // 同 ID 与同名可能是两条不同的本地脚本：覆盖时一并替换，确保同名唯一。
                const remainingSameName = finalByName.get(nameKey);
                if (remainingSameName && remainingSameName.id !== script.id) detach(remainingSameName);
                attach({ ...script });
                planFor(script.id, script);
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
                planFor(id, script);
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
            const plan = imagePlan.get(id);
            // zip 备份带图片清单时，即使脚本内容与本地完全一致也要按清单重写图片目录（覆盖场景）。
            const replaceImages = !!(plan && plan.replace);
            if (!original || comparable(original) !== comparable(record) || replaceImages) {
                writes.push(record);
            }
        }
        for (const [id, record] of originalById) {
            if (!finalById.has(id)) deletes.push(record);
        }

        // 写入前快照受影响文件与图片文件夹；任一写入/删除失败时恢复原状。
        const snapshots = new Map();
        const affectedIds = new Set([...writes.map((record) => record.id), ...deletes.map((record) => record.id)]);
        for (const id of affectedIds) {
            const filePath = path.join(scriptsDir, `${id}.json`);
            let content = null;
            if (fs.existsSync(filePath)) {
                try {
                    content = fs.readFileSync(filePath);
                } catch (err) {
                    throw new Error(`无法读取本地脚本 ${id}：${err.message}`);
                }
            }
            snapshots.set(id, {
                filePath,
                content,
                images: snapshotImageFolder(id),
                record: originalById.get(id) || writes.find((item) => item.id === id) || null,
            });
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
            for (const record of writes) {
                const plan = imagePlan.get(record.id);
                if (!plan) continue;
                const dir = scriptImageDir(record.id);
                if (!dir) continue;
                if (plan.replace) {
                    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
                    if (plan.images.length) {
                        fs.mkdirSync(dir, { recursive: true });
                        for (const image of plan.images) {
                            fs.writeFileSync(path.join(dir, image.name), image.data);
                        }
                    }
                } else if (plan.images.length) {
                    fs.mkdirSync(dir, { recursive: true });
                    for (const image of plan.images) {
                        const target = path.join(dir, image.name);
                        if (!fs.existsSync(target)) fs.writeFileSync(target, image.data);
                    }
                }
            }
            for (const record of deletes) {
                const filePath = path.join(scriptsDir, `${record.id}.json`);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                    noteSelfDelete(filePath);
                }
                deleteScriptImageFolder(record.id);
            }
        } catch (err) {
            for (const [id, snapshot] of snapshots) {
                try {
                    if (snapshot.content === null) {
                        if (fs.existsSync(snapshot.filePath)) fs.unlinkSync(snapshot.filePath);
                    } else {
                        fs.writeFileSync(snapshot.filePath, snapshot.content);
                    }
                    restoreImageFolder(id, snapshot.images);
                } catch (rollbackErr) {
                    console.error(`[custom-scripts] import rollback failed ${snapshot.filePath}:`, rollbackErr);
                }
            }
            resetWatchSnapshot();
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
        startWatch,
        stopWatch,
        watchCheckNow,
        resetWatchSnapshot,
        exportScriptToFile,
        exportScriptsToZip,
        prepareImport,
        commitImport,
        // 图片对象管理：临时图片目录、脚本图片文件夹与引用收集（取色窗口/执行器/CLI 共用）。
        allocateTempImagePath,
        cleanupTempImages,
        listScriptImages,
        listImagesForEditor,
        resolveImagePath,
        readImageForPreview,
        collectImageRefs,
        scriptImageDir,
        DEFAULT_SETTINGS,
    };
}

module.exports = { createCustomScripts, SCRIPT_FILE_CORRUPTED_MESSAGE };
