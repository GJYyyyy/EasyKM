import { vkDisplayName } from './keyboard'
import { extractImageName } from './imageObject'

const keyField = { key: 'key', label: '按键', type: 'key', required: true }
const mouseButtonField = { key: 'mbtn', label: '鼠标键', type: 'mouseButton', required: true }
const delayRangeFields = [
  { key: 'mind', label: '最小延迟（毫秒）', type: 'number', min: 0, required: true },
  { key: 'maxd', label: '最大延迟（毫秒）', type: 'number', min: 0, required: true },
]
// 鼠标移动延迟：gbil 在最小延迟为 0 时可能出现时序折返，命令层要求最小延迟不低于 4ms。
// 新建命令默认 4~8；录制脚本固定写入 4~4 以隔离全局设置。
const movementDelayFields = [
  { key: 'mind', label: '最小延迟（毫秒）', type: 'number', min: 4, required: true },
  { key: 'maxd', label: '最大延迟（毫秒）', type: 'number', min: 4, required: true },
]
// 移动模式与原生 SDK 一致：1 直线、2 贝塞尔曲线、3 极速；作用于「移动鼠标到」。
const movementModeOptions = [
  { value: 1, label: '直线' },
  { value: 2, label: '贝塞尔曲线' },
  { value: 3, label: '极速' },
]
const MOVEMENT_MODE_NAMES = { 1: '直线', 2: '贝塞尔曲线', 3: '极速' }

// “来源 / 左值来源 / 右值来源 / 匹配值来源”统一使用同一组选项与顺序。
// while 选用“上一条命令结果”的风险提示由单独 warning 字段在弹窗顶部展示，不再改选项文案。
const valueSourceOptions = [
  { value: 'literal', label: '固定值' },
  { value: 'command', label: '即时命令结果' },
  { value: 'variable', label: '其它变量' },
  { value: 'lastResult', label: '上一条命令结果' },
]
// 返回命令额外支持「不返回任何值」。
const returnValueSourceOptions = [
  { value: 'none', label: '不返回（空值）' },
  ...valueSourceOptions,
]
// 变量名与参数名：首字符为英文字母、中文或下划线，后续可接英文字母、ASCII 数字、中文与下划线。
const variableNamePattern = '^[A-Za-z_\\u3400-\\u4dbf\\u4e00-\\u9fff][A-Za-z0-9_\\u3400-\\u4dbf\\u4e00-\\u9fff]*$'
const variableNameMessage = '变量名只能包含字母（含中文）、数字和下划线，且不能以数字开头'

// 移动鼠标坐标来源：沿用旧脚本单独填写 x/y，也可引用变量（值为 {x,y}）
// 或直接填写对象字面量（如 {"x": 100, "y": 200}）。
const moveCoordSourceOptions = [
  { value: 'literal', label: '单独填写 X/Y' },
  { value: 'variable', label: '变量' },
  { value: 'object', label: '坐标对象' },
]
const moveCoordFields = [
  { key: 'coordSource', label: '坐标来源', type: 'select', options: moveCoordSourceOptions, required: true },
  {
    key: 'x', label: 'X 坐标', type: 'number', required: true,
    visibleWhenAll: [{ key: 'coordSource', in: ['literal', undefined] }],
  },
  {
    key: 'y', label: 'Y 坐标', type: 'number', required: true,
    visibleWhenAll: [{ key: 'coordSource', in: ['literal', undefined] }],
  },
  {
    key: 'coordVariable',
    label: '变量名',
    type: 'variable',
    placeholder: '搜索或选择变量名',
    pattern: variableNamePattern,
    patternMessage: variableNameMessage,
    visibleWhenAll: [{ key: 'coordSource', value: 'variable' }],
    required: true,
  },
  {
    key: 'coordObject',
    label: '坐标对象',
    type: 'text',
    coordObject: true,
    showLiteralType: true,
    placeholder: '{"x": 100, "y": 200}',
    visibleWhenAll: [{ key: 'coordSource', value: 'object' }],
    required: true,
  },
]

// 全局「设置窗口基点」与移动坐标共用 coordSource/x/y/... 字段，仅标签按基点语义显示。
const baseCoordFields = moveCoordFields.map((field) => {
  const labels = {
    coordSource: '基点来源',
    x: '基点 X 坐标',
    y: '基点 Y 坐标',
    coordVariable: '基点变量名',
    coordObject: '基点对象（可粘贴「窗口基点坐标对象」）',
  }
  return {
    ...field,
    label: labels[field.key] || field.label,
    ...(field.key === 'coordObject' ? { placeholder: '{"x": 100, "y": 200}' } : {}),
  }
})

// 窗口选择字段：由参数弹窗加载当前顶层窗口列表（带搜索与排序），保存窗口标题与进程名。
const windowSelectField = {
  key: 'windowName',
  label: '目标窗口',
  type: 'windowSelect',
  required: true,
}


// 三个输出弹窗统一使用模板插值：${lastResult} 与 ${变量名}。
// 参数弹窗只提供可点击插入的变量按钮，不再保存额外的“来源”字段。

// 取色坐标来源：固定 x/y 或变量（值为 {x,y} 对象），供取点取色 / 相对取点颜色使用。
const coordSourceOptions = [
  { value: 'literal', label: '固定坐标' },
  { value: 'variable', label: '变量' },
]

// 按 prefix 生成一套取色坐标字段，供取点取色 / 相对取点颜色命令、condition 左右值、switch 匹配值共用。
// prefix 为空 => coordSource/coordX/...；left => leftCoordSource/...；expression => expressionCoordSource/...
// gate 是控制显隐的额外条件（如 source=command 且 command=getPixelColor/getRelativePixelColor）。
function coordFields(prefix, gate) {
  // 空 prefix（独立取色命令）需与初始化/摘要/执行器一致用小写的 coordX/coordY/coordSource；
  // 带 prefix（left/right/expression）则保留原名拼成 leftCoordX 等，与执行器读取处一致。
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const sourceKey = k('CoordSource')
  return [
    { key: sourceKey, label: '取色坐标来源', type: 'select', options: coordSourceOptions, visibleWhenAll: gate, required: true },
    { key: k('CoordX'), label: 'X 坐标', type: 'number', visibleWhenAll: [...gate, { key: sourceKey, value: 'literal' }], required: true },
    { key: k('CoordY'), label: 'Y 坐标', type: 'number', visibleWhenAll: [...gate, { key: sourceKey, value: 'literal' }], required: true },
    {
      key: k('CoordVariable'),
      label: '变量名',
      type: 'variable',
      placeholder: '搜索或选择变量名',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [...gate, { key: sourceKey, value: 'variable' }],
      required: true,
    },
  ]
}

// 区域对象：{"x1":100,"y1":200,"x2":299,"y2":259}（物理像素、整数、含两端点）。
// 区域来源：固定区域对象 / 变量（值为区域对象）/ 单独填写 X1、Y1、X2、Y2。
const regionSourceOptions = [
  { value: 'region', label: '固定区域' },
  { value: 'variable', label: '变量' },
  { value: 'coord', label: '单独填写 X1/Y1/X2/Y2' },
]

// 按 prefix 生成区域字段（命令参数为空 prefix；暂无条件使用区域前缀）。
// 空 prefix => regionSource/regionObject/regionX1..Y2/regionVariable。
function regionFields(prefix, gate) {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const sourceKey = k('RegionSource')
  return [
    { key: sourceKey, label: '区域来源', type: 'select', options: regionSourceOptions, visibleWhenAll: [...gate], required: true },
    {
      key: k('RegionObject'),
      label: '区域对象',
      type: 'text',
      regionObject: true,
      showLiteralType: true,
      placeholder: '{"x1": 100, "y1": 200, "x2": 299, "y2": 259}',
      visibleWhenAll: [...gate, { key: sourceKey, in: ['region', undefined] }],
      required: true,
    },
    { key: k('RegionX1'), label: 'X1 坐标', type: 'number', precision: 0, visibleWhenAll: [...gate, { key: sourceKey, value: 'coord' }], required: true },
    { key: k('RegionY1'), label: 'Y1 坐标', type: 'number', precision: 0, visibleWhenAll: [...gate, { key: sourceKey, value: 'coord' }], required: true },
    { key: k('RegionX2'), label: 'X2 坐标', type: 'number', precision: 0, visibleWhenAll: [...gate, { key: sourceKey, value: 'coord' }], required: true },
    { key: k('RegionY2'), label: 'Y2 坐标', type: 'number', precision: 0, visibleWhenAll: [...gate, { key: sourceKey, value: 'coord' }], required: true },
    {
      key: k('RegionVariable'),
      label: '区域变量名',
      type: 'variable',
      placeholder: '搜索或选择变量名',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [...gate, { key: sourceKey, value: 'variable' }],
      required: true,
    },
  ]
}

// 图片对象字段：值为图片对象 JSON 文本（如 {"imgName": "img_xxx.png"}），下拉列出当前脚本已有图片，也允许粘贴图片对象。
const imageField = (key, label) => ({
  key,
  label,
  type: 'image',
  placeholder: '选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"}',
  required: true,
})

// 图片来源：固定值（图片对象）或变量（变量值为图片对象，兼容旧纯文件名）。
const imageSourceOptions = [
  { value: 'literal', label: '固定值（图片对象）' },
  { value: 'variable', label: '变量' },
]

const pixelColorFields = coordFields('', [])

// 图片条件（图片相等/不等/相似/不似）的比较方式：左右值与其它比较方式完全相同（固定值/即时命令结果/其它变量/上一条命令结果），
// 只是固定值、变量或即时结果中的内容按图片对象（{"imgName": "img_xxx.png"}）解析。相似类比较另需阈值。
export const IMAGE_CONDITION_OPERATORS = ['imageEquals', 'imageNotEquals', 'imageSimilar', 'imageNotSimilar']
const similarImageOperators = { key: 'operator', in: ['imageSimilar', 'imageNotSimilar'] }

// 允许在条件/变量里作为“即时命令结果”出现的图像识别查询命令。
const REGION_QUERY_COMMAND_VALUES = [
  'getRegionImage', 'getRelativeRegionImage',
  'ocrText', 'ocrRelativeText',
  'findImageLocation', 'findRelativeImageLocation',
]
const FIND_IMAGE_QUERY_COMMAND_VALUES = ['findImageLocation', 'findRelativeImageLocation']

// 搜索图片位置的「预期图片」相关字段：图片来源 + 图片对象/变量。
// prefix 为空 => imageSource/image/imageVariable；left/right/expression => leftImageSource/leftImage/leftImageVariable。
function imageChoiceFields(prefix, gate) {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const sourceKey = k('ImageSource')
  return [
    {
      key: sourceKey,
      label: '图片来源',
      type: 'select',
      options: imageSourceOptions,
      visibleWhenAll: [...gate],
      required: true,
    },
    {
      ...imageField(k('Image'), '预期图片'),
      visibleWhenAll: [...gate, { key: sourceKey, in: ['literal', undefined] }],
    },
    {
      key: k('ImageVariable'),
      label: '预期图片变量名',
      type: 'variable',
      placeholder: '搜索或选择变量名',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [...gate, { key: sourceKey, value: 'variable' }],
      required: true,
    },
  ]
}

// 搜索图片位置的阈值与返回位置字段（与图片来源字段分开，便于命令参数把区域字段放在中间）。
function imageThresholdFields(prefix, gate) {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  return [
    {
      key: k('Threshold'),
      label: '相似度阈值（0-100）',
      type: 'number',
      min: 0,
      max: 100,
      precision: 0,
      visibleWhenAll: [...gate],
      required: true,
    },
    {
      key: k('Position'),
      label: '返回位置',
      type: 'select',
      options: [
        { value: 'topLeft', label: '左上角坐标' },
        { value: 'center', label: '中心坐标' },
      ],
      visibleWhenAll: [...gate],
      required: true,
    },
  ]
}

// 搜索图片位置作为即时查询时的附加参数：预期图片、相似度阈值、返回位置。
function imageQueryFields(prefix, gate) {
  return [...imageChoiceFields(prefix, gate), ...imageThresholdFields(prefix, gate)]
}

// ── 即时查询命令的唯一数据源 ─────────────────────────────
// 条件左/右/表达式的「即时命令结果」、设置变量/参数/返回的「即时命令结果」、
// 执行器白名单与参数转发、摘要标签，全部由这里派生并由 export-command-schema.mjs 强制校验。
// 新增可用于条件判断的查询命令时，只需在这里登记并补齐 QUERY_COMMAND_PARAM_KEYS 与摘要分支。
export const QUERY_COMMAND_OPTIONS = [
  { value: 'getMouseX', label: '获取鼠标 X 坐标' },
  { value: 'getMouseY', label: '获取鼠标 Y 坐标' },
  { value: 'getCapsLock', label: '查询 CapsLock 状态' },
  { value: 'getNumLock', label: '查询 NumLock 状态' },
  { value: 'isKeyPressed', label: '查询按键是否按下' },
  { value: 'isMouseButtonPressed', label: '查询鼠标键是否按下' },
  { value: 'getPixelColor', label: '取点颜色' },
  { value: 'getRelativePixelColor', label: '相对取点颜色' },
  { value: 'getRegionImage', label: '取区域图片' },
  { value: 'getRelativeRegionImage', label: '相对取区域图片' },
  { value: 'ocrText', label: '文字识别' },
  { value: 'ocrRelativeText', label: '相对文字识别' },
  { value: 'findImageLocation', label: '搜索图片位置' },
  { value: 'findRelativeImageLocation', label: '相对搜索图片位置' },
  { value: 'isScriptExists', label: '查询脚本是否存在' },
  { value: 'isProgramRunning', label: '查询程序是否已启动' },
  { value: 'randomNumber', label: '随机数' },
]
// 仅「设置变量/参数/返回」允许的即时查询：会按需还原最小化窗口，不放进条件纯查询列表。
export const VALUE_ONLY_QUERY_OPTIONS = [
  { value: 'getWindowBase', label: '获取窗口基点' },
]
const conditionQueryOptions = QUERY_COMMAND_OPTIONS
const valueCommandOptions = [...QUERY_COMMAND_OPTIONS, ...VALUE_ONLY_QUERY_OPTIONS]

// 即时查询执行时从外层参数中提取并透传给命令执行的字段；执行器直接按此表转发，不再手写分支。
export const QUERY_COMMAND_PARAM_KEYS = {
  getMouseX: [],
  getMouseY: [],
  getCapsLock: [],
  getNumLock: [],
  isKeyPressed: ['key'],
  isMouseButtonPressed: ['mbtn'],
  isScriptExists: ['scriptId', 'scriptName'],
  isProgramRunning: ['programPath'],
  getPixelColor: ['coordSource', 'coordX', 'coordY', 'coordVariable'],
  getRelativePixelColor: ['coordSource', 'coordX', 'coordY', 'coordVariable'],
  getRegionImage: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable'],
  getRelativeRegionImage: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable'],
  ocrText: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable'],
  ocrRelativeText: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable'],
  findImageLocation: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable', 'imageSource', 'image', 'imageVariable', 'threshold', 'position'],
  findRelativeImageLocation: ['regionSource', 'regionObject', 'regionX1', 'regionY1', 'regionX2', 'regionY2', 'regionVariable', 'imageSource', 'image', 'imageVariable', 'threshold', 'position'],
  randomNumber: ['minValue', 'maxValue', 'decimals'],
  getWindowBase: ['windowName', 'windowProcess'],
}

// 「查询脚本是否存在」的脚本选择字段：无 prefix => scriptId；left/right/expression => leftScriptId 等。
// 弹窗保存时会同步写入同级 scriptName（仅用于摘要与报错文案），运行时以 scriptId 为准。
function scriptQueryFields(prefix, gate) {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  return [
    {
      key: k('ScriptId'),
      label: '要查询的脚本',
      type: 'scriptSelect',
      visibleWhenAll: [...gate, { key: k('Command'), value: 'isScriptExists' }],
      required: true,
    },
  ]
}

// 「查询程序是否已启动」的程序字段：无 prefix => programPath；left/right/expression => leftProgramPath 等。
function programQueryFields(prefix, gate) {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  return [
    {
      key: k('ProgramPath'),
      label: '程序路径或进程名',
      type: 'programSelect',
      placeholder: '选择当前打开的窗口程序，或输入程序路径 / 进程名',
      visibleWhenAll: [...gate, { key: k('Command'), value: 'isProgramRunning' }],
      required: true,
    },
  ]
}

// 随机数作为即时查询时的范围/小数位字段；prefix 为空用于设置变量/参数/返回，
// left/right/expression 用于条件与 switch，字段名带前缀以与执行器 operandValue 映射一致。
function randomNumberQueryFields(prefix, gate) {
  const pf = (name) => prefix ? `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}` : name
  const commandKey = prefix ? `${prefix}Command` : 'command'
  const visibleWhenAll = [...gate, { key: commandKey, value: 'randomNumber' }]
  return [
    { key: pf('minValue'), label: '最小值（包含）', type: 'number', visibleWhenAll, required: true },
    { key: pf('maxValue'), label: '最大值（包含）', type: 'number', visibleWhenAll, required: true },
    { key: pf('decimals'), label: '小数位数（0 为整数，最多 10）', type: 'number', min: 0, max: 10, precision: 0, visibleWhenAll, required: true },
  ]
}

// 「设置变量 / 设置参数 / 返回」共用的取值来源字段：来源 + 固定值/其它变量/即时命令结果
// （含各查询命令的附加参数与脚本选择）。nameField 可选，放在来源之后。
function valueSourceFields({
  sourceOptions = valueSourceOptions,
  sourceLabel = '来源',
  nameField = null,
  literalLabel = '固定值',
  variableLabel = '来源变量名',
  commandLabel = '即时查询命令',
} = {}) {
  return [
    { key: 'source', label: sourceLabel, type: 'select', options: sourceOptions, required: true },
    ...(nameField ? [nameField] : []),
    {
      key: 'literal',
      label: literalLabel,
      type: 'text',
      placeholder: '支持 123、true、false 或普通文本',
      showLiteralType: true,
      visibleWhenAll: [{ key: 'source', value: 'literal' }],
      required: true,
    },
    {
      key: 'variable',
      label: variableLabel,
      type: 'variable',
      placeholder: '搜索或选择变量名',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [{ key: 'source', value: 'variable' }],
      required: true,
    },
    {
      key: 'command',
      label: commandLabel,
      type: 'select',
      options: valueCommandOptions,
      visibleWhenAll: [{ key: 'source', value: 'command' }],
      required: true,
    },
    {
      key: 'key',
      label: '查询按键',
      type: 'key',
      visibleWhenAll: [{ key: 'source', value: 'command' }, { key: 'command', in: ['isKeyPressed'] }],
      required: true,
    },
    {
      key: 'mbtn',
      label: '查询鼠标键',
      type: 'mouseButton',
      visibleWhenAll: [{ key: 'source', value: 'command' }, { key: 'command', in: ['isMouseButtonPressed'] }],
      required: true,
    },
    ...coordFields('', [{ key: 'source', value: 'command' }, { key: 'command', in: ['getPixelColor', 'getRelativePixelColor'] }]),
    ...regionFields('', [{ key: 'source', value: 'command' }, { key: 'command', in: REGION_QUERY_COMMAND_VALUES }]),
    ...imageQueryFields('', [{ key: 'source', value: 'command' }, { key: 'command', in: FIND_IMAGE_QUERY_COMMAND_VALUES }]),
    { ...windowSelectField, visibleWhenAll: [{ key: 'source', value: 'command' }, { key: 'command', value: 'getWindowBase' }] },
    ...scriptQueryFields('', [{ key: 'source', value: 'command' }]),
    ...programQueryFields('', [{ key: 'source', value: 'command' }]),
    ...randomNumberQueryFields('', [{ key: 'source', value: 'command' }]),
  ]
}
const conditionOperatorOptions = [
  { value: '==', label: '等于(==)' },
  { value: '!=', label: '不等于(!=)' },
  { value: '===', label: '等于(===)' },
  { value: '!==', label: '不等于(!==)' },
  { value: 'colorEquals', label: '颜色相等' },
  { value: 'colorNotEquals', label: '颜色不等' },
  { value: 'colorSimilar', label: '颜色相似' },
  { value: 'colorNotSimilar', label: '颜色不似' },
  { value: 'imageEquals', label: '图片相等' },
  { value: 'imageNotEquals', label: '图片不等' },
  { value: 'imageSimilar', label: '图片相似' },
  { value: 'imageNotSimilar', label: '图片不似' },
  { value: 'pointEquals', label: '坐标相等' },
  { value: 'pointNotEquals', label: '坐标不等' },
  { value: '>', label: '大于' },
  { value: '>=', label: '大于等于' },
  { value: '<', label: '小于' },
  { value: '<=', label: '小于等于' },
  { value: 'isTrue', label: '为真' },
  { value: 'isFalse', label: '为假' },
  { value: 'contains', label: '包含' },
]
export const LOOP_LAST_RESULT_WARNING = '循环中谨慎使用“上一条命令结果”：每轮判断读取的是循环体最后一条命令的结果，而不是进入循环前那条命令的结果，容易误判或死循环。需要每次重新获取鼠标位置、按键状态时，请改用“即时命令结果”。'

function buildConditionFields(isLoop) {
  const noUnaryOperator = { key: 'operator', not: ['isTrue', 'isFalse'] }
  const tagColumn = (fields, column) => fields.map((field) => ({ ...field, column }))
  const baseLeftFields = [
    { key: 'leftSource', label: '左值来源', type: 'select', options: valueSourceOptions, required: true },
    { key: 'leftLiteral', label: '左值', type: 'text', showLiteralType: true, visibleWhenAll: [{ key: 'leftSource', value: 'literal' }], required: true },
    {
      key: 'leftVariable',
      label: '左值变量名',
      type: 'variable',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [{ key: 'leftSource', value: 'variable' }],
      required: true,
    },
    {
      key: 'leftCommand',
      label: '左值查询命令',
      type: 'select',
      options: conditionQueryOptions,
      visibleWhenAll: [{ key: 'leftSource', value: 'command' }],
      required: true,
    },
    {
      key: 'leftKey',
      label: '左值按键',
      type: 'key',
      visibleWhenAll: [{ key: 'leftSource', value: 'command' }, { key: 'leftCommand', in: ['isKeyPressed'] }],
      required: true,
    },
    {
      key: 'leftMbtn',
      label: '左值鼠标键',
      type: 'mouseButton',
      visibleWhenAll: [{ key: 'leftSource', value: 'command' }, { key: 'leftCommand', in: ['isMouseButtonPressed'] }],
      required: true,
    },
    ...coordFields('left', [{ key: 'leftSource', value: 'command' }, { key: 'leftCommand', in: ['getPixelColor', 'getRelativePixelColor'] }]),
    ...regionFields('left', [{ key: 'leftSource', value: 'command' }, { key: 'leftCommand', in: REGION_QUERY_COMMAND_VALUES }]),
    ...imageQueryFields('left', [{ key: 'leftSource', value: 'command' }, { key: 'leftCommand', in: FIND_IMAGE_QUERY_COMMAND_VALUES }]),
    ...scriptQueryFields('left', [{ key: 'leftSource', value: 'command' }]),
    ...programQueryFields('left', [{ key: 'leftSource', value: 'command' }]),
    ...randomNumberQueryFields('left', [{ key: 'leftSource', value: 'command' }]),
  ]
  const leftFields = baseLeftFields
  const operatorFields = [
    { key: 'operator', label: '比较方式', type: 'select', options: conditionOperatorOptions, required: true },
    {
      key: 'tolerance',
      label: '颜色容差',
      type: 'number',
      visibleWhenAll: [{ key: 'operator', in: ['colorSimilar', 'colorNotSimilar'] }],
      required: true,
    },
    {
      key: 'imageThreshold',
      label: '图片相似阈值（0-100）',
      type: 'number',
      min: 0,
      max: 100,
      precision: 0,
      visibleWhenAll: [similarImageOperators],
      required: true,
    },
  ]
  const baseRightFields = [
    { key: 'rightSource', label: '右值来源', type: 'select', options: valueSourceOptions, visibleWhenAll: [noUnaryOperator], required: true },
    {
      key: 'rightLiteral',
      label: '右值',
      type: 'text',
      showLiteralType: true,
      visibleWhenAll: [{ key: 'rightSource', value: 'literal' }, noUnaryOperator],
      required: true,
    },
    {
      key: 'rightVariable',
      label: '右值变量名',
      type: 'variable',
      pattern: variableNamePattern,
      patternMessage: variableNameMessage,
      visibleWhenAll: [{ key: 'rightSource', value: 'variable' }, noUnaryOperator],
      required: true,
    },
    {
      key: 'rightCommand',
      label: '右值查询命令',
      type: 'select',
      options: conditionQueryOptions,
      visibleWhenAll: [{ key: 'rightSource', value: 'command' }, noUnaryOperator],
      required: true,
    },
    {
      key: 'rightKey',
      label: '右值按键',
      type: 'key',
      visibleWhenAll: [{ key: 'rightSource', value: 'command' }, { key: 'rightCommand', in: ['isKeyPressed'] }, noUnaryOperator],
      required: true,
    },
    {
      key: 'rightMbtn',
      label: '右值鼠标键',
      type: 'mouseButton',
      visibleWhenAll: [{ key: 'rightSource', value: 'command' }, { key: 'rightCommand', in: ['isMouseButtonPressed'] }, noUnaryOperator],
      required: true,
    },
    ...coordFields('right', [{ key: 'rightSource', value: 'command' }, { key: 'rightCommand', in: ['getPixelColor', 'getRelativePixelColor'] }, noUnaryOperator]),
    ...regionFields('right', [{ key: 'rightSource', value: 'command' }, { key: 'rightCommand', in: REGION_QUERY_COMMAND_VALUES }, noUnaryOperator]),
    ...imageQueryFields('right', [{ key: 'rightSource', value: 'command' }, { key: 'rightCommand', in: FIND_IMAGE_QUERY_COMMAND_VALUES }, noUnaryOperator]),
    ...scriptQueryFields('right', [{ key: 'rightSource', value: 'command' }, noUnaryOperator]),
    ...programQueryFields('right', [{ key: 'rightSource', value: 'command' }, noUnaryOperator]),
    ...randomNumberQueryFields('right', [{ key: 'rightSource', value: 'command' }, noUnaryOperator]),
  ]
  const rightFields = baseRightFields
  return [
    ...tagColumn(leftFields, 'left'),
    ...tagColumn(operatorFields, 'operator'),
    ...tagColumn(rightFields, 'right'),
    ...(isLoop ? [{
      key: 'loopLastResultWarning',
      type: 'warning',
      label: '',
      message: LOOP_LAST_RESULT_WARNING,
      visibleWhenAny: [
        { key: 'leftSource', value: 'lastResult' },
        { key: 'rightSource', value: 'lastResult' },
      ],
    }] : []),
  ]
}

const conditionFields = buildConditionFields(false)
const loopConditionFields = buildConditionFields(true)
// while / for 的「每次循环等待时间」：每轮进入循环体前随机等待 min~max 毫秒（含两端）。
// 新命令默认 50~50；旧脚本缺少这两个字段时执行器按 0 处理（不等待）。
const loopWaitFields = [
  { key: 'loopWaitMinMs', label: '每次循环等待最短时间（毫秒）', type: 'number', min: 0, precision: 0, required: true },
  { key: 'loopWaitMaxMs', label: '每次循环等待最长时间（毫秒）', type: 'number', min: 0, precision: 0, required: true },
]

// switch 的匹配表达式：复用条件单侧操作数的来源（固定值/即时命令/其它变量/上一条结果），
// 字段名统一用 expression 前缀，与执行器 operandValue(p, 'expression', ...) 对应。
const expressionFields = [
  { key: 'expressionSource', label: '匹配值来源', type: 'select', options: valueSourceOptions, required: true },
  { key: 'expressionLiteral', label: '匹配值', type: 'text', showLiteralType: true, visibleWhenAll: [{ key: 'expressionSource', value: 'literal' }], required: true },
  {
    key: 'expressionVariable',
    label: '匹配值变量名',
    type: 'variable',
    pattern: variableNamePattern,
    patternMessage: variableNameMessage,
    visibleWhenAll: [{ key: 'expressionSource', value: 'variable' }],
    required: true,
  },
  {
    key: 'expressionCommand',
    label: '匹配值查询命令',
    type: 'select',
    options: conditionQueryOptions,
    visibleWhenAll: [{ key: 'expressionSource', value: 'command' }],
    required: true,
  },
  {
    key: 'expressionKey',
    label: '查询按键',
    type: 'key',
    visibleWhenAll: [{ key: 'expressionSource', value: 'command' }, { key: 'expressionCommand', in: ['isKeyPressed'] }],
    required: true,
  },
  {
    key: 'expressionMbtn',
    label: '查询鼠标键',
    type: 'mouseButton',
    visibleWhenAll: [{ key: 'expressionSource', value: 'command' }, { key: 'expressionCommand', in: ['isMouseButtonPressed'] }],
    required: true,
  },
  ...coordFields('expression', [{ key: 'expressionSource', value: 'command' }, { key: 'expressionCommand', in: ['getPixelColor', 'getRelativePixelColor'] }]),
  ...regionFields('expression', [{ key: 'expressionSource', value: 'command' }, { key: 'expressionCommand', in: REGION_QUERY_COMMAND_VALUES }]),
  ...imageQueryFields('expression', [{ key: 'expressionSource', value: 'command' }, { key: 'expressionCommand', in: FIND_IMAGE_QUERY_COMMAND_VALUES }]),
  ...scriptQueryFields('expression', [{ key: 'expressionSource', value: 'command' }]),
  ...programQueryFields('expression', [{ key: 'expressionSource', value: 'command' }]),
  ...randomNumberQueryFields('expression', [{ key: 'expressionSource', value: 'command' }]),
]

// 三个移动命令共用一个插入入口和参数弹窗，但保存时仍使用各自的 AST 类型。
// 相对基点移动鼠标（moveMouseRelativeToBase）走轨迹；相对鼠标移动鼠标（moveMouseRelative）是瞬时位移。
export const MOUSE_MOVE_TYPES = new Set(['moveMouseTo', 'moveMouseRelative', 'moveMouseRelativeToBase'])

// 取点取色与相对取点颜色共用同一个插入入口和参数弹窗，保存时使用各自的 AST 类型：
// getPixelColor 按屏幕坐标取色；getRelativePixelColor 按窗口内坐标取色（需先设置窗口基点）。
export const PIXEL_COLOR_TYPES = new Set(['getPixelColor', 'getRelativePixelColor'])
export const PIXEL_COLOR_MODE_OPTIONS = [
  {
    value: 'getPixelColor',
    label: '取点取色',
    hint: '按屏幕坐标读取指定位置的颜色：可单独填写 X/Y，或引用变量（值为整数 {x,y} 的坐标对象）。读取结果为颜色对象 {r,g,b,a}，写入上一条命令结果。',
  },
  {
    value: 'getRelativePixelColor',
    label: '相对取点颜色',
    hint: '按窗口内坐标读取颜色：实际读取位置 = 已设置的窗口基点 + 窗口内坐标。请先用「设置窗口基点」命令设置窗口基点，未设置时会报错中止。可单独填写 X/Y，或引用变量（值为整数 {x,y} 的坐标对象）；结果为颜色对象 {r,g,b,a}，写入上一条命令结果。',
  },
]

// 取区域图片 / 相对取区域图片：把指定区域的当前画面截取为 PNG 图片对象（临时图片，图片对象 {"imgName": "img_xxx.png"} 写入上一条命令结果）。
export const REGION_IMAGE_TYPES = new Set(['getRegionImage', 'getRelativeRegionImage'])
export const REGION_IMAGE_MODE_OPTIONS = [
  {
    value: 'getRegionImage',
    label: '取区域图片',
    hint: '截取屏幕指定区域的当前画面，保存为 PNG 图片对象（临时图片），图片对象 {"imgName": "img_xxx.png"} 写入上一条命令结果，供「图片相等/图片相似」条件或“搜索图片位置”等命令使用。脚本保存时，被命令引用到的临时图片会自动移入脚本图片文件夹永久保存。可粘贴取点取色窗口的「屏幕区域对象」。',
  },
  {
    value: 'getRelativeRegionImage',
    label: '相对取区域图片',
    hint: '截取窗口内指定区域的当前画面并保存为图片对象：区域坐标为窗口内坐标（实际截取区域 = 已设置的窗口基点 + 区域坐标）。请先用「设置窗口基点」命令设置窗口基点，未设置时会报错中止。结果同样为临时 PNG 图片对象 {"imgName": "img_xxx.png"}，写入上一条命令结果。',
  },
]

// 文字识别 / 相对文字识别：识别指定区域内的文字，按行用换行符拼接，无文字返回 null。
export const OCR_TYPES = new Set(['ocrText', 'ocrRelativeText'])
export const OCR_MODE_OPTIONS = [
  {
    value: 'ocrText',
    label: '文字识别',
    hint: '识别屏幕指定区域内的文字（使用 Windows 内置离线 OCR，自动识别中英文）。识别结果按行用换行符拼接后写入上一条命令结果；区域内没有识别到文字时结果为 null。电脑缺少 OCR 语言包时会报错并提示安装。可粘贴取点取色窗口的「屏幕区域对象」。',
  },
  {
    value: 'ocrRelativeText',
    label: '相对文字识别',
    hint: '识别窗口内指定区域的文字：实际识别区域 = 已设置的窗口基点 + 窗口内区域坐标。请先用「设置窗口基点」命令设置窗口基点，未设置时会报错中止。其余同「文字识别」。',
  },
]

// 搜索图片位置 / 相对搜索图片位置：在同一参数弹窗的「查找方式」中选择；返回坐标对象或 null。
export const FIND_IMAGE_TYPES = new Set(['findImageLocation', 'findRelativeImageLocation'])
export const FIND_IMAGE_MODE_OPTIONS = [
  {
    value: 'findImageLocation',
    label: '搜索图片位置',
    hint: '在屏幕指定区域内查找预期图片（图片对象 {"imgName": "img_xxx.png"}），返回第一个匹配位置（自上而下、自左而右）的坐标对象 {x, y}，写入上一条命令结果；找不到时结果为 null（不报错中止）。相似度阈值为 0-100，默认 85。可使用取点取色窗口的「屏幕区域对象」。',
  },
  {
    value: 'findRelativeImageLocation',
    label: '相对搜索图片位置',
    hint: '在窗口内指定区域中查找预期图片：实际搜索区域 = 已设置的窗口基点 + 窗口内区域坐标，返回的坐标对象 {x, y} 也是窗口内坐标（可直接用于「相对基点移动鼠标」等）。请先用「设置窗口基点」命令设置窗口基点，未设置时会报错中止。找不到时结果为 null。',
  },
]

// 共用参数弹窗的模式下拉配置：移动方式、取色方式、取图方式、识别方式与查找方式。
export function getCommandModeSelector(type) {
  if (MOUSE_MOVE_TYPES.has(type)) {
    return { key: 'mouseMove', label: '移动方式', defaultValue: 'moveMouseTo', options: MOUSE_MOVE_MODE_OPTIONS };
  }
  if (PIXEL_COLOR_TYPES.has(type)) {
    return { key: 'pixelColor', label: '取色方式', defaultValue: 'getPixelColor', options: PIXEL_COLOR_MODE_OPTIONS };
  }
  if (REGION_IMAGE_TYPES.has(type)) {
    return { key: 'regionImage', label: '取图方式', defaultValue: 'getRegionImage', options: REGION_IMAGE_MODE_OPTIONS };
  }
  if (OCR_TYPES.has(type)) {
    return { key: 'ocr', label: '识别方式', defaultValue: 'ocrText', options: OCR_MODE_OPTIONS };
  }
  if (FIND_IMAGE_TYPES.has(type)) {
    return { key: 'findImage', label: '查找方式', defaultValue: 'findImageLocation', options: FIND_IMAGE_MODE_OPTIONS };
  }
  return null;
}

// 分支 / 循环 / 跳转命令共用一套分类色：统一紫。
export const BRANCH_COMMAND_TYPES = new Set(['if', 'ifElse', 'switch', 'while', 'for', 'break', 'continue', 'return'])
export function isBranchCommand(type) {
  return BRANCH_COMMAND_TYPES.has(type)
}

export const MOUSE_MOVE_MODE_OPTIONS = [
  {
    value: 'moveMouseTo',
    label: '移动鼠标到',
    hint: '按屏幕坐标移动，鼠标会沿轨迹分步到达目标位置；移动速度与移动模式设置对它生效。',
  },
  {
    value: 'moveMouseRelativeToBase',
    label: '相对基点移动鼠标',
    hint: '只设置窗口内坐标：实际目标 = 已设置的窗口基点 + 窗口内坐标（窗口内坐标以窗口基点为原点）。请先用「设置窗口基点」命令设置窗口基点（可配合「获取窗口基点」），落点随机偏移由「设置鼠标落点偏移」统一控制。轨迹、移动速度与移动模式设置与「移动鼠标到」一致。',
  },
  {
    value: 'moveMouseRelative',
    label: '相对鼠标移动鼠标',
    hint: 'X、Y 表示相对当前鼠标位置的位移，鼠标会瞬时移动，没有轨迹；移动速度与移动模式设置对它无效。',
  },
]

export const COMMAND_GROUPS = [
  {
    key: 'keyboard',
    label: '键盘命令',
    commands: [
      { type: 'keyPress', label: '点击按键', fields: [keyField] },
      { type: 'keyDown', label: '按下按键', fields: [keyField] },
      { type: 'keyUp', label: '释放按键', fields: [keyField] },
      { type: 'releaseAllKeys', label: '释放所有按键', fields: [] },
      { type: 'inputString', label: '输入字符串', fields: [{ key: 'str', label: '字符串内容', type: 'textarea', required: true }] },
    ],
  },
  {
    key: 'mouse',
    label: '鼠标命令',
    commands: [
      { type: 'mouseClick', label: '点击鼠标键', fields: [mouseButtonField] },
      { type: 'mouseDown', label: '按下鼠标键', fields: [mouseButtonField] },
      { type: 'mouseUp', label: '释放鼠标键', fields: [mouseButtonField] },
      { type: 'releaseAllMouseButtons', label: '释放所有鼠标键', fields: [] },
      { type: 'moveMouseTo', label: '移动鼠标到', fields: moveCoordFields, modeSelector: true },
      { type: 'mouseWheel', label: '滚动鼠标滚轮', fields: [{ key: 'z', label: '滚动格数（正数向上，负数向下）', type: 'number', required: true }] },
    ],
  },
  {
    key: 'image',
    label: '图像识别',
    commands: [
      { type: 'getPixelColor', label: '取点颜色', fields: pixelColorFields, modeSelector: true },
      { type: 'getRegionImage', label: '取区域图片', fields: regionFields('', []), modeSelector: true },
      { type: 'ocrText', label: '文字识别', fields: regionFields('', []), modeSelector: true },
      {
        type: 'findImageLocation',
        label: '搜索图片位置',
        fields: [
          ...imageChoiceFields('', []),
          ...regionFields('', []),
          ...imageThresholdFields('', []),
        ],
        modeSelector: true,
      },
    ],
  },
  {
    key: 'other',
    label: '其它命令',
    commands: [
      {
        type: 'wait',
        label: '等待',
        hint: '在最小与最大等待时间之间随机取一个整数毫秒（含两端）每次执行时重新取值；两者相等时为固定等待。旧脚本中已填写等待时间的命令会按原值作为最小与最大时间。',
        fields: [
          { key: 'minMs', label: '最小等待时间（毫秒）', type: 'number', min: 0, precision: 0, required: true },
          { key: 'maxMs', label: '最大等待时间（毫秒）', type: 'number', min: 0, precision: 0, required: true },
        ],
      },
      {
        type: 'isProgramRunning',
        label: '查询程序是否已启动',
        hint: '查询对应程序当前是否正在运行（结果为 true / false），常用于“程序已启动就不再重复启动”。支持 .exe/.com 路径、快捷方式（.lnk，取其目标）或直接填写进程名（如 notepad.exe，可省略 .exe）。参数框可从下拉中选择当前打开的窗口程序（自动填入该窗口的进程名），也可手动输入；按进程映像名匹配：同一映像名的程序即使路径不同也视为已启动；文档、批处理、URL 等没有唯一进程名，不支持查询。可在条件、switch 匹配值以及「设置变量 / 返回」的即时查询命令中使用。',
        fields: [
          { key: 'programPath', label: '程序路径或进程名', type: 'programSelect', placeholder: '选择当前打开的窗口程序，或输入程序路径 / 进程名', required: true },
        ],
      },
      {
        type: 'launchProgram',
        label: '启动程序',
        hint: '由系统 Shell 打开程序、文件、快捷方式或网址（类似在资源管理器中双击），立即继续执行后续命令、不等待其退出。非 exe 文件（如 .chm、.pdf、Word/Excel 文档、快捷方式、批处理等）按系统文件关联用默认程序启动（例如 .chm 用 hh.exe 打开）；exe/com 带启动参数时以独立进程启动并传入参数（未填工作目录时默认取程序所在目录）；文档、快捷方式与网址带参数或工作目录时通过 PowerShell Start-Process 启动。支持用双引号包裹含空格的参数。',
        fields: [
          {
            key: 'programPath',
            label: '程序或文件路径',
            type: 'text',
            placeholder: '例如 C:\\Program Files\\App\\app.exe、D:\\文档\\a.docx 或 https://example.com',
            required: true,
          },
          {
            key: 'args',
            label: '启动参数（可选）',
            type: 'text',
            placeholder: '例如 --fullscreen "D:\\我的 文件.txt"；含空格的参数请用双引号',
          },
          {
            key: 'workingDir',
            label: '工作目录（可选）',
            type: 'text',
            placeholder: '留空时使用程序所在目录',
          },
        ],
      },
      { type: 'getCapsLock', label: '查询 CapsLock 状态', fields: [] },
      { type: 'getNumLock', label: '查询 NumLock 状态', fields: [] },
      { type: 'setCaseSensitive', label: '设置大小写敏感', fields: [{ key: 'cs', label: '大小写敏感', type: 'caseSensitive', required: true }] },
      { type: 'isKeyPressed', label: '查询按键是否按下', fields: [keyField] },
      { type: 'setKeyDelay', label: '设置按键延迟', fields: delayRangeFields },
      { type: 'setInputStringInterval', label: '设置输入字符串间隔', fields: delayRangeFields },
      { type: 'isMouseButtonPressed', label: '查询鼠标键是否按下', fields: [mouseButtonField] },
      { type: 'getMouseX', label: '获取鼠标 X 坐标', fields: [] },
      { type: 'getMouseY', label: '获取鼠标 Y 坐标', fields: [] },
      { type: 'getWindowBase', label: '获取窗口基点', fields: [windowSelectField], hint: '按窗口名查找目标窗口，返回其可见外框左上角的屏幕坐标 {x,y}（物理像素），与取点取色窗口的「窗口基点坐标对象」一致。窗口最小化时会先尝试还原，还原失败或找不到窗口则报错并中止脚本；运行时按保存的窗口标题匹配（同标题有多个时取窗口列表排序后的第一个）。' },
      { type: 'setBaseCoord', label: '设置窗口基点', fields: baseCoordFields, hint: '为整个脚本统一设置窗口基点（目标窗口可见外框左上角的屏幕坐标），供「相对基点移动鼠标」「相对取点颜色」「相对取区域图片」「相对文字识别」「相对搜索图片位置」作为坐标原点：实际位置 = 窗口基点 + 窗口内坐标。支持单独填写 X/Y、变量或对象（可直接粘贴「窗口基点坐标对象」或 getWindowBase 的结果），坐标必须为整数。未设置时执行相对类命令会报错中止。该设置无记忆，每次运行脚本默认未设置，需在脚本内设置一次。' },
      { type: 'setMouseButtonDelay', label: '设置鼠标按键延迟', fields: delayRangeFields },
      { type: 'setMouseMovementDelay', label: '设置鼠标移动延迟', fields: movementDelayFields, hint: '两次移动之间的随机延时区间（毫秒），最小延迟不得低于 4 毫秒（gbil 在过小延迟下可能出现时序折返）。新建命令默认 4~8，录制脚本默认写入 4~4。' },
      { type: 'setMouseMovementSpeed', label: '设置鼠标移动速度', fields: [{ key: 'speedvalue', label: '速度等级（1-10）', type: 'number', min: 1, max: 10, required: true }] },
      { type: 'setMouseMovementMode', label: '设置鼠标移动模式', hint: '作用于「移动鼠标到」与「相对基点移动鼠标」。直线为默认；贝塞尔曲线为弧线轨迹；极速以最少步数快速到达，仍有轨迹、仍受移动延时影响。该设置无记忆，脚本每次运行都要设置一次。', fields: [{ key: 'mode', label: '移动模式', type: 'select', options: movementModeOptions, required: true }] },
      { type: 'setMouseJitter', label: '设置鼠标落点偏移', fields: [{ key: 'radius', label: '落点随机偏移半径（像素）', type: 'number', min: 0, precision: 0, required: true }], hint: '作用于「移动鼠标到」与「相对基点移动鼠标」：0（默认）表示精确移动到目标；大于 0 时每次执行在目标为圆心、该值为半径的圆内均匀随机取一个整数偏移，落点钳制在虚拟桌面内。「相对鼠标移动鼠标」不受影响。该设置无记忆，每次运行脚本默认 0，需在脚本内设置。' },
      { type: 'setMouseOvershoot', label: '设置鼠标过冲修正', hint: '对「移动鼠标到」「相对基点移动鼠标」生效，直线、贝塞尔曲线、极速三种移动模式均适用：先移动到终点后方（起点→终点延长线上）的过冲点，再回拉到目标，两段都沿用当前移动模式与移动参数。每次在最小~最大过冲距离间随机取值（不超过本次行程的一半，且受屏幕边界限制）；该设置无记忆，脚本每次运行需设置一次（未设置时不启用）。', fields: [
        { key: 'enabled', label: '过冲修正', type: 'select', options: [{ value: 1, label: '开启' }, { value: 0, label: '关闭' }], required: true },
        { key: 'minPx', label: '最小过冲距离（像素）', type: 'number', min: 1, max: 100, required: true },
        { key: 'maxPx', label: '最大过冲距离（像素）', type: 'number', min: 1, max: 100, required: true },
      ] },
      {
        type: 'setRandomLongRest',
        label: '设置随机长等待',
        hint: '脚本全局设置，无记忆，每次运行默认不启用，需在脚本开头（循环外）执行一次。触发后阻塞等待一次随机休息（可随时停止）；休息结束后重新随机下一次触发时间或命令数。按命令数触发只统计鼠标/键盘操作类命令（不含查询、等待、变量、弹窗与流程控制）。',
        fields: [
          {
            key: 'triggerMode',
            label: '触发方式',
            type: 'select',
            options: [
              { value: 'time', label: '按时间触发' },
              { value: 'commands', label: '按命令数触发' },
            ],
            required: true,
          },
          { key: 'restMinMinutes', label: '单次休息最短时长（分钟）', type: 'number', min: 1, precision: 0, required: true },
          { key: 'restMaxMinutes', label: '单次休息最长时长（分钟）', type: 'number', min: 1, precision: 0, required: true },
          {
            key: 'timeMinMinutes',
            label: '最短触发间隔（分钟）',
            type: 'number',
            min: 1,
            precision: 0,
            required: true,
            visibleWhenAll: [{ key: 'triggerMode', value: 'time' }],
          },
          {
            key: 'timeMaxMinutes',
            label: '最长触发间隔（分钟）',
            type: 'number',
            min: 1,
            precision: 0,
            required: true,
            visibleWhenAll: [{ key: 'triggerMode', value: 'time' }],
          },
          {
            key: 'commandMin',
            label: '最少触发命令数',
            type: 'number',
            min: 1,
            precision: 0,
            required: true,
            visibleWhenAll: [{ key: 'triggerMode', value: 'commands' }],
          },
          {
            key: 'commandMax',
            label: '最多触发命令数',
            type: 'number',
            min: 1,
            precision: 0,
            required: true,
            visibleWhenAll: [{ key: 'triggerMode', value: 'commands' }],
          },
        ],
      },
    ],
  },
  {
    key: 'program',
    label: '编程命令',
    commands: [
      {
        type: 'setVariable',
        label: '设置变量',
        fields: valueSourceFields({
          nameField: {
            key: 'name',
            label: '变量名',
            type: 'variable',
            allowCreate: true,
            placeholder: '输入或选择变量名，例如 xPos',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            required: true,
          },
        }),
      },
      {
        type: 'setParam',
        label: '设置参数',
        hint: '在函数脚本中声明参数及未传入时的默认值：被其它脚本用「调用其它脚本」调用时，若调用方传入了同名参数则直接使用传入值并忽略这里的来源，未传入时按这里的来源得到默认值；函数脚本直接启动运行时按默认值生效，在普通脚本中执行等同于设置变量。',
        fields: valueSourceFields({
          sourceLabel: '默认值来源',
          nameField: {
            key: 'name',
            label: '参数名',
            type: 'variable',
            allowCreate: true,
            placeholder: '输入或选择参数名，例如 count',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            required: true,
          },
          literalLabel: '默认值（固定值）',
          variableLabel: '默认值来源变量名',
          commandLabel: '默认值即时查询命令',
        }),
      },
      {
        type: 'randomNumber',
        label: '随机数',
        hint: '在最小值与最大值之间（含两端）均匀随机生成一个数值，结果写入上一条命令结果，每次执行重新取值。小数位数 0 表示返回整数；大于 0 时按 10 的幂缩放成整数刻度后取随机整数再还原为小数，避免浮点误差（例如小数位数为 1 时返回的 0.3 与条件里输入的固定值 0.3 用 == 或 === 比较都相等）。可先用「设置变量」（来源选上一条命令结果）保存该值，再在判断 / switch 等分支命令里比较，实现随机分支；最小值必须不大于最大值，若指定小数位数后在范围内没有任何可用数值（例如 0.11~0.19 且小数位数为 1）会报错中止。',
        fields: [
          { key: 'minValue', label: '最小值（包含）', type: 'number', required: true },
          { key: 'maxValue', label: '最大值（包含）', type: 'number', required: true },
          { key: 'decimals', label: '小数位数（0 为整数，最多 10）', type: 'number', min: 0, max: 10, precision: 0, required: true },
        ],
      },
      {
        type: 'isScriptExists',
        label: '查询脚本是否存在',
        hint: '按所选脚本查询它当前是否仍存在于脚本列表中（结果为 true / false）。脚本按 ID 匹配：脚本被删除后返回 false，改名不影响结果。可在条件、switch 匹配值以及「设置变量 / 返回」的即时查询命令中使用。',
        fields: [{ key: 'scriptId', label: '要查询的脚本', type: 'scriptSelect', required: true }],
      },
      {
        type: 'callScript',
        label: '调用其它脚本',
        hint: '运行期调用一个函数脚本（非宏展开）：执行被调用脚本的命令，并把其「返回」命令的值作为本次命令结果（写入上一条命令结果）；未执行返回命令时结果为 null。每次调用拥有独立变量，可在参数弹窗中为函数脚本声明的参数赋值（不传的参数使用函数脚本内默认值）。仅能调用脚本类型为「函数脚本」的脚本，支持函数脚本嵌套调用（最多 64 层）；被调用脚本不存在或不是函数脚本时命令报错并中止。',
        fields: [
          { key: 'scriptId', label: '函数脚本', type: 'scriptSelect', functionOnly: true, required: true },
        ],
      },
      {
        type: 'if',
        label: 'if',
        hint: '条件成立时执行“条件成立时命令块”。子命令块会显示在主界面的该命令下方，可继续嵌套。',
        fields: [...conditionFields],
      },
      {
        type: 'ifElse',
        label: 'if else',
        hint: '条件成立时执行 thenCommands，否则执行 elseCommands。两个子命令块都显示在主界面该命令下方。',
        fields: [...conditionFields],
      },
      {
        type: 'switch',
        label: 'switch',
        hint: '计算“匹配值”，从上到下按宽松相等匹配各分支，命中后执行该分支命令块并跳出 switch（不穿透）；都不匹配时执行默认分支。分支可增删，子命令块显示在主界面该命令下方，可继续嵌套。',
        fields: [...expressionFields],
      },
      {
        type: 'while',
        label: 'while',
        hint: '每轮先判断条件，成立时执行“循环体”。需要实时查询请用“即时命令结果”；可用“跳出循环”和“继续下一轮”控制流程。每轮可设置“每次循环等待时间”（随机区间毫秒，默认 50~50，设为 0 不等待），用于防止忘记在循环体内添加等待命令导致空转阻塞；该等待在条件成立后、执行循环体前进行，不改变上一条命令结果，可被停止。',
        fields: [...loopConditionFields, ...loopWaitFields],
      },
      {
        type: 'for',
        label: 'for',
        hint: '从起始值开始按步长递增或递减，结束值不包含。计数变量会写入变量表，可在循环体内直接引用；支持“跳出循环”和“继续下一轮”。每轮可设置“每次循环等待时间”（随机区间毫秒，默认 50~50，设为 0 不等待），在确认本轮有效后、执行循环体前等待，可被停止。',
        fields: [
          {
            key: 'name',
            label: '计数变量名',
            type: 'variable',
            allowCreate: true,
            placeholder: '输入或选择变量名，例如 i',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            required: true,
          },
          { key: 'start', label: '起始值（包含）', type: 'number', required: true },
          { key: 'end', label: '结束值（不包含）', type: 'number', required: true },
          { key: 'step', label: '步长', type: 'number', notZero: true, required: true },
          ...loopWaitFields,
        ],
      },
      { type: 'break', label: 'break', hint: '结束当前所在的最内层循环；在 switch 分支内则只跳出 switch 本身。', fields: [] },
      { type: 'continue', label: 'continue', hint: '跳过本轮剩余命令，立即进入下一次循环，只能在循环的命令块中使用。', fields: [] },
      {
        type: 'return',
        label: 'return',
        hint: 'return：普通脚本立即结束整个脚本，跳过剩余命令与剩余循环；函数脚本结束本次调用并把返回值交给调用方（调用命令的结果即该值，写入调用方的上一条命令结果）；不选择返回值时返回空值。函数脚本被直接启动测试时等同于普通脚本立即结束。',
        fields: valueSourceFields({
          sourceOptions: returnValueSourceOptions,
          sourceLabel: '返回值来源',
          literalLabel: '返回值',
          variableLabel: '返回值变量名',
          commandLabel: '返回值即时查询命令',
        }),
      },
      {
        type: 'comment',
        label: '注释',
        hint: '仅用于说明脚本：不执行任何操作、不改变上一条命令结果、不触发长等待统计，也不影响循环或返回。',
        fields: [
          { key: 'text', label: '注释内容', type: 'textarea', placeholder: '输入注释说明，不会被执行' },
        ],
      },
      {
        type: 'showInfo',
        label: '信息框',
        templateHint: true,
        fields: [
          { key: 'message', label: '信息内容', type: 'textarea', templateField: true, required: true, placeholder: '可直接输入文字，也可插入 ${lastResult} 或 ${变量名}' },
        ],
      },
      {
        type: 'showConfirm',
        label: '确认框',
        templateHint: true,
        fields: [
          { key: 'message', label: '确认信息', type: 'textarea', templateField: true, required: true, placeholder: '可直接输入文字，也可插入 ${lastResult} 或 ${变量名}' },
        ],
      },
      {
        type: 'showInput',
        label: '输入框',
        templateHint: true,
        fields: [
          { key: 'message', label: '提示信息', type: 'textarea', templateField: true, required: true, placeholder: '可直接输入文字，也可插入 ${lastResult} 或 ${变量名}' },
          { key: 'defaultValue', label: '默认值', type: 'text', templateField: true, placeholder: '可留空，也支持变量插值' },
        ],
      },
    ],
  },
]

const commandMap = new Map()
for (const group of COMMAND_GROUPS) {
  for (const command of group.commands) commandMap.set(command.type, { ...command, group: group.key })
}

export function getCommandDefinition(type) {
  // 旧脚本中的 setMousePosition 已合并入 moveMouseTo，编辑时按相同参数展示，保存后写回新类型。
  if (type === 'setMousePosition') return commandMap.get('moveMouseTo') || null
  if (MOUSE_MOVE_TYPES.has(type)) return commandMap.get('moveMouseTo') || null
  if (PIXEL_COLOR_TYPES.has(type)) return commandMap.get('getPixelColor') || null
  if (REGION_IMAGE_TYPES.has(type)) return commandMap.get('getRegionImage') || null
  if (OCR_TYPES.has(type)) return commandMap.get('ocrText') || null
  if (FIND_IMAGE_TYPES.has(type)) return commandMap.get('findImageLocation') || null
  return commandMap.get(type) || null
}

// 单个参数字段的默认值（命令目录、组合条件叶子与弹窗新增条件共用同一规则）。
// 只有明确的语义默认（容差、阈值、按键/鼠标键默认项、下拉首项）才填值；
// 普通数字/文本字段默认留空，避免新打开的参数弹窗出现“回填数据”（需要默认值的命令在 defaultParams 中显式设置）。
export function defaultFieldValue(field) {
  if (!field) return undefined
  // 随机数命令及条件/变量即时查询里的随机数字段：与命令默认范围 0~10、整数（0 位小数）保持一致。
  const randomMatch = /^(?:(?:left|right|expression))?([Mm]inValue|[Mm]axValue|[Dd]ecimals)$/.exec(field.key || '')
  if (randomMatch) {
    return ({ minValue: 0, maxValue: 10, decimals: 0 })[randomMatch[1].charAt(0).toLowerCase() + randomMatch[1].slice(1)]
  }
  if (field.key === 'tolerance') return 10 // 颜色相似默认容差
  // 图片相似阈值与「搜索图片位置」的相似度阈值统一默认 85。
  if (field.key === 'threshold' || field.key === 'imageThreshold' || /^(left|right|expression)Threshold$/.test(field.key)) return 85
  if (field.type === 'key') return 65 // A
  if (field.type === 'mouseButton') return 1
  if (field.type === 'caseSensitive') return 1
  if (field.type === 'select') return field.options?.[0]?.value ?? ''
  if (field.type === 'number') return ''
  return ''
}

export function defaultParams(type) {
  const definition = getCommandDefinition(type)
  const params = {}
  if (!definition) return params
  const fields = definition.fields || []
  const hasCondition = fields.some((field) => field.column)
  for (const field of fields) {
    // 条件类命令的条件字段统一写入 params.condition 组合条件树，不再在顶层生成旧版扁平字段。
    if (hasCondition && field.column) continue
    params[field.key] = defaultFieldValue(field)
  }
  if (type === 'callScript') {
    params.args = []
  }
  if (hasCondition) {
    // 新条件只填语义默认（左右值来源默认固定值、比较方式默认 ==），左右值本身留空。
    const leafFields = fields.filter((field) => field.column)
    const leaf = {}
    for (const field of leafFields) leaf[field.key] = defaultFieldValue(field)
    params.condition = { logic: 'and', items: [leaf] }
  }
  if (type === 'while') {
    params.loopWaitMinMs = 50
    params.loopWaitMaxMs = 50
  }
  if (type === 'for') {
    params.loopWaitMinMs = 50
    params.loopWaitMaxMs = 50
  }
  if (type === 'setMouseJitter') {
    params.radius = 0
  }
  if (type === 'getWindowBase') {
    params.windowName = ''
    params.windowProcess = ''
  }
  if (type === 'wait') {
    params.minMs = 500
    params.maxMs = 3000
  }
  if (type === 'randomNumber') {
    params.minValue = 0
    params.maxValue = 10
    params.decimals = 0
  }
  if (type === 'setRandomLongRest') {
    params.triggerMode = 'time'
    params.restMinMinutes = 3
    params.restMaxMinutes = 8
    params.timeMinMinutes = 15
    params.timeMaxMinutes = 45
    params.commandMin = 200
    params.commandMax = 1000
  }
  if (type === 'setMouseOvershoot') {
    params.enabled = 1
    params.minPx = 2
    params.maxPx = 6
  }
  // 键鼠参数命令的默认值与 SDK 文档及 native 后端初始值保持一致
  // （脚本未插入这些命令时也按同一组默认值运行）。
  if (type === 'setKeyDelay') {
    params.mind = 30
    params.maxd = 100
  }
  if (type === 'setInputStringInterval') {
    params.mind = 60
    params.maxd = 200
  }
  if (type === 'setMouseButtonDelay') {
    params.mind = 30
    params.maxd = 100
  }
  if (type === 'setMouseMovementDelay') {
    params.mind = 4
    params.maxd = 8
  }
  if (type === 'setMouseMovementSpeed') {
    params.speedvalue = 7
  }
  if (type === 'setMouseMovementMode') {
    params.mode = 1
  }
  return params
}

function mouseButtonName(value) {
  return ({ 1: '左键', 2: '右键', 3: '中键' })[Number(value)] || `按键${value}`
}

function shortText(value, max = 24) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

// ── 结构化摘要片段 ─────────────────────────────────────────
// 每个片段 { text, kind }，kind='value' 表示具体值（渲染成淡蓝），'text' 为普通说明文字。
// 这样命令行的描述与值能分色显示，且哪里是值由代码精确指定，不会被正则误判。
const t = (text) => ({ text: String(text ?? ''), kind: 'text' })
const v = (value) => ({ text: String(value ?? ''), kind: 'value' })
// 带图片预览元数据的值片段：摘要悬停时可加载对应图片对象。
const imageValue = (value, max = 46) => {
  const text = String(value ?? '')
  const name = extractImageName(text, { allowLegacy: true })
  return name ? { text: shortText(text, max), kind: 'value', previewImage: name } : null
}
const literalValue = (value, max = 24) => imageValue(value, Math.max(max, 46)) || v(shortText(value, max))
const concat = (...groups) => groups.flat()
// 多字段命令摘要的可选换行点：单行展示时该片段是字段间的空格，换行时改为 <br>。
// text 带上空格后，commandSummaryText 的完整摘要也自带字段分隔，不会粘连。
const br = () => ({ text: ' ', kind: 'break' })
const field = (label, ...valueSegs) => concat([t(`${label}: `)], valueSegs)
const lines = (...groups) => groups.flatMap((group, index) => (index ? [br()] : []).concat(group))
const textOf = (segments) => segments.map((s) => s.text).join('')

// 脚本 ID → 当前名称的查表函数（由自定义脚本页注入），仅用于摘要展示与脚本重命名后的刷新型显示。
let scriptNameLookup = null
export function setScriptNameLookup(lookup) {
  scriptNameLookup = typeof lookup === 'function' ? lookup : null
}
function scriptDisplayName(scriptId, fallback = '') {
  const id = String(scriptId ?? '').trim()
  let name = ''
  if (id && scriptNameLookup) {
    try { name = String(scriptNameLookup(id) || '') } catch (_) { name = '' }
  }
  return name || String(fallback ?? '').trim() || id || '?'
}

// 取值来源摘要（设置变量 / 设置参数 / 返回共用）。
function valueSourceSegments(p) {
  if (p.source === 'literal') return [t('固定值 '), literalValue(p.literal)]
  if (p.source === 'variable') return [t('变量 '), v(p.variable || '?')]
  if (p.source === 'command') return queryCommandSegments(p.command, p, '')
  if (p.source === 'lastResult') return [t('上一条命令结果')]
  if (!p.source || p.source === 'none') return [t('空值')]
  return [t(variableSourceLabel(p.source))]
}

// 调用函数脚本时的参数摘要。
function callArgsText(args) {
  const list = Array.isArray(args) ? args.filter((arg) => arg && arg.source && arg.source !== 'unset' && arg.source !== 'none') : []
  if (!list.length) return ''
  const parts = list.map((arg) => {
    const name = String(arg.name ?? '?')
    if (arg.source === 'literal') return `${name}=${shortText(arg.literal, 14)}`
    if (arg.source === 'variable') return `${name}=变量 ${arg.variable || '?'}`
    if (arg.source === 'lastResult') return `${name}=上一条结果`
    return `${name}=?`
  })
  return shortText(parts.join('，'), 72)
}

function variableSourceLabel(source) {
  return ({
    lastResult: '上一条命令结果',
    literal: '固定值',
    variable: '其它变量',
    command: '即时命令结果',
  })[source] || source || '未知来源'
}

function pixelCoordSegments(params, prefix = '') {
  // 与 coordFields 的字段命名一致：空 prefix 用小写 coordX，带 prefix 用 leftCoordX 等。
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const source = params[k('CoordSource')] || 'literal'
  if (source === 'variable') return [t('变量 '), v(params[k('CoordVariable')] || '?')]
  return [v(`${params[k('CoordX')] ?? 0},${params[k('CoordY')] ?? 0}`)]
}

// 区域对象摘要：固定区域对象、区域变量或单独填写的 X1/Y1/X2/Y2。prefix 用于条件/变量里的即时查询字段（left/right/expression）。
function regionSummarySegments(params, prefix = '') {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const source = params[k('RegionSource')] || 'region'
  if (source === 'variable') return [t('变量 '), v(params[k('RegionVariable')] || '?')]
  if (source === 'coord') {
    const x1 = params[k('RegionX1')] ?? 0
    const y1 = params[k('RegionY1')] ?? 0
    const x2 = params[k('RegionX2')] ?? 0
    const y2 = params[k('RegionY2')] ?? 0
    return [v(`(${x1},${y1})-(${x2},${y2})`)]
  }
  return [v(shortText(params[k('RegionObject')] || '{}', 46))]
}

function imagePositionLabel(position) {
  return position === 'center' ? '中心坐标' : '左上角坐标'
}

// 搜索图片位置的预期图片摘要：固定值（图片对象，带悬停预览信息）或变量。
function imageParamSegments(params, prefix = '') {
  const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
  const source = params[k('ImageSource')] || 'literal'
  if (source === 'variable') return [t('变量 '), v(params[k('ImageVariable')] || '?')]
  const imageRaw = params[k('Image')] || '?'
  return [literalValue(imageRaw)]
}

// 移动鼠标坐标摘要：固定 x/y、变量或对象字面量。
function moveCoordSegments(params) {
  const source = params.coordSource || 'literal'
  if (source === 'variable') return [t('变量 '), v(params.coordVariable || '?')]
  if (source === 'object') return [t('坐标对象 '), v(shortText(params.coordObject || '{}'))]
  return [v(`${params.x ?? 0},${params.y ?? 0}`)]
}

function queryCommandSegments(type, params = {}, prefix = '') {
  // 设置变量的即时查询命令比条件查询多「获取窗口基点」，这里用合并后的选项查标签。
  const option = valueCommandOptions.find((item) => item.value === type)
  const base = option?.label || type || '未知命令'
  if (type === 'isKeyPressed') return [t(`${base} `), v(vkDisplayName(params.key))]
  if (type === 'isMouseButtonPressed') return [t(base), v(mouseButtonName(params.mbtn))]
  if (type === 'getPixelColor' || type === 'getRelativePixelColor') return [t(`${base} `), ...pixelCoordSegments(params, prefix)]
  if (type === 'getRegionImage' || type === 'getRelativeRegionImage'
    || type === 'ocrText' || type === 'ocrRelativeText') {
    return lines([t(base)], field(prefix ? '区域' : (type === 'getRelativeRegionImage' || type === 'ocrRelativeText' ? '窗口内区域' : '区域'), ...regionSummarySegments(params, prefix)))
  }
  if (type === 'findImageLocation' || type === 'findRelativeImageLocation') {
    const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
    return lines(
      field(base, ...imageParamSegments(params, prefix)),
      field('搜索区域', ...regionSummarySegments(params, prefix)),
      field('返回坐标类型', v(imagePositionLabel(params[k('Position')]))),
      field('阈值', v(params[k('Threshold')] ?? 85))
    )
  }
  if (type === 'getWindowBase') return [t(`${base} `), v(shortText(params.windowName || '?'))]
  if (type === 'randomNumber') {
    const k = (name) => prefix ? `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}` : name
    const decimals = Number(params[k('decimals')]) || 0
    return [t('随机数 '), v(`${params[k('minValue')] ?? 0}~${params[k('maxValue')] ?? 10}`), t(decimals > 0 ? `（${decimals} 位小数）` : '（整数）')]
  }
  if (type === 'isScriptExists') {
    // 空 prefix 时字段名是 scriptId/scriptName，带 prefix 时是 leftScriptId 等。
    const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
    const name = scriptDisplayName(params[k('ScriptId')], params[k('ScriptName')])
    return [t(`${base} `), v(shortText(name))]
  }
  if (type === 'isProgramRunning') {
    const k = (name) => prefix ? `${prefix}${name}` : name.charAt(0).toLowerCase() + name.slice(1)
    return [t(`${base} `), v(shortText(params[k('ProgramPath')] || '?', 60))]
  }
  return [t(base)]
}

function conditionQueryLabelSegments(params, side) {
  return queryCommandSegments(params[`${side}Command`], params, side)
}

function conditionOperandSegments(params, side) {
  const source = params[`${side}Source`]
  if (source === 'lastResult') return [t('上一条结果')]
  if (source === 'variable') return [t('变量 '), v(params[`${side}Variable`] || '?')]
  if (source === 'command') return conditionQueryLabelSegments(params, side)
  return [t('固定值 '), literalValue(params[`${side}Literal`] || '')]
}

function expressionOperandSegments(params) {
  const source = params.expressionSource
  if (source === 'variable') return [t('变量 '), v(params.expressionVariable || '?')]
  if (source === 'command') return queryCommandSegments(params.expressionCommand, params, 'expression')
  if (source === 'literal') return [t('固定值 '), literalValue(params.expressionLiteral || '')]
  return [t('上一条结果')]
}

function operatorLabel(operator) {
  return conditionOperatorOptions.find((item) => item.value === operator)?.label || operator || '等于'
}

function loopWaitSummarySegments(params) {
  const hasMin = params.loopWaitMinMs !== undefined && params.loopWaitMinMs !== null && params.loopWaitMinMs !== ''
  const hasMax = params.loopWaitMaxMs !== undefined && params.loopWaitMaxMs !== null && params.loopWaitMaxMs !== ''
  if (!hasMin && !hasMax) return []
  const lo = Number(params.loopWaitMinMs)
  const hi = Number(params.loopWaitMaxMs)
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || (lo <= 0 && hi <= 0)) return []
  return [t(lo === hi ? `（每轮等待 ${lo}ms）` : `（每轮等待 ${lo}~${hi}ms）`)]
}

function conditionLeafSummarySegments(params) {
  const operator = params.operator || '=='
  const left = conditionOperandSegments(params, 'left')
  if (operator === 'isTrue') return concat(left, [t(' 为真')])
  if (operator === 'isFalse') return concat(left, [t(' 为假')])
  const segs = concat(left, [t(` ${operatorLabel(operator)} `)], conditionOperandSegments(params, 'right'))
  if (operator === 'imageSimilar' || operator === 'imageNotSimilar') {
    segs.push(t(`（阈值 ${params.imageThreshold ?? 85}）`))
  }
  return segs
}

function isConditionGroupNode(node) {
  return !!node && typeof node === 'object' && !Array.isArray(node)
    && (Object.prototype.hasOwnProperty.call(node, 'items') || Object.prototype.hasOwnProperty.call(node, 'logic'))
}

// 组合条件摘要：AND 用「且」、OR 用「或」，嵌套的多条件子组加括号，如 (A 且 B) 或 C。
function conditionNodeSummarySegments(node) {
  if (!isConditionGroupNode(node)) return conditionLeafSummarySegments(node && typeof node === 'object' ? node : {})
  const items = Array.isArray(node.items) ? node.items : []
  if (!items.length) return [t('（空条件）')]
  const joiner = node.logic === 'or' ? ' 或 ' : ' 且 '
  const out = []
  items.forEach((item, index) => {
    if (index > 0) out.push(t(joiner))
    let segs = conditionNodeSummarySegments(item)
    if (isConditionGroupNode(item) && Array.isArray(item.items) && item.items.length > 1) {
      segs = [t('('), ...segs, t(')')]
    }
    out.push(...segs)
  })
  return out
}

function conditionSummarySegments(params) {
  if (params && params.condition && typeof params.condition === 'object') {
    return conditionNodeSummarySegments(params.condition)
  }
  return conditionLeafSummarySegments(params || {})
}

export function commandSummarySegments(command) {
  const p = command.params || {}
  switch (command.type) {
    case 'keyPress': return [t('点击按键 '), v(vkDisplayName(p.key))]
    case 'keyDown': return [t('按下按键 '), v(vkDisplayName(p.key))]
    case 'keyUp': return [t('释放按键 '), v(vkDisplayName(p.key))]
    case 'isKeyPressed': return [t('查询按键 '), v(vkDisplayName(p.key)), t(' 是否按下')]
    case 'inputString': return [t('输入字符串 '), v(`"${p.str ?? ''}"`)]
    case 'releaseAllKeys': return [t('释放所有按键')]
    case 'mouseClick': return [t('点击鼠标'), v(mouseButtonName(p.mbtn))]
    case 'mouseDown': return [t('按下鼠标'), v(mouseButtonName(p.mbtn))]
    case 'mouseUp': return [t('释放鼠标'), v(mouseButtonName(p.mbtn))]
    case 'isMouseButtonPressed': return [t('查询鼠标'), v(mouseButtonName(p.mbtn)), t(' 是否按下')]
    case 'releaseAllMouseButtons': return [t('释放所有鼠标键')]
    case 'moveMouseTo': return lines([t('移动鼠标到')], field('坐标', ...moveCoordSegments(p)))
    case 'moveMouseRelative': return lines([t('相对鼠标移动鼠标')], field('坐标', ...moveCoordSegments(p)))
    case 'moveMouseRelativeToBase': return lines([t('相对基点移动鼠标')], field('窗口内坐标', ...moveCoordSegments(p)))
    case 'getMouseX': return [t('获取鼠标 X 坐标')]
    case 'getMouseY': return [t('获取鼠标 Y 坐标')]
    case 'getWindowBase': return [t('获取窗口基点 '), v(shortText(p.windowName || '?'))]
    case 'setBaseCoord': return lines([t('设置窗口基点')], field('窗口内坐标', ...moveCoordSegments(p)))
    case 'setMouseJitter': return [t('设置鼠标落点偏移 半径 '), v(p.radius ?? 0), t(' 像素')]
    case 'getPixelColor': return lines([t('取点颜色')], field('坐标', ...pixelCoordSegments(p, '')))
    case 'getRelativePixelColor': return lines([t('相对取点颜色')], field('窗口内坐标', ...pixelCoordSegments(p, '')))
    case 'getRegionImage': return lines([t('取区域图片')], field('区域', ...regionSummarySegments(p)))
    case 'getRelativeRegionImage': return lines([t('相对取区域图片（窗口内区域）')], field('窗口内区域', ...regionSummarySegments(p)))
    case 'ocrText': return lines([t('文字识别')], field('区域', ...regionSummarySegments(p)))
    case 'ocrRelativeText': return lines([t('相对文字识别（窗口内区域）')], field('窗口内区域', ...regionSummarySegments(p)))
    case 'findImageLocation': {
      return lines(
        field('搜索图片', ...imageParamSegments(p)),
        field('搜索区域', ...regionSummarySegments(p)),
        field('返回坐标类型', v(imagePositionLabel(p.position))),
        field('阈值', v(p.threshold ?? 85))
      )
    }
    case 'findRelativeImageLocation': {
      return lines(
        field('相对搜索图片', ...imageParamSegments(p)),
        field('搜索区域（窗口内区域）', ...regionSummarySegments(p)),
        field('返回坐标类型', v(imagePositionLabel(p.position))),
        field('阈值', v(p.threshold ?? 85))
      )
    }
    case 'mouseWheel': return [t('滚轮'), v(Number(p.z) < 0 ? '向下' : '向上'), t(' '), v(Math.abs(Number(p.z) || 0)), t(' 格')]
    case 'wait': {
      const min = p.minMs ?? p.durationMs ?? 0
      const max = p.maxMs ?? p.durationMs ?? 0
      if (Number(min) === Number(max)) return [t('等待 '), v(min), t(' 毫秒')]
      return [t('等待随机 '), v(`${min}~${max}`), t(' 毫秒')]
    }
    case 'randomNumber': {
      const decimals = Number(p.decimals) || 0
      const range = `${p.minValue ?? 0}~${p.maxValue ?? 10}`
      return [t('随机数 '), v(range), t(decimals > 0 ? `（${decimals} 位小数）` : '（整数）')]
    }
    case 'setRandomLongRest': {
      const mode = p.triggerMode === 'commands'
        ? `按命令数 ${p.commandMin ?? 0}~${p.commandMax ?? 0} 条`
        : `按时间 ${p.timeMinMinutes ?? 0}~${p.timeMaxMinutes ?? 0} 分钟`
      return [t('设置随机长等待 休息 '), v(`${p.restMinMinutes ?? 0}~${p.restMaxMinutes ?? 0}`), t(' 分钟，'), v(mode)]
    }
    case 'getCapsLock': return [t('查询 CapsLock 状态')]
    case 'getNumLock': return [t('查询 NumLock 状态')]
    case 'setCaseSensitive': return [t('设置大小写敏感：'), v(Number(p.cs) ? '开启' : '关闭')]
    case 'setKeyDelay': return [t('设置按键延迟 '), v(`${p.mind}~${p.maxd}`), t(' 毫秒')]
    case 'setInputStringInterval': return [t('设置输入字符串间隔 '), v(`${p.mind}~${p.maxd}`), t(' 毫秒')]
    case 'setMouseButtonDelay': return [t('设置鼠标按键延迟 '), v(`${p.mind}~${p.maxd}`), t(' 毫秒')]
    case 'setMouseMovementDelay': return [t('设置鼠标移动延迟 '), v(`${p.mind}~${p.maxd}`), t(' 毫秒')]
    case 'setMouseMovementSpeed': return [t('设置鼠标移动速度 '), v(p.speedvalue)]
    case 'setMouseMovementMode': return [t('设置鼠标移动模式 '), v(MOVEMENT_MODE_NAMES[Number(p.mode)] || String(p.mode ?? ''))]
    case 'setMouseOvershoot': return [t('设置鼠标过冲修正 '), v(Number(p.enabled) ? '开启' : '关闭'), t(' '), v(`${p.minPx ?? 0}~${p.maxPx ?? 0}`), t(' 像素')]
    case 'if': return concat([t('如果 ')], conditionSummarySegments(p))
    case 'ifElse': return concat([t('如果 ')], conditionSummarySegments(p))
    case 'while': return concat([t('当 ')], conditionSummarySegments(p), [t(' 时循环')], loopWaitSummarySegments(p))
    case 'switch': {
      const cases = Array.isArray(command.cases) ? command.cases : []
      const parts = cases.flatMap((item) => [t('当 '), v(shortText(item?.value ?? ''))])
      const defaultSegs = Array.isArray(command.defaultCommands) && command.defaultCommands.length ? [t(' / 默认')] : []
      return concat([t('switch 匹配 ')], expressionOperandSegments(p), [t('：')],
        parts.length ? parts : [t('空分支')], defaultSegs)
    }
    case 'for': {
      const name = p.name || '?'
      const start = p.start ?? 0
      const end = p.end ?? 0
      const stepValue = Number(p.step)
      const step = Number.isFinite(stepValue) ? stepValue : 1
      return concat([t('for '), v(name), t('：从 '), v(start), t(' 到 '), v(end), t('（不含 '), v(end), t('），步长 '), v(step)], loopWaitSummarySegments(p))
    }
    case 'break': return [t('跳出循环')]
    case 'continue': return [t('继续下一轮')]
    case 'return': {
      const p = command.params || {}
      if (!p.source || p.source === 'none') return [t('return 空值')]
      return concat([t('return ')], valueSourceSegments(p))
    }
    case 'comment': return [t('// '), t(shortText(command.params?.text || '', 120))]
    case 'isProgramRunning': {
      const p = command.params || {}
      return [t('查询程序 '), v(shortText(p.programPath || '?', 60)), t(' 是否已启动')]
    }
    case 'launchProgram': {
      const p = command.params || {}
      const segs = [t('启动程序 '), v(shortText(p.programPath || '?', 80))]
      if (p.args) segs.push(t(' 参数 '), v(shortText(p.args, 40)))
      if (p.workingDir) segs.push(t(' 工作目录 '), v(shortText(p.workingDir, 40)))
      return segs
    }
    case 'isScriptExists': {
      const p = command.params || {}
      return [t('查询脚本 '), v(shortText(scriptDisplayName(p.scriptId, p.scriptName))), t(' 是否存在')]
    }
    case 'setVariable': {
      const head = [t('设置变量 '), v(p.name || '?'), t(' = ')]
      return concat(head, valueSourceSegments(p))
    }
    case 'setParam': {
      const head = [t('设置参数 '), v(p.name || '?'), t(' = ')]
      return concat(head, valueSourceSegments(p))
    }
    case 'callScript': {
      const p = command.params || {}
      const head = [t('调用函数脚本 '), v(scriptDisplayName(p.scriptId, p.scriptName))]
      const argsText = callArgsText(p.args)
      return argsText ? concat(head, [t('（'), v(argsText), t('）')]) : head
    }
    case 'showInfo': return [t('信息框：'), v(shortText(p.message))]
    case 'showConfirm': return [t('确认框：'), v(shortText(p.message))]
    case 'showInput': return [t('输入框：'), v(shortText(p.message))]
    default: return [t(command.type)]
  }
}

// ── 简洁界面（命令块）展示元数据 ─────────────────────────────
// 只影响渲染，不参与 AST、执行与存储。白名单之外的命令在简洁界面仍独占整行。
export const COMPACT_COMMAND_TYPES = new Set([
  'keyPress', 'keyDown', 'keyUp', 'releaseAllKeys',
  'mouseClick', 'mouseDown', 'mouseUp', 'releaseAllMouseButtons', 'mouseWheel',
  'moveMouseTo', 'moveMouseRelative', 'moveMouseRelativeToBase',
  'wait',
])

export function isCompactCommand(type) {
  return COMPACT_COMMAND_TYPES.has(type)
}

function mouseButtonShort(value) {
  return ({ 1: '左', 2: '右', 3: '中', 4: '上滚', 5: '下滚' })[Number(value)] || ''
}

function signedNumber(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return n > 0 ? `+${n}` : String(n)
}

function moveCoordCompactParam(params, signed) {
  const source = params.coordSource || 'literal'
  if (source === 'variable') return `变量 ${params.coordVariable || '?'}`
  if (source === 'object') return shortText(params.coordObject || '{}', 18)
  return signed
    ? `${signedNumber(params.x)},${signedNumber(params.y)}`
    : `${params.x ?? 0},${params.y ?? 0}`
}

// 返回 { icon, button, direction, param, tone }，param 为纯文字，不套色块。
export function compactCommandView(command) {
  const p = command?.params || {}
  const type = command?.type
  switch (type) {
    case 'keyPress':
    case 'keyDown':
    case 'keyUp':
      return {
        icon: { keyPress: 'key-press', keyDown: 'key-down', keyUp: 'key-up' }[type],
        param: String(vkDisplayName(p.key) ?? ''),
        tone: 'key',
      }
    case 'releaseAllKeys':
      return { icon: 'key-up', param: '所有', tone: 'key' }
    case 'mouseClick':
    case 'mouseDown':
    case 'mouseUp': {
      const mbtn = Number(p.mbtn)
      if (mbtn === 4 || mbtn === 5) {
        return {
          icon: 'mouse-wheel',
          direction: mbtn === 5 ? 'down' : 'up',
          param: '1',
          tone: 'mouse',
        }
      }
      return {
        icon: { mouseClick: 'mouse-click', mouseDown: 'mouse-down', mouseUp: 'mouse-up' }[type],
        button: mbtn || 1,
        param: mouseButtonShort(mbtn),
        tone: 'mouse',
      }
    }
    case 'releaseAllMouseButtons':
      return { icon: 'mouse-up', param: '所有', tone: 'mouse' }
    case 'mouseWheel': {
      const z = Number(p.z)
      return {
        icon: 'mouse-wheel',
        direction: z < 0 ? 'down' : 'up',
        param: String(Math.abs(z) || 0),
        tone: 'mouse',
      }
    }
    case 'moveMouseTo':
      return { icon: 'move-set', param: moveCoordCompactParam(p, false), tone: 'mouse' }
    case 'moveMouseRelative':
      return { icon: 'move-rel', param: moveCoordCompactParam(p, true), tone: 'mouse' }
    case 'moveMouseRelativeToBase':
      return { icon: 'move-rel', param: moveCoordCompactParam(p, true), tone: 'mouse' }
    case 'wait': {
      const min = p.minMs ?? p.durationMs ?? 0
      const max = p.maxMs ?? p.durationMs ?? 0
      return {
        icon: 'wait',
        param: Number(min) === Number(max) ? `${min}ms` : `${min}~${max}ms`,
        tone: 'other',
      }
    }
    default:
      return { icon: 'code', param: '', tone: 'other' }
  }
}

// 常规界面复用同一批图标，只缩小尺寸并保留分类色；未指定分类的命令统一深灰。
export function commandTone(type) {
  if (isBranchCommand(type)) return 'branch'
  if (!isCompactCommand(type)) return 'neutral'
  const tones = {
    keyPress: 'key', keyDown: 'key', keyUp: 'key', releaseAllKeys: 'key',
    mouseClick: 'mouse', mouseDown: 'mouse', mouseUp: 'mouse',
    releaseAllMouseButtons: 'mouse', mouseWheel: 'mouse',
    moveMouseTo: 'mouse', moveMouseRelative: 'mouse', moveMouseRelativeToBase: 'mouse',
    wait: 'other',
  }
  return tones[type] || 'neutral'
}

// 纯文本版本（供需要字符串的场景复用），语义与片段拼接一致。
export function commandSummaryText(command) {
  return textOf(commandSummarySegments(command))
}

// 兼容旧调用：仍返回纯文本字符串。
export function commandSummary(command) {
  return commandSummaryText(command)
}
