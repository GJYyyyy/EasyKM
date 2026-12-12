import { vkDisplayName } from './store'

const keyField = { key: 'key', label: '按键', type: 'key', required: true }
const mouseButtonField = { key: 'mbtn', label: '鼠标键', type: 'mouseButton', required: true }
const xField = { key: 'x', label: 'X 坐标', type: 'number', required: true }
const yField = { key: 'y', label: 'Y 坐标', type: 'number', required: true }
const delayRangeFields = [
  { key: 'mind', label: '最小延迟（毫秒）', type: 'number', min: 0, required: true },
  { key: 'maxd', label: '最大延迟（毫秒）', type: 'number', min: 0, required: true },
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
    else if (field.type === 'textarea') params[field.key] = ''
    else params[field.key] = field.min !== undefined ? field.min : 0
  }
  return params
}

function mouseButtonName(value) {
  return ({ 1: '左键', 2: '右键', 3: '中键' })[Number(value)] || `按键${value}`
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
    default: return command.type
  }
}
