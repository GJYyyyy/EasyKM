// 从渲染层命令目录生成主进程可读取的 schema JSON 与 Skill 参考文档。
// 用法：node scripts/export-command-schema.mjs
// 说明：commandCatalog.js 只依赖纯函数 keyboard.js，且没有 Vite 别名；
//       这里把两份源码临时复制成 .mjs 后由 Node 动态导入，避免引入额外构建依赖。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const catalogSrc = path.join(root, 'src', 'renderer', 'functions', 'commandCatalog.js');
const keyboardSrc = path.join(root, 'src', 'renderer', 'functions', 'keyboard.js');
const imageObjectSrc = path.join(root, 'src', 'renderer', 'functions', 'imageObject.js');
const outJson = path.join(root, 'src', 'main', 'commandCatalog.generated.json');
const outMd = path.join(root, 'skills', 'easykm', 'references', 'commands.md');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'easykm-catalog-'));
try {
    fs.copyFileSync(keyboardSrc, path.join(tmpDir, 'keyboard.mjs'));
    const imageObjectText = fs.readFileSync(imageObjectSrc, 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'imageObject.mjs'), imageObjectText, 'utf8');
    const catalogText = fs.readFileSync(catalogSrc, 'utf8')
        .replace(/from\s+['"]\.\/keyboard['"]/, "from './keyboard.mjs'")
        .replace(/from\s+['"]\.\/imageObject['"]/, "from './imageObject.mjs'");
    fs.writeFileSync(path.join(tmpDir, 'catalog.mjs'), catalogText, 'utf8');

    const mod = await import(pathToFileURL(path.join(tmpDir, 'catalog.mjs')).href + `?t=${Date.now()}`);
    const groups = JSON.parse(JSON.stringify(mod.COMMAND_GROUPS));

    // 命令目录里「移动鼠标」「取点取色」各只有一个插入入口，但实际保存的命令类型还有
    // 变体（相对基点移动、相对鼠标移动、相对取点颜色）。它们共用字段定义，需展开进
    // schema，否则离线校验会误报“未知命令类型”。
    const variantLabels = {};
    for (const opt of [
        ...(mod.MOUSE_MOVE_MODE_OPTIONS || []),
        ...(mod.PIXEL_COLOR_MODE_OPTIONS || []),
        ...(mod.REGION_IMAGE_MODE_OPTIONS || []),
        ...(mod.OCR_MODE_OPTIONS || []),
        ...(mod.FIND_IMAGE_MODE_OPTIONS || []),
    ]) {
        if (opt && opt.value) variantLabels[opt.value] = opt.label;
    }
    const variantChildren = {
        moveMouseTo: ['moveMouseRelativeToBase', 'moveMouseRelative'],
        getPixelColor: ['getRelativePixelColor'],
        getRegionImage: ['getRelativeRegionImage'],
        ocrText: ['ocrRelativeText'],
        findImageLocation: ['findRelativeImageLocation'],
    };
    for (const group of groups) {
        const expanded = [];
        for (const command of group.commands || []) {
            expanded.push(command);
            for (const type of variantChildren[command.type] || []) {
                const definition = mod.getCommandDefinition(type);
                if (!definition) continue;
                expanded.push({
                    type,
                    label: variantLabels[type] || definition.label,
                    fields: JSON.parse(JSON.stringify(definition.fields || [])),
                    variantOf: command.type,
                });
            }
        }
        group.commands = expanded;
    }

    const types = [];
    for (const group of groups) {
        for (const command of group.commands || []) {
            if (!types.includes(command.type)) types.push(command.type);
        }
    }
    const defaults = {};
    for (const type of types) defaults[type] = JSON.parse(JSON.stringify(mod.defaultParams(type)));
    verifyQueryCommands(mod, types);
    const schema = {
        format: 1,
        groups,
        commandTypes: types,
        defaults,
        conditionQueryTypes: [...mod.QUERY_COMMAND_OPTIONS].map((o) => o.value),
        valueOnlyQueryTypes: [...mod.VALUE_ONLY_QUERY_OPTIONS].map((o) => o.value),
        queryCommandParamKeys: JSON.parse(JSON.stringify(mod.QUERY_COMMAND_PARAM_KEYS)),
        branchTypes: [...mod.BRANCH_COMMAND_TYPES],
        mouseMoveTypes: [...mod.MOUSE_MOVE_TYPES],
        pixelColorTypes: [...mod.PIXEL_COLOR_TYPES],
        regionImageTypes: [...(mod.REGION_IMAGE_TYPES || [])],
        ocrTypes: [...(mod.OCR_TYPES || [])],
        findImageTypes: [...(mod.FIND_IMAGE_TYPES || [])],
        imageConditionOperators: [...(mod.IMAGE_CONDITION_OPERATORS || [])],
    };
    fs.mkdirSync(path.dirname(outJson), { recursive: true });
    fs.writeFileSync(outJson, JSON.stringify(schema, null, 2) + '\n', 'utf8');
    fs.mkdirSync(path.dirname(outMd), { recursive: true });
    fs.writeFileSync(outMd, renderMarkdown(schema), 'utf8');
    console.log(`[catalog] ${types.length} command types -> ${path.relative(root, outJson)}`);
    console.log(`[catalog] reference -> ${path.relative(root, outMd)}`);
} finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}

// 即时查询命令一致性校验：条件、设置变量/参数/返回、执行器白名单与参数转发、摘要必须同步。
// 新增查询命令时漏登记任何一处都会在此报错，避免再次出现「某个查询命令在下拉里缺失」。
function verifyQueryCommands(mod, types) {
    const opts = mod.QUERY_COMMAND_OPTIONS || [];
    const extras = mod.VALUE_ONLY_QUERY_OPTIONS || [];
    const paramKeys = mod.QUERY_COMMAND_PARAM_KEYS || {};
    const values = [...opts, ...extras].map((o) => o.value);
    const dup = values.filter((v, i) => values.indexOf(v) !== i);
    if (dup.length) throw new Error(`[catalog] 即时查询命令重复登记: ${dup.join(', ')}`);
    const missingInCatalog = values.filter((v) => !types.includes(v));
    if (missingInCatalog.length) throw new Error(`[catalog] 即时查询命令未在命令目录登记: ${missingInCatalog.join(', ')}`);
    const missingParamKeys = values.filter((v) => !Object.prototype.hasOwnProperty.call(paramKeys, v));
    if (missingParamKeys.length) throw new Error(`[catalog] QUERY_COMMAND_PARAM_KEYS 缺少: ${missingParamKeys.join(', ')}`);
    const extraParamKeys = Object.keys(paramKeys).filter((v) => !values.includes(v));
    if (extraParamKeys.length) throw new Error(`[catalog] QUERY_COMMAND_PARAM_KEYS 含未登记命令: ${extraParamKeys.join(', ')}`);
    for (const opt of opts) {
        const segs = mod.commandSummarySegments({ type: opt.value, params: {} });
        if (!segs.length || segs[0].text === opt.value) {
            throw new Error(`[catalog] 即时查询命令 ${opt.value} 缺少 queryCommandSegments 摘要分支`);
        }
    }
    const fieldOptions = (def, key) => ((def?.fields || []).find((f) => f.key === key)?.options || []).map((o) => o.value);
    const condVals = fieldOptions(mod.getCommandDefinition('if'), 'leftCommand');
    const varVals = fieldOptions(mod.getCommandDefinition('setVariable'), 'command');
    const expectedCond = opts.map((o) => o.value);
    const expectedVar = [...expectedCond, ...extras.map((o) => o.value)];
    if (JSON.stringify(condVals) !== JSON.stringify(expectedCond)) {
        throw new Error('[catalog] 条件即时查询字段未与 QUERY_COMMAND_OPTIONS 同步');
    }
    if (JSON.stringify(varVals) !== JSON.stringify(expectedVar)) {
        throw new Error('[catalog] 设置变量即时查询字段未与 QUERY_COMMAND_OPTIONS / VALUE_ONLY_QUERY_OPTIONS 同步');
    }
    console.log(`[catalog] query commands verified: ${expectedCond.length} condition + ${extras.length} value-only`);
}

function escapeCell(value) {
    return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function visibilityValue(value) {
    return value === null || value === undefined ? '缺省' : String(value);
}

function visibilityText(visibleWhenAll) {
    if (!Array.isArray(visibleWhenAll) || !visibleWhenAll.length) return '';
    const text = visibleWhenAll.map((cond) => {
        if (!cond || typeof cond !== 'object') return '';
        const parts = [];
        if (Array.isArray(cond.in)) parts.push(`${cond.key} ∈ [${cond.in.map(visibilityValue).join(', ')}]`);
        if (Array.isArray(cond.not)) parts.push(`${cond.key} ∉ [${cond.not.map(visibilityValue).join(', ')}]`);
        if (!Array.isArray(cond.in) && !Array.isArray(cond.not) && cond.value !== undefined) {
            parts.push(`${cond.key} = ${visibilityValue(cond.value)}`);
        }
        return parts.join(' 且 ') || String(cond.key || '');
    }).filter(Boolean);
    return text.join(' 且 ');
}

function optionsText(options) {
    if (!Array.isArray(options) || !options.length) return '';
    const parts = options.slice(0, 12).map((opt) => `${opt.value}=${opt.label}`);
    if (options.length > 12) parts.push(`…共 ${options.length} 项`);
    return parts.join('; ');
}

function renderMarkdown(schema) {
    const lines = [];
    lines.push('# EasyKM 命令参考（自动生成）');
    lines.push('');
    lines.push('> 此文件由 `node scripts/export-command-schema.mjs` 从 `src/renderer/functions/commandCatalog.js` 生成，请勿手改。');
    lines.push(`> 共 ${schema.commandTypes.length} 种命令类型。字段只在满足「可见条件」时才需要填写；未列出的字段会被忽略或按默认值处理。`);
    lines.push('');
    lines.push('## 命令字段速查');
    lines.push('');
    lines.push('每条脚本命令的结构为 `{ "id": "可选", "type": "命令类型", "params": {...} }`。');
    lines.push('流程命令额外带嵌套命令块：`if` 用 `thenCommands`；`ifElse` 用 `thenCommands`/`elseCommands`；`while`/`for` 用 `bodyCommands`；`switch` 用 `cases: [{ value, commands }]`、可带 `defaultCommands`。');
    lines.push('脚本级 settings 字段：`scriptType`（`normal`/`function`）、`loopCount`、`delayMs`、`intervalMs`。函数脚本固定为 `loopCount=1, delayMs=0, intervalMs=0`。');
    lines.push('');

    for (const group of schema.groups) {
        lines.push(`## ${group.label}（${group.key}）`);
        lines.push('');
        for (const command of group.commands) {
            lines.push(`### \`${command.type}\` — ${command.label}`);
            lines.push('');
            if (command.hint) {
                lines.push(String(command.hint).trim());
                lines.push('');
            }
            const defaults = schema.defaults[command.type];
            if (defaults && Object.keys(defaults).length) {
                lines.push(`默认参数：\`${JSON.stringify(defaults)}\``);
                lines.push('');
            }
            const fields = Array.isArray(command.fields) ? command.fields : [];
            if (fields.length) {
                lines.push('| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |');
                lines.push('| --- | --- | --- | --- | --- | --- |');
                for (const field of fields) {
                    const notes = [];
                    if (field.placeholder) notes.push(`占位：${field.placeholder}`);
                    if (field.pattern) notes.push(`格式：${field.pattern}`);
                    const options = optionsText(field.options);
                    if (options) notes.push(options);
                    lines.push(`| \`${field.key}\` | ${escapeCell(field.label)} | ${field.type}${field.min !== undefined ? `（≥${field.min}）` : ''} | ${field.required ? '是' : ''} | ${escapeCell(visibilityText(field.visibleWhenAll))} | ${escapeCell(notes.join('；'))} |`);
                }
                lines.push('');
            }
        }
    }
    return lines.join('\n') + '\n';
}
