// 自定义脚本的离线静态校验器（CLI / Skill 使用）。
// 以 commandCatalog.generated.json 为字段依据，检查导出文件或原始脚本记录的
// 结构、命令类型、可见字段、必填项、类型/范围与常见语义约束。
// 不依赖 Electron 窗口/目录，不会修改任何脚本。

const schema = require('./commandCatalog.generated.json');
const { parseImageValue } = require('./imageObject');

const COMMAND_MAP = new Map();
for (const group of schema.groups || []) {
    for (const command of group.commands || []) COMMAND_MAP.set(command.type, { ...command, group: group.key });
}
const COMMAND_TYPES = new Set(schema.commandTypes || []);
const NESTED_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands'];
const CONDITION_TYPES = new Set(['if', 'ifElse', 'while']);
const MAX_CONDITION_DEPTH = 32;
const SCRIPT_ID_RE = /^[A-Za-z0-9_-]+$/;
const SCRIPT_NAME_RE = /^[\u4e00-\u9fffA-Za-z0-9 _-]+$/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const VAR_NAME_RE = /^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$/;
const MAX_SCRIPT_NAME_LEN = 32;

// 这些字段在 catalog 中标记为必填，但运行期有兼容缺省/默认值，不因缺失报错。
const OPTIONAL_REQUIRED = new Set([
    'wait.durationMs',
    'while.loopWaitMinMs', 'while.loopWaitMaxMs',
    'for.loopWaitMinMs', 'for.loopWaitMaxMs',
    'if.tolerance', 'ifElse.tolerance', 'while.tolerance',
    'if.imageThreshold', 'ifElse.imageThreshold', 'while.imageThreshold',
    // 图片来源缺省时运行期按固定值（literal）处理，兼容旧脚本。
    'findImageLocation.imageSource', 'findRelativeImageLocation.imageSource',
    'if.leftImageSource', 'if.rightImageSource',
    'ifElse.leftImageSource', 'ifElse.rightImageSource',
    'while.leftImageSource', 'while.rightImageSource',
    'setVariable.imageSource', 'setParam.imageSource', 'return.imageSource',
    'switch.expressionImageSource',
]);

function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isEmptyValue(value) {
    return value === undefined || value === null || value === '';
}

// 可见条件（visibleWhenAll）：每项是 { key, value } / { key, in:[...] } / { key, not:[...] } 的组合。
// 生成 JSON 时数组里的 undefined 会变成 null（表示“字段缺省”，如 coordSource 默认 literal），
// 这里还原成 undefined 再比较，避免默认坐标来源时漏检必填字段。
function conditionValue(list) {
    return (Array.isArray(list) ? list : []).map((item) => (item === null ? undefined : item));
}

function fieldVisible(field, params) {
    if (!Array.isArray(field.visibleWhenAll) || !field.visibleWhenAll.length) return true;
    return field.visibleWhenAll.every((cond) => {
        if (!cond || typeof cond !== 'object' || !cond.key) return true;
        const value = params[cond.key];
        if (Object.prototype.hasOwnProperty.call(cond, 'value') && value !== cond.value) return false;
        if (Array.isArray(cond.in) && !conditionValue(cond.in).includes(value)) return false;
        if (Array.isArray(cond.not) && conditionValue(cond.not).includes(value)) return false;
        return true;
    });
}

function valueMatchesType(field, value) {
    if (field.type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n)) return `必须是数字`;
        if (field.precision === 0 && !Number.isInteger(n)) return `必须是整数`;
        if (field.min !== undefined && n < field.min) return `不能小于 ${field.min}`;
        if (field.max !== undefined && n > field.max) return `不能大于 ${field.max}`;
        return null;
    }
    if (field.type === 'key') {
        const n = Number(value);
        if (!Number.isInteger(n) || n <= 0) return '必须是按键码（正整数）';
        return null;
    }
    if (field.type === 'mouseButton') {
        const n = Number(value);
        if (![1, 2, 3].includes(n)) return '必须是 1（左键）、2（右键）或 3（中键）';
        return null;
    }
    if (field.type === 'select') {
        if (Array.isArray(field.options) && field.options.length) {
            const allowed = field.options.map((opt) => opt.value);
            if (!allowed.includes(value)) return `必须是以下值之一：${allowed.join(' / ')}`;
        }
        return null;
    }
    if (field.type === 'variable') {
        if (typeof value !== 'string' || !VAR_NAME_RE.test(value)) {
            return '变量名只能包含字母（含中文）、数字和下划线，且不能以数字开头';
        }
        if (field.pattern && typeof value === 'string' && !(new RegExp(field.pattern).test(value))) {
            return field.patternMessage || '格式不符合要求';
        }
        return null;
    }
    if (field.regionObject) {
        let region;
        try {
            region = typeof value === 'string' ? JSON.parse(value) : value;
        } catch (_) {
            return '区域对象必须是合法 JSON：{"x1": 整数, "y1": 整数, "x2": 整数, "y2": 整数}';
        }
        if (!isPlainObject(region) || !['x1', 'y1', 'x2', 'y2'].every((key) => Number.isInteger(region[key]))) {
            return '区域对象必须包含整数 x1、y1、x2、y2';
        }
        return null;
    }
    if (field.type === 'text' || field.type === 'textarea' || field.type === 'programSelect') {
        if (typeof value !== 'string' && typeof value !== 'number') return '必须是字符串';
        return null;
    }
    if (field.type === 'scriptSelect' || field.type === 'windowSelect') {
        if (typeof value !== 'string' || !value.trim()) return '必须是非空字符串';
        return null;
    }
    if (field.type === 'image') {
        if (!parseImageValue(value, { allowLegacy: true }).ok) {
            return '必须是图片对象，如 {"imgName":"img_xxx.png"}';
        }
        return null;
    }
    return null;
}

function validateFields(fields, params, fieldPathPrefix, type, errors) {
    for (const field of fields || []) {
        if (!fieldVisible(field, params)) continue;
        const value = params[field.key];
        if (isEmptyValue(value)) {
            if (field.required && !OPTIONAL_REQUIRED.has(`${type}.${field.key}`)) {
                errors.push({ path: `${fieldPathPrefix}.${field.key}`, message: `缺少必填字段（${field.label}）` });
            }
            continue;
        }
        // number 字段允许 0 与字符串数字？GUI 保存的是数字；这里严格允许 number 或可转数字的字符串但提示。
        const problem = valueMatchesType(field, value);
        if (problem) errors.push({ path: `${fieldPathPrefix}.${field.key}`, message: problem });
    }
}

function validateToleranceValue(params, paramsPath, errors) {
    const tolerance = params.tolerance;
    if (tolerance !== undefined && tolerance !== null && tolerance !== '') {
        const n = Number(tolerance);
        if (!Number.isInteger(n) || n < 0 || n > 255) {
            errors.push({ path: `${paramsPath}.tolerance`, message: '颜色相似容差必须是 0 到 255 的整数' });
        }
    }
    if (params.operator === 'imageSimilar' || params.operator === 'imageNotSimilar') {
        const threshold = params.imageThreshold;
        if (threshold !== undefined && threshold !== null && threshold !== '') {
            const n = Number(threshold);
            if (!Number.isInteger(n) || n < 0 || n > 100) {
                errors.push({ path: `${paramsPath}.imageThreshold`, message: '图片相似阈值必须是 0 到 100 的整数' });
            }
        }
    }
    if (['imageEquals', 'imageNotEquals', 'imageSimilar', 'imageNotSimilar'].includes(params.operator)) {
        // 图片条件左右值与其它比较方式相同（固定值/即时命令/变量/上一条结果）；固定值须是图片对象（兼容旧纯文件名）。
        for (const side of ['left', 'right']) {
            const source = params[`${side}Source`] || 'literal';
            if (source !== 'literal') continue;
            const value = params[`${side}Literal`];
            if (typeof value === 'string' && value.trim() && !parseImageValue(value, { allowLegacy: true }).ok) {
                errors.push({ path: `${paramsPath}.${side}Literal`, message: '图片条件的固定值必须是图片对象，如 {"imgName":"img_xxx.png"}' });
            }
        }
    }
}

// 组合条件表达式树（params.condition）：条件组 { logic: 'and' | 'or', items: [...] }，
// 条件叶子仍使用旧版扁平字段（leftSource/operator/right* 等，字段定义带 column 标记）。
function validateConditionNode(node, nodePath, type, leafFields, errors, depth = 0) {
    if (depth > MAX_CONDITION_DEPTH) {
        errors.push({ path: nodePath, message: `条件嵌套层级过深（最多 ${MAX_CONDITION_DEPTH} 层）` });
        return;
    }
    if (!isPlainObject(node)) {
        errors.push({ path: nodePath, message: '条件节点必须是对象' });
        return;
    }
    const isGroup = Object.prototype.hasOwnProperty.call(node, 'items')
        || Object.prototype.hasOwnProperty.call(node, 'logic');
    if (isGroup) {
        if (node.logic !== 'and' && node.logic !== 'or') {
            errors.push({ path: `${nodePath}.logic`, message: '条件组的 logic 必须是 and 或 or' });
        }
        if (!Array.isArray(node.items) || node.items.length === 0) {
            errors.push({ path: `${nodePath}.items`, message: '条件组至少需要包含一个条件' });
            return;
        }
        node.items.forEach((item, index) => {
            validateConditionNode(item, `${nodePath}.items[${index}]`, type, leafFields, errors, depth + 1);
        });
        return;
    }
    validateFields(leafFields, node, nodePath, type, errors);
    validateToleranceValue(node, nodePath, errors);
}

function validateCommand(command, path, errors, warnings) {
    if (!isPlainObject(command)) {
        errors.push({ path, message: '命令必须是对象' });
        return;
    }
    const type = command.type;
    if (typeof type !== 'string' || !COMMAND_TYPES.has(type)) {
        errors.push({ path: `${path}.type`, message: `未知命令类型：${String(type)}` });
        return;
    }
    if (command.id !== undefined && (typeof command.id !== 'string' || !SCRIPT_ID_RE.test(command.id))) {
        errors.push({ path: `${path}.id`, message: '命令 id 只能包含字母、数字、下划线和短横线' });
    }
    if (command.disabled !== undefined && typeof command.disabled !== 'boolean') {
        errors.push({ path: `${path}.disabled`, message: 'disabled 必须是布尔值（true 表示禁用该命令）' });
    }
    if (command.params !== undefined && !isPlainObject(command.params)) {
        errors.push({ path: `${path}.params`, message: 'params 必须是对象' });
        return;
    }
    const params = isPlainObject(command.params) ? command.params : {};
    if (command.path) warnings.push({ path: `${path}.params`, message: '存在未知字段 path（旧编辑器遗留，运行时会忽略）' });
    const definition = COMMAND_MAP.get(type);

    // 未知参数字段（callScript 的 args、switch 的 cases 与组合条件的 condition 为结构字段，单独检查）。
    const knownKeys = new Set((definition.fields || []).map((field) => field.key));
    if (type === 'callScript') knownKeys.add('args');
    if (CONDITION_TYPES.has(type)) knownKeys.add('condition');
    for (const key of Object.keys(params)) {
        if (!knownKeys.has(key) && key !== 'durationMs') {
            warnings.push({ path: `${path}.params.${key}`, message: `命令 ${type} 不认识字段 ${key}，可能拼写错误或被忽略` });
        }
    }

    // if / ifElse / while 支持两种条件写法：
    // - 旧版：params 顶层直接放 leftSource/operator/right* 扁平字段（兼容旧脚本与旧导出文件）；
    // - 新版：params.condition 为 AND/OR 组合条件树，叶子仍是同名字段。
    const hasConditionTree = CONDITION_TYPES.has(type) && params.condition !== undefined;
    const allRootFields = definition.fields || [];
    const rootFields = hasConditionTree
        ? allRootFields.filter((field) => !field.column)
        : allRootFields;
    validateFields(rootFields, params, `${path}.params`, type, errors);
    if (hasConditionTree) {
        const leafFields = allRootFields.filter((field) => field.column);
        validateConditionNode(params.condition, `${path}.params.condition`, type, leafFields, errors);
        const legacyKeys = Object.keys(params).filter((key) => leafFields.some((field) => field.key === key));
        if (legacyKeys.length) {
            warnings.push({ path: `${path}.params`, message: `同时存在新版 condition 与旧版扁平条件字段（${legacyKeys.join('、')}），运行时以 condition 为准` });
        }
    }

    // 通用语义检查。
    const num = (key) => {
        const n = Number(params[key]);
        return params[key] === undefined || params[key] === null || params[key] === '' || !Number.isFinite(n) ? null : n;
    };
    if (type === 'wait') {
        const hasLegacy = params.durationMs !== undefined && params.minMs === undefined && params.maxMs === undefined;
        if (hasLegacy) {
            warnings.push({ path: `${path}.params.durationMs`, message: '旧版 wait 的 durationMs 字段保存时会自动迁移为 minMs/maxMs' });
        } else {
            const min = num('minMs');
            const max = num('maxMs');
            if (min !== null && max !== null && min > max) {
                errors.push({ path: `${path}.params`, message: '最小等待时间不能大于最大等待时间' });
            }
        }
    }
    if (type === 'randomNumber') {
        const min = num('minValue');
        const max = num('maxValue');
        if (min !== null && max !== null && min > max) {
            errors.push({ path: `${path}.params`, message: '随机数最小值不能大于最大值' });
        }
    }
    if (type === 'setMouseMovementDelay') {
        const min = num('mind');
        const max = num('maxd');
        if (min !== null && min < 4) errors.push({ path: `${path}.params.mind`, message: '鼠标移动最小延迟不能小于 4ms' });
        if (max !== null && max < 4) errors.push({ path: `${path}.params.maxd`, message: '鼠标移动最大延迟不能小于 4ms' });
        if (min !== null && max !== null && min > max) {
            errors.push({ path: `${path}.params`, message: '最小延迟不能大于最大延迟' });
        }
    }
    for (const pair of [['setKeyDelay', '按键延迟'], ['setInputStringInterval', '输入字符串间隔'], ['setMouseButtonDelay', '鼠标按键延迟']]) {
        if (type === pair[0]) {
            const min = num('mind');
            const max = num('maxd');
            if (min !== null && max !== null && min > max) {
                errors.push({ path: `${path}.params`, message: `${pair[1]}的最小值不能大于最大值` });
            }
        }
    }
    if (type === 'for') {
        const step = num('step');
        if (step !== null && step === 0) errors.push({ path: `${path}.params.step`, message: '循环步长不能为 0' });
        const name = params.name;
        if (typeof name === 'string' && name === 'lastResult') {
            errors.push({ path: `${path}.params.name`, message: 'lastResult 是内置名称，不能作为循环变量名' });
        }
    }
    if (type === 'while' || type === 'for') {
        const min = num('loopWaitMinMs');
        const max = num('loopWaitMaxMs');
        if (min !== null && max !== null && min > max) {
            errors.push({ path: `${path}.params`, message: '每轮循环最小等待时间不能大于最大等待时间' });
        }
        if (min !== null && min < 0) errors.push({ path: `${path}.params.loopWaitMinMs`, message: '每轮循环等待时间不能为负数' });
        if (max !== null && max < 0) errors.push({ path: `${path}.params.loopWaitMaxMs`, message: '每轮循环等待时间不能为负数' });
    }
    if (CONDITION_TYPES.has(type) && !hasConditionTree) {
        validateToleranceValue(params, `${path}.params`, errors);
    }
    if (type === 'setMouseOvershoot') {
        const min = num('minPx');
        const max = num('maxPx');
        if (min !== null && max !== null && min > max) {
            errors.push({ path: `${path}.params`, message: '过冲最小像素不能大于最大像素' });
        }
    }
    if (type === 'setMouseJitter') {
        const radius = num('radius');
        if (radius !== null && radius < 0) errors.push({ path: `${path}.params.radius`, message: '落点偏移半径不能为负数' });
    }
    if (type === 'setRandomLongRest') {
        for (const [minKey, maxKey, label] of [
            ['restMinMinutes', 'restMaxMinutes', '休息时长'],
            ['timeMinMinutes', 'timeMaxMinutes', '按时间触发的间隔'],
            ['commandMin', 'commandMax', '按命令数触发的间隔'],
        ]) {
            const min = num(minKey);
            const max = num(maxKey);
            if (min !== null && min < 0) errors.push({ path: `${path}.params.${minKey}`, message: `${label}不能为负数` });
            if (min !== null && max !== null && min > max) errors.push({ path: `${path}.params`, message: `${label}的最小值不能大于最大值` });
        }
    }
    if (type === 'callScript') {
        if (params.args !== undefined) {
            if (!Array.isArray(params.args)) {
                errors.push({ path: `${path}.params.args`, message: 'args 必须是数组' });
            } else {
                params.args.forEach((arg, index) => {
                    const ap = `${path}.params.args[${index}]`;
                    if (!isPlainObject(arg)) {
                        errors.push({ path: ap, message: '参数必须是对象' });
                        return;
                    }
                    if (typeof arg.name !== 'string' || !VAR_NAME_RE.test(arg.name) || arg.name === 'lastResult') {
                        errors.push({ path: `${ap}.name`, message: '参数名不合法' });
                    }
                    if (!['unset', 'literal', 'variable', 'lastResult'].includes(arg.source)) {
                        errors.push({ path: `${ap}.source`, message: 'source 必须是 unset / literal / variable / lastResult' });
                    }
                    if (arg.source === 'variable' && (typeof arg.variable !== 'string' || !VAR_NAME_RE.test(arg.variable))) {
                        errors.push({ path: `${ap}.variable`, message: '变量名不合法' });
                    }
                });
            }
        }
    }
    if (type === 'setVariable') {
        const name = params.name;
        if (typeof name === 'string' && name === 'lastResult' && !isEmptyValue(name)) {
            errors.push({ path: `${path}.params.name`, message: 'lastResult 是内置名称，不能作为变量名' });
        }
    }
    if (type === 'setBaseCoord' || type === 'moveMouseTo' || type === 'getPixelColor' || type === 'getRelativePixelColor') {
        // 坐标对象/变量字段的格式在运行期校验；这里只做 JSON 提示性检查，不影响通过与否。
        if (params.coordSource === 'object' && typeof params.coordObject === 'string') {
            try {
                const obj = JSON.parse(params.coordObject);
                if (!Number.isInteger(obj.x) || !Number.isInteger(obj.y)) {
                    errors.push({ path: `${path}.params.coordObject`, message: '坐标对象必须包含整数 x、y' });
                }
            } catch (_) {
                errors.push({ path: `${path}.params.coordObject`, message: '坐标对象必须是合法的 JSON：{"x": 整数, "y": 整数}' });
            }
        }
    }

    // 嵌套命令块。
    for (const field of NESTED_FIELDS) {
        if (command[field] !== undefined) {
            if (!Array.isArray(command[field])) {
                errors.push({ path: `${path}.${field}`, message: `${field} 必须是命令数组` });
            } else {
                command[field].forEach((child, index) => validateCommand(child, `${path}.${field}[${index}]`, errors, warnings));
            }
        }
    }
    if (type === 'switch') {
        if (command.cases !== undefined) {
            if (!Array.isArray(command.cases)) {
                errors.push({ path: `${path}.cases`, message: 'cases 必须是数组' });
            } else {
                command.cases.forEach((item, index) => {
                    const cp = `${path}.cases[${index}]`;
                    if (!isPlainObject(item)) {
                        errors.push({ path: cp, message: 'case 必须是 { value, commands } 对象' });
                        return;
                    }
                    if (typeof item.value !== 'string' && typeof item.value !== 'number') {
                        errors.push({ path: `${cp}.value`, message: 'case value 必须是字符串或数字' });
                    }
                    if (!Array.isArray(item.commands)) {
                        errors.push({ path: `${cp}.commands`, message: 'case commands 必须是数组' });
                    } else {
                        item.commands.forEach((child, ci) => validateCommand(child, `${cp}.commands[${ci}]`, errors, warnings));
                    }
                });
            }
        }
    }
}

function validateSettings(raw, errors, warnings, pathPrefix = 'settings') {
    if (raw === undefined) return { scriptType: 'normal', loopCount: 1, delayMs: 3000, intervalMs: 3000 };
    if (!isPlainObject(raw)) {
        errors.push({ path: pathPrefix, message: 'settings 必须是对象' });
        return null;
    }
    const scriptType = raw.scriptType === undefined ? 'normal' : raw.scriptType;
    if (scriptType !== 'normal' && scriptType !== 'function') {
        errors.push({ path: `${pathPrefix}.scriptType`, message: 'scriptType 必须是 normal 或 function' });
    }
    const check = (key, { integer = false, min = 0 } = {}) => {
        if (raw[key] === undefined) return undefined;
        const value = raw[key];
        const number = Number(value);
        if (!Number.isFinite(number) || (integer && !Number.isInteger(number)) || number < min) {
            errors.push({ path: `${pathPrefix}.${key}`, message: `${key} 必须是不小于 ${min} 的${integer ? '整数' : '数字'}` });
            return undefined;
        }
        return number;
    };
    const loopCount = check('loopCount', { integer: true });
    const delayMs = check('delayMs');
    const intervalMs = check('intervalMs');
    if (scriptType === 'function') {
        for (const [key, expected, actual] of [['loopCount', 1, loopCount], ['delayMs', 0, delayMs], ['intervalMs', 0, intervalMs]]) {
            if (actual !== undefined && actual !== expected) {
                warnings.push({ path: `${pathPrefix}.${key}`, message: `函数脚本运行时会强制 ${key}=${expected}（当前填写 ${actual}）` });
            }
        }
    }
    return {
        scriptType,
        loopCount: loopCount === undefined ? 1 : loopCount,
        delayMs: delayMs === undefined ? 3000 : delayMs,
        intervalMs: intervalMs === undefined ? 3000 : intervalMs,
    };
}

// 接受 EasyKM 导出文档（{format:'easykm-script',version:1,script:{...}}）或原始脚本记录（{name,settings,commands,...}）。
// 返回 { kind: 'export'|'record', script: {...} } 或抛出带可读原因的错误。
function unwrapScriptDocument(raw) {
    if (!isPlainObject(raw)) throw new Error('脚本内容必须是 JSON 对象');
    if (raw.format !== undefined) {
        if (raw.format !== 'easykm-script') throw new Error('不是 EasyKM 导出的脚本文件（format 应为 easykm-script）');
        if (raw.version !== 1) throw new Error(`不支持的脚本导出格式版本：${raw.version}`);
        if (!isPlainObject(raw.script)) throw new Error('导出文件缺少 script 对象');
        return { kind: 'export', script: raw.script };
    }
    return { kind: 'record', script: raw };
}

function validateScript(raw, options = {}) {
    const errors = [];
    const warnings = [];
    let unwrapped;
    try {
        unwrapped = unwrapScriptDocument(raw);
    } catch (err) {
        return { ok: false, errors: [{ path: '$', message: err.message }], warnings, summary: null };
    }
    const script = unwrapped.script;
    const isRecord = unwrapped.kind === 'record';

    if (isRecord) {
        if (script.id !== undefined) {
            if (typeof script.id !== 'string' || !SCRIPT_ID_RE.test(script.id)) {
                errors.push({ path: '$.id', message: '脚本 id 只能包含字母、数字、下划线和短横线' });
            }
        } else if (!options.allowMissingId) {
            warnings.push({ path: '$.id', message: '草稿文件未提供 id；导入时需补全，或使用 script create/update 由 EasyKM 分配/保留 id' });
        }
    }

    if (typeof script.name !== 'string') {
        errors.push({ path: '$.script.name', message: 'name 必须是字符串' });
    } else {
        const name = script.name.trim();
        if (!name) errors.push({ path: '$.script.name', message: 'name 不能为空' });
        else if ([...name].length > MAX_SCRIPT_NAME_LEN) errors.push({ path: '$.script.name', message: `name 不能超过 ${MAX_SCRIPT_NAME_LEN} 个字符` });
        else if (!SCRIPT_NAME_RE.test(name)) errors.push({ path: '$.script.name', message: 'name 只能包含中文、字母、数字、空格、下划线和短横线' });
        else if (WINDOWS_RESERVED.test(name)) errors.push({ path: '$.script.name', message: 'name 不能使用 Windows 保留名称' });
    }
    const settings = validateSettings(script.settings, errors, warnings, '$.script.settings');
    if (!Array.isArray(script.commands)) {
        errors.push({ path: '$.script.commands', message: 'commands 必须是数组' });
    } else {
        if (!script.commands.length) warnings.push({ path: '$.script.commands', message: '脚本没有命令，不能启动' });
        script.commands.forEach((command, index) => validateCommand(command, `$.script.commands[${index}]`, errors, warnings));
    }
    if (isRecord) {
        if (script.createdAt !== undefined && !Number.isFinite(Number(script.createdAt))) {
            errors.push({ path: '$.createdAt', message: 'createdAt 必须是数字时间戳' });
        }
        if (script.updatedAt !== undefined && !Number.isFinite(Number(script.updatedAt))) {
            errors.push({ path: '$.updatedAt', message: 'updatedAt 必须是数字时间戳' });
        }
    }

    const typeCounts = {};
    let commandCount = 0;
    const countCommands = (list) => {
        if (!Array.isArray(list)) return;
        for (const c of list) {
            if (!isPlainObject(c)) continue;
            commandCount += 1;
            typeCounts[c.type] = (typeCounts[c.type] || 0) + 1;
            if (c.type === 'switch' && Array.isArray(c.cases)) {
                for (const item of c.cases) countCommands(item && item.commands);
            }
            for (const field of NESTED_FIELDS) {
                if (Array.isArray(c[field])) countCommands(c[field]);
            }
        }
    };
    countCommands(script.commands);

    return {
        ok: errors.length === 0,
        errors,
        warnings,
        summary: {
            kind: unwrapped.kind,
            name: typeof script.name === 'string' ? script.name : '',
            id: typeof script.id === 'string' ? script.id : null,
            settings,
            commandCount,
            typeCounts,
        },
    };
}

module.exports = {
    validateScript,
    unwrapScriptDocument,
    COMMAND_TYPES,
    COMMAND_MAP,
    DEFAULT_SCHEMA: schema,
};
