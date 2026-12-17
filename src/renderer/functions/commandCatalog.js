import { vkDisplayName } from './keyboard'

const keyField = { key: 'key', label: '按键', type: 'key', required: true }
const mouseButtonField = { key: 'mbtn', label: '鼠标键', type: 'mouseButton', required: true }
const xField = { key: 'x', label: 'X 坐标', type: 'number', required: true }
const yField = { key: 'y', label: 'Y 坐标', type: 'number', required: true }
const delayRangeFields = [
  { key: 'mind', label: '最小延迟（毫秒）', type: 'number', min: 0, required: true },
  { key: 'maxd', label: '最大延迟（毫秒）', type: 'number', min: 0, required: true },
]

const variableSourceOptions = [
  { value: 'lastResult', label: '上一条命令结果' },
  { value: 'literal', label: '固定值' },
  { value: 'variable', label: '其它变量' },
  { value: 'command', label: '即时命令结果' },
]
const variableNamePattern = '^[A-Za-z_][A-Za-z0-9_]*$'
const variableNameMessage = '变量名只能包含字母、数字和下划线，且不能以数字开头'

// 三个输出弹窗统一使用模板插值：${lastResult} 与 ${变量名}。
// 参数弹窗只提供可点击插入的变量按钮，不再保存额外的“来源”字段。

const conditionValueSourceOptions = [
  { value: 'lastResult', label: '上一条命令结果' },
  { value: 'literal', label: '固定值' },
  { value: 'variable', label: '变量' },
  { value: 'command', label: '即时命令结果' },
]
// 循环条件里 lastResult 每轮都会被循环体改写，放到最后并加 warning。
const loopConditionValueSourceOptions = [
  { value: 'literal', label: '固定值' },
  { value: 'variable', label: '变量' },
  { value: 'command', label: '即时命令结果' },
  { value: 'lastResult', label: '上一条命令结果（谨慎使用）' },
]
// condition 只允许调用无副作用查询命令，避免判断时弹窗或移动鼠标。
const conditionQueryOptions = [
  { value: 'getMouseX', label: '获取鼠标 X 坐标' },
  { value: 'getMouseY', label: '获取鼠标 Y 坐标' },
  { value: 'getCapsLock', label: '查询 CapsLock 状态' },
  { value: 'getNumLock', label: '查询 NumLock 状态' },
  { value: 'isKeyPressed', label: '查询按键是否按下' },
  { value: 'isMouseButtonPressed', label: '查询鼠标键是否按下' },
]
const conditionOperatorOptions = [
  { value: '==', label: '等于（宽松）' },
  { value: '!=', label: '不等于（宽松）' },
  { value: '===', label: '严格等于' },
  { value: '!==', label: '严格不等于' },
  { value: '>', label: '大于' },
  { value: '>=', label: '大于等于' },
  { value: '<', label: '小于' },
  { value: '<=', label: '小于等于' },
  { value: 'isTrue', label: '为真' },
  { value: 'isFalse', label: '为假' },
  { value: 'contains', label: '包含' },
]
const LOOP_LAST_RESULT_WARNING = '循环中谨慎使用“上一条命令结果”：每轮判断读取的是循环体最后一条命令的结果，而不是进入循环前那条命令的结果，容易误判或死循环。需要每次重新获取鼠标位置、按键状态时，请改用“即时命令结果”。'

function buildConditionFields(isLoop) {
  const sourceOptions = isLoop ? loopConditionValueSourceOptions : conditionValueSourceOptions
  const noUnaryOperator = { key: 'operator', not: ['isTrue', 'isFalse'] }
  return [
    { key: 'leftSource', label: '左值来源', type: 'select', options: sourceOptions, required: true },
    { key: 'leftLiteral', label: '左值', type: 'text', visibleWhenAll: [{ key: 'leftSource', value: 'literal' }], required: true },
    {
      key: 'leftVariable',
      label: '左值变量名',
      type: 'text',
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
    { key: 'operator', label: '比较方式', type: 'select', options: conditionOperatorOptions, required: true },
    { key: 'rightSource', label: '右值来源', type: 'select', options: sourceOptions, required: true },
    {
      key: 'rightLiteral',
      label: '右值',
      type: 'text',
      visibleWhenAll: [{ key: 'rightSource', value: 'literal' }, noUnaryOperator],
      required: true,
    },
    {
      key: 'rightVariable',
      label: '右值变量名',
      type: 'text',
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

// switch 的匹配表达式：复用条件单侧操作数的来源（上一条结果/固定值/变量/即时查询），
// 字段名统一用 expression 前缀，与执行器 operandValue(p, 'expression', ...) 对应。
const expressionFields = [
  { key: 'expressionSource', label: '匹配值来源', type: 'select', options: conditionValueSourceOptions, required: true },
  { key: 'expressionLiteral', label: '匹配值', type: 'text', visibleWhenAll: [{ key: 'expressionSource', value: 'literal' }], required: true },
  {
    key: 'expressionVariable',
    label: '匹配值变量名',
    type: 'text',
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
]

// 三个移动命令共用一个插入入口和参数弹窗，但保存时仍使用各自的 AST 类型。
export const MOUSE_MOVE_TYPES = new Set(['moveMouseTo', 'setMousePosition', 'moveMouseRelative'])

export const MOUSE_MOVE_MODE_OPTIONS = [
  {
    value: 'moveMouseTo',
    label: '移动鼠标到',
    hint: '按绝对坐标移动，鼠标会沿轨迹分步到达目标位置；移动速度设置对它生效。',
  },
  {
    value: 'setMousePosition',
    label: '设置鼠标位置',
    hint: '按绝对坐标直接定位，最终位置与“移动鼠标到”相同；保留此方式用于兼容原命令。',
  },
  {
    value: 'moveMouseRelative',
    label: '相对移动鼠标',
    hint: 'X、Y 表示相对当前位置的位移，鼠标会瞬时移动，没有轨迹；移动速度设置对它无效。',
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
      { type: 'moveMouseTo', label: '移动鼠标到', fields: [xField, yField], modeSelector: true },
      { type: 'mouseWheel', label: '滚动鼠标滚轮', fields: [{ key: 'z', label: '滚动格数（正数向上，负数向下）', type: 'number', required: true }] },
    ],
  },
  {
    key: 'other',
    label: '其它命令',
    commands: [
      { type: 'wait', label: '等待', fields: [{ key: 'durationMs', label: '等待时间（毫秒）', type: 'number', min: 0, required: true }] },
      { type: 'getCapsLock', label: '查询 CapsLock 状态', fields: [] },
      { type: 'getNumLock', label: '查询 NumLock 状态', fields: [] },
      { type: 'setCaseSensitive', label: '设置大小写敏感', fields: [{ key: 'cs', label: '大小写敏感', type: 'caseSensitive', required: true }] },
      { type: 'isKeyPressed', label: '查询按键是否按下', fields: [keyField] },
      { type: 'setKeyDelay', label: '设置按键延迟', fields: delayRangeFields },
      { type: 'setInputStringInterval', label: '设置输入字符串间隔', fields: delayRangeFields },
      { type: 'isMouseButtonPressed', label: '查询鼠标键是否按下', fields: [mouseButtonField] },
      { type: 'getMouseX', label: '获取鼠标 X 坐标', fields: [] },
      { type: 'getMouseY', label: '获取鼠标 Y 坐标', fields: [] },
      { type: 'setMouseButtonDelay', label: '设置鼠标按键延迟', fields: delayRangeFields },
      { type: 'setMouseMovementDelay', label: '设置鼠标移动延迟', fields: delayRangeFields },
      { type: 'setMouseMovementSpeed', label: '设置鼠标移动速度', fields: [{ key: 'speedvalue', label: '速度等级（1-10）', type: 'number', min: 1, max: 10, required: true }] },
    ],
  },
  {
    key: 'program',
    label: '编程命令',
    commands: [
      {
        type: 'setVariable',
        label: '设置变量',
        fields: [
          { key: 'source', label: '来源', type: 'select', options: variableSourceOptions, required: true },
          {
            key: 'name',
            label: '变量名',
            type: 'text',
            placeholder: '例如 xPos',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            required: true,
          },
          {
            key: 'literal',
            label: '固定值',
            type: 'text',
            placeholder: '支持 123、true、false 或普通文本',
            visibleWhen: { key: 'source', value: 'literal' },
            required: true,
          },
          {
            key: 'variable',
            label: '来源变量名',
            type: 'text',
            placeholder: '例如 lastX',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            visibleWhen: { key: 'source', value: 'variable' },
            required: true,
          },
          {
            key: 'command',
            label: '即时查询命令',
            type: 'select',
            options: conditionQueryOptions,
            visibleWhen: { key: 'source', value: 'command' },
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
        hint: '每轮先判断条件，成立时执行“循环体”。需要实时查询请用“即时命令结果”；可用“跳出循环”和“继续下一轮”控制流程。',
        fields: [...loopConditionFields],
      },
      {
        type: 'for',
        label: 'for',
        hint: '从起始值开始按步长递增或递减，结束值不包含。计数变量会写入变量表，可在循环体内直接引用；支持“跳出循环”和“继续下一轮”。',
        fields: [
          {
            key: 'name',
            label: '计数变量名',
            type: 'text',
            placeholder: '例如 i',
            pattern: variableNamePattern,
            patternMessage: variableNameMessage,
            required: true,
          },
          { key: 'start', label: '起始值（包含）', type: 'number', required: true },
          { key: 'end', label: '结束值（不包含）', type: 'number', required: true },
          { key: 'step', label: '步长', type: 'number', notZero: true, required: true },
        ],
      },
      { type: 'break', label: 'break', hint: '结束当前所在的最内层循环；在 switch 分支内则只跳出 switch 本身。', fields: [] },
      { type: 'continue', label: 'continue', hint: '跳过本轮剩余命令，立即进入下一次循环，只能在循环的命令块中使用。', fields: [] },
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
  if (MOUSE_MOVE_TYPES.has(type)) return commandMap.get('moveMouseTo') || null
  return commandMap.get(type) || null
}

export function defaultParams(type) {
  const definition = getCommandDefinition(type)
  const params = {}
  if (!definition) return params
  for (const field of definition.fields) {
    if (field.type === 'key') params[field.key] = 65 // A
    else if (field.type === 'mouseButton') params[field.key] = 1
    else if (field.type === 'caseSensitive') params[field.key] = 1
    else if (field.type === 'select') params[field.key] = field.options?.[0]?.value ?? ''
    else if (field.type === 'textarea' || field.type === 'text') params[field.key] = ''
    else params[field.key] = field.min !== undefined ? field.min : 0
  }
  if (type === 'if' || type === 'ifElse') {
    params.leftSource = 'lastResult'
    params.operator = '=='
    params.rightSource = 'literal'
  }
  if (type === 'while') {
    params.leftSource = 'command'
    params.leftCommand = 'getMouseX'
    params.operator = '<'
    params.rightSource = 'literal'
    params.rightLiteral = '1000'
  }
  if (type === 'for') {
    params.name = 'i'
    params.start = 0
    params.end = 10
    params.step = 1
  }
  if (type === 'switch') {
    params.expressionSource = 'lastResult'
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

function variableSourceLabel(source) {
  return ({
    lastResult: '上一条命令结果',
    literal: '固定值',
    variable: '其它变量',
    command: '即时命令结果',
  })[source] || source || '未知来源'
}

function queryCommandLabel(type, params = {}) {
  const option = conditionQueryOptions.find((item) => item.value === type)
  const base = option?.label || type || '未知命令'
  if (type === 'isKeyPressed') return `${base} ${vkDisplayName(params.key)}`
  if (type === 'isMouseButtonPressed') return `${base}${mouseButtonName(params.mbtn)}`
  return base
}

function conditionQueryLabel(params, side) {
  return queryCommandLabel(params[`${side}Command`], {
    key: params[`${side}Key`],
    mbtn: params[`${side}Mbtn`],
  })
}

function conditionOperandText(params, side) {
  const source = params[`${side}Source`]
  if (source === 'lastResult') return '上一条结果'
  if (source === 'variable') return `变量 ${params[`${side}Variable`] || '?'}`
  if (source === 'command') return conditionQueryLabel(params, side)
  return `固定值 ${shortText(params[`${side}Literal`] || '')}`
}

function expressionOperandText(params) {
  const source = params.expressionSource
  if (source === 'variable') return `变量 ${params.expressionVariable || '?'}`
  if (source === 'command') {
    return queryCommandLabel(params.expressionCommand, {
      key: params.expressionKey,
      mbtn: params.expressionMbtn,
    })
  }
  if (source === 'literal') return `固定值 ${shortText(params.expressionLiteral || '')}`
  return '上一条结果'
}

function conditionSummary(params) {
  const operator = params.operator || '=='
  if (operator === 'isTrue') return `${conditionOperandText(params, 'left')} 为真`
  if (operator === 'isFalse') return `${conditionOperandText(params, 'left')} 为假`
  return `${conditionOperandText(params, 'left')} ${operator} ${conditionOperandText(params, 'right')}`
}

export function commandSummary(command) {
  const p = command.params || {}
  switch (command.type) {
    case 'keyPress': return `点击按键 ${vkDisplayName(p.key)}`
    case 'keyDown': return `按下按键 ${vkDisplayName(p.key)}`
    case 'keyUp': return `释放按键 ${vkDisplayName(p.key)}`
    case 'isKeyPressed': return `查询按键 ${vkDisplayName(p.key)} 是否按下`
    case 'inputString': return `输入字符串 "${p.str ?? ''}"`
    case 'releaseAllKeys': return '释放所有按键'
    case 'mouseClick': return `点击鼠标${mouseButtonName(p.mbtn)}`
    case 'mouseDown': return `按下鼠标${mouseButtonName(p.mbtn)}`
    case 'mouseUp': return `释放鼠标${mouseButtonName(p.mbtn)}`
    case 'isMouseButtonPressed': return `查询鼠标${mouseButtonName(p.mbtn)} 是否按下`
    case 'releaseAllMouseButtons': return '释放所有鼠标键'
    case 'moveMouseTo': return `移动鼠标到 ${p.x},${p.y}`
    case 'moveMouseRelative': return `相对移动鼠标 ${p.x},${p.y}`
    case 'setMousePosition': return `设置鼠标位置 ${p.x},${p.y}`
    case 'getMouseX': return '获取鼠标 X 坐标'
    case 'getMouseY': return '获取鼠标 Y 坐标'
    case 'mouseWheel': return `滚轮${Number(p.z) < 0 ? '向下' : '向上'} ${Math.abs(Number(p.z) || 0)} 格`
    case 'wait': return `等待 ${p.durationMs} 毫秒`
    case 'getCapsLock': return '查询 CapsLock 状态'
    case 'getNumLock': return '查询 NumLock 状态'
    case 'setCaseSensitive': return `设置大小写敏感：${Number(p.cs) ? '开启' : '关闭'}`
    case 'setKeyDelay': return `设置按键延迟 ${p.mind}~${p.maxd} 毫秒`
    case 'setInputStringInterval': return `设置输入字符串间隔 ${p.mind}~${p.maxd} 毫秒`
    case 'setMouseButtonDelay': return `设置鼠标按键延迟 ${p.mind}~${p.maxd} 毫秒`
    case 'setMouseMovementDelay': return `设置鼠标移动延迟 ${p.mind}~${p.maxd} 毫秒`
    case 'setMouseMovementSpeed': return `设置鼠标移动速度 ${p.speedvalue}`
    case 'if': return `如果 ${conditionSummary(p)}`
    case 'ifElse': return `如果 ${conditionSummary(p)}`
    case 'while': return `当 ${conditionSummary(p)} 时循环`
    case 'switch': {
      const cases = Array.isArray(command.cases) ? command.cases : []
      const parts = cases.map((item) => `当 ${shortText(item?.value ?? '')}`)
      const defaultText = Array.isArray(command.defaultCommands) && command.defaultCommands.length ? ' / 默认' : ''
      return `switch 匹配 ${expressionOperandText(p)}：${parts.join(' / ') || '空分支'}${defaultText}`
    }
    case 'for': {
      const name = p.name || '?'
      const start = p.start ?? 0
      const end = p.end ?? 0
      const stepValue = Number(p.step)
      const step = Number.isFinite(stepValue) ? stepValue : 1
      return `for ${name}：从 ${start} 到 ${end}（不含 ${end}），步长 ${step}`
    }
    case 'break': return '跳出循环'
    case 'continue': return '继续下一轮'
    case 'setVariable': {
      if (p.source === 'literal') return `设置变量 ${p.name} = ${shortText(p.literal)}`
      if (p.source === 'variable') return `设置变量 ${p.name} = 变量 ${p.variable}`
      if (p.source === 'command') return `设置变量 ${p.name} = ${queryCommandLabel(p.command, p)}`
      return `设置变量 ${p.name} = 上一条命令结果`
    }
    case 'showInfo': return `信息框：${shortText(p.message)}`
    case 'showConfirm': return `确认框：${shortText(p.message)}`
    case 'showInput': return `输入框：${shortText(p.message)}`
    default: return command.type
  }
}
