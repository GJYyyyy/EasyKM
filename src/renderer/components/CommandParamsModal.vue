<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import KeyCaptureField from './KeyCaptureField.vue'
import ConditionGroupEditor from './ConditionGroupEditor.vue'
import {
  defaultFieldValue,
  getCommandDefinition,
  getCommandModeSelector,
} from '../functions/commandCatalog'
import { cloneCommand, collectFunctionParams } from '../functions/commandTree'
import { getVisibleFields, validateField } from '../functions/formFields'
import { classifyLiteralType } from '../functions/literalType'
import { extractImageName, makeImageObjectText } from '../functions/imageObject'
import {
  MAX_CONDITION_DEPTH,
  conditionTreeHasLastResult,
  editableConditionTree,
  isConditionGroup,
  pruneConditionTree,
} from '../functions/conditionExpr'

const props = defineProps({
  open: { type: Boolean, default: false },
  command: { type: Object, default: null },
  editing: { type: Boolean, default: false },
  availableVariables: { type: Array, default: () => [] },
  // 当前编辑的脚本 ID：用于列出脚本图片对象下拉项。
  scriptId: { type: String, default: '' },
})
const emit = defineEmits(['close', 'save'])

const params = ref({})
const modeType = ref('')
const modeConfig = computed(() => getCommandModeSelector(props.command?.type))
const activeTemplateField = ref('message')
const windowList = ref([])
const windowsLoading = ref(false)
const definition = computed(() => getCommandDefinition(props.command?.type))
// 「调用其它脚本」与「查询脚本是否存在」需要读取当前脚本列表（函数脚本选择与参数展示）。
const scripts = ref([])
const scriptsLoading = ref(false)
let scriptsRequestSeq = 0
const isCallScript = computed(() => props.command?.type === 'callScript')
const hasScriptSelect = computed(() => (definition.value?.fields || []).some((field) => field.type === 'scriptSelect'))
const selectedFunction = computed(() => {
  if (!isCallScript.value) return null
  const id = String(params.value.scriptId ?? '').trim()
  if (!id) return null
  return scripts.value.find((item) => item.id === id) || null
})
const functionParams = computed(() => (selectedFunction.value ? collectFunctionParams(selectedFunction.value.commands) : []))
const functionArgs = ref({})
const ARG_SOURCE_OPTIONS = [
  { value: 'unset', label: '不传（用默认值）' },
  { value: 'literal', label: '固定值' },
  { value: 'variable', label: '其它变量' },
  { value: 'lastResult', label: '上一条命令结果' },
]

function isFunctionScript(record) {
  return record?.settings?.scriptType === 'function'
}

function argSourceHint(source) {
  if (source === 'lastResult') return '使用调用方上一条命令结果'
  return '不传该参数，使用函数脚本内「设置参数」的默认值'
}
const modeOption = computed(() => {
  if (!modeConfig.value) return null
  return modeConfig.value.options.find((option) => option.value === modeType.value) || null
})
const modalTitle = computed(() => {
  const label = modeOption.value?.label || definition.value?.label || ''
  return `${props.editing ? '编辑' : '插入'}命令：${label}`
})
const alertMessage = computed(() => {
  if (modeOption.value) return modeOption.value.hint
  if (definition.value?.hint) return definition.value.hint
  if (!definition.value?.fields.length) return '该命令没有参数，点击确定即可。'
  return ''
})

const hasTemplateHint = computed(() => definition.value?.templateHint === true)
const literalTypeText = computed(() => classifyLiteralType(params.value.literal))
const templateTokens = computed(() => {
  const names = ['lastResult', ...props.availableVariables.filter((name) => name !== 'lastResult')]
  return [...new Set(names)]
})
const variableOptions = computed(() => {
  const names = Array.from(new Set((props.availableVariables || [])
    .map((name) => String(name ?? '').trim())
    .filter((name) => name && name !== 'lastResult')))
  names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  return names.map((name) => ({ value: name, label: name }))
})

function filterVariableOption(input, option) {
  const keyword = String(input ?? '').trim().toLowerCase()
  if (!keyword) return true
  return String(option?.value ?? option?.label ?? '').toLowerCase().includes(keyword)
}

// ── 图片对象候选项（image 字段：当前脚本图片目录 + 临时图片目录）────
const images = ref([])
const imagesLoading = ref(false)
let imagesRequestSeq = 0

const imageOptions = computed(() => images.value.map((item) => ({
  value: makeImageObjectText(item.name),
  label: `${item.name}${item.temp ? '（临时）' : ''}`,
})))

function filterImageOption(input, option) {
  const raw = String(input ?? '').trim()
  if (!raw || raw.startsWith('{')) return true
  // 输入框正好是某个候选（如打开弹窗时的当前值、刚选中的项）时列出全部候选，方便直接改选其它图片；
  // 只有输入了部分名称时才按关键字过滤。
  if (imageOptions.value.some((item) => item.value === raw)) return true
  const name = extractImageName(raw, { allowLegacy: true }) || raw
  if (imageOptions.value.some((item) => item.value === makeImageObjectText(name))) return true
  const keyword = name.toLowerCase()
  const optionName = extractImageName(option?.value ?? '', { allowLegacy: true })
  return optionName.toLowerCase().includes(keyword) || String(option?.label ?? '').toLowerCase().includes(keyword)
}

async function refreshImages() {
  const scriptId = String(props.scriptId || '').trim()
  const seq = ++imagesRequestSeq
  if (!scriptId) {
    images.value = []
    return
  }
  imagesLoading.value = true
  try {
    const ret = await window.easykm.listScriptImages(scriptId)
    if (seq !== imagesRequestSeq) return
    images.value = ret && ret.ok && Array.isArray(ret.images) ? ret.images : []
  } catch (_) {
    // 图片列表加载失败时仍可手动输入文件名。
  } finally {
    if (seq === imagesRequestSeq) imagesLoading.value = false
  }
}

function normalizeWindowList(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => ({ ...item, hwnd: Number(item.hwnd) || 0 }))
    .filter((item) => item.hwnd)
    .sort((a, b) => {
      const proc = String(a.processName || '').localeCompare(String(b.processName || ''), 'zh-CN')
      if (proc !== 0) return proc
      return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    })
}

function windowOptionLabel(item) {
  const title = item.title || '(无标题)'
  const proc = item.processName || '未知进程'
  return `${title} — ${proc}${item.minimized ? '（已最小化）' : ''}`
}

const windowOptions = computed(() => {
  const options = windowList.value.map((item) => ({ value: Number(item.hwnd), label: windowOptionLabel(item) }))
  const name = String(params.value.windowName ?? '').trim()
  if (!name) return options
  const proc = String(params.value.windowProcess ?? '').trim()
  const matched = windowList.value.some((item) => item.title === name && (!proc || item.processName === proc))
  if (!matched) {
    options.unshift({ value: '__saved__', label: `${name}${proc ? ` — ${proc}` : ''}（当前未找到）` })
  }
  return options
})

const selectedWindowValue = computed(() => {
  const name = String(params.value.windowName ?? '').trim()
  if (!name) return undefined
  const proc = String(params.value.windowProcess ?? '').trim()
  const matched = windowList.value.find((item) => item.title === name && (!proc || item.processName === proc))
  return matched ? Number(matched.hwnd) : '__saved__'
})

function onWindowSelectChange(value) {
  if (value === '__saved__') return
  const item = windowList.value.find((entry) => Number(entry.hwnd) === Number(value))
  if (!item) return
  // 参数只保存窗口名（标题）与进程名，不保存句柄；运行时按窗口名重新查找。
  params.value.windowName = item.title || ''
  params.value.windowProcess = item.processName || ''
}

// 查询程序是否已启动：从当前可见窗口的进程名生成候选项（按进程名去重），仍允许手动输入路径或进程名。
const programOptions = computed(() => {
  const seen = new Map()
  for (const item of windowList.value) {
    const proc = String(item.processName || '').trim()
    if (!proc) continue
    const key = proc.toLowerCase()
    if (seen.has(key)) continue
    const title = item.title ? ` — ${item.title}` : ''
    seen.set(key, { value: proc, label: `${proc}${title}${item.minimized ? '（已最小化）' : ''}` })
  }
  return [...seen.values()].sort((a, b) => String(a.value).localeCompare(String(b.value), 'zh-CN'))
})

function filterProgramOption(input, option) {
  const keyword = String(input ?? '').trim().toLowerCase()
  if (!keyword) return true
  return String(option?.label ?? option?.value ?? '').toLowerCase().includes(keyword)
}

async function refreshWindows() {
  if (windowsLoading.value) return
  windowsLoading.value = true
  try {
    const ret = await window.easykm.listPickerWindows()
    if (ret && ret.ok) windowList.value = normalizeWindowList(ret.windows)
  } catch (_) {
    // 列表加载失败时保留已保存窗口名的占位选项，不阻塞保存。
  } finally {
    windowsLoading.value = false
  }
}

function ensureWindows() {
  if (!windowList.value.length) refreshWindows()
}

function scriptFieldNameKey(field) {
  return String(field.key || '').replace(/Id$/, 'Name')
}

function scriptOptions(field) {
  const list = scripts.value.filter((item) => !field.functionOnly || isFunctionScript(item))
  const options = list.map((item) => ({
    value: item.id,
    label: field.functionOnly
      ? item.name
      : `${item.name}${isFunctionScript(item) ? '（函数脚本）' : ''}`,
  }))
  const current = String(params.value[field.key] ?? '').trim()
  if (current && !options.some((option) => option.value === current)) {
    const fallback = String(params.value[scriptFieldNameKey(field)] ?? '').trim()
    options.unshift({
      value: current,
      label: `${fallback || current}（${field.functionOnly ? '不存在或不是函数脚本' : '不存在或已删除'}）`,
    })
  }
  return options
}

function syncScriptNamesFromList() {
  for (const field of definition.value?.fields || []) {
    if (field.type !== 'scriptSelect') continue
    const id = String(params.value[field.key] ?? '').trim()
    if (!id) continue
    const record = scripts.value.find((item) => item.id === id)
    if (record) params.value[scriptFieldNameKey(field)] = record.name
  }
}

async function refreshScripts() {
  const seq = ++scriptsRequestSeq
  scriptsLoading.value = true
  try {
    const ret = await window.easykm.listCustomScripts()
    if (seq !== scriptsRequestSeq) return
    if (ret && ret.ok) {
      scripts.value = Array.isArray(ret.scripts) ? ret.scripts : []
      syncScriptNamesFromList()
    }
  } catch (_) {
    // 脚本列表加载失败时保留已保存脚本名的占位选项，不阻塞其它字段编辑。
  } finally {
    if (seq === scriptsRequestSeq) scriptsLoading.value = false
  }
}

function ensureScripts() {
  if (!scripts.value.length && !scriptsLoading.value) refreshScripts()
}

function onScriptSelectChange(field, value) {
  const id = value ? String(value) : ''
  params.value[field.key] = id
  const record = id ? scripts.value.find((item) => item.id === id) : null
  params.value[scriptFieldNameKey(field)] = record ? record.name : ''
  if (isCallScript.value) functionArgs.value = {}
}

function initFunctionArgs(args) {
  const map = {}
  if (Array.isArray(args)) {
    for (const arg of args) {
      if (!arg || typeof arg !== 'object') continue
      const name = String(arg.name ?? '').trim()
      if (!name) continue
      map[name] = {
        source: ARG_SOURCE_OPTIONS.some((option) => option.value === arg.source) ? arg.source : 'unset',
        literal: arg.literal === undefined || arg.literal === null ? '' : String(arg.literal),
        variable: String(arg.variable ?? ''),
      }
    }
  }
  functionArgs.value = map
}

watch(functionParams, (names) => {
  if (!isCallScript.value) return
  const next = { ...functionArgs.value }
  let changed = false
  for (const name of names) {
    if (!next[name]) {
      next[name] = { source: 'unset', literal: '', variable: '' }
      changed = true
    }
  }
  if (changed) functionArgs.value = next
}, { immediate: true })

const activeFields = computed(() => definition.value?.fields)
function resolveFieldLabel(field) {
  if (modeConfig.value?.key === 'mouseMove') {
    // 同一套坐标字段在三种移动方式下含义不同，标签按当前方式显示（窗口基点与落点偏移由全局命令设置）。
    const labels = {
      moveMouseTo: ['屏幕 X 坐标', '屏幕 Y 坐标'],
      moveMouseRelative: ['X 位移', 'Y 位移'],
      moveMouseRelativeToBase: ['窗口内 X 坐标', '窗口内 Y 坐标'],
    }[modeType.value]
    if (labels) {
      if (field.key === 'x') return labels[0]
      if (field.key === 'y') return labels[1]
    }
    return field.label
  }
  const regionMatch = /^(?:(left|right|expression))?(?:Region|region)(X1|Y1|X2|Y2)$/.exec(field.key)
  if (regionMatch) {
    const regionPrefix = regionMatch[1] || ''
    if (!regionPrefix && modeConfig.value && ['regionImage', 'ocr', 'findImage'].includes(modeConfig.value.key)) {
      const relative = ['getRelativeRegionImage', 'ocrRelativeText', 'findRelativeImageLocation'].includes(modeType.value)
      return `${relative ? '窗口内' : '屏幕'} ${regionMatch[2]} 坐标`
    }
    const commandKey = regionPrefix ? `${regionPrefix}Command` : 'command'
    const sourceKey = regionPrefix ? `${regionPrefix}Source` : 'source'
    const regionCommand = params.value[commandKey]
    if (params.value[sourceKey] === 'command'
      && ['getRegionImage', 'getRelativeRegionImage', 'ocrText', 'ocrRelativeText', 'findImageLocation', 'findRelativeImageLocation'].includes(regionCommand)) {
      const relative = ['getRelativeRegionImage', 'ocrRelativeText', 'findRelativeImageLocation'].includes(regionCommand)
      return `${relative ? '窗口内' : '屏幕'} ${regionMatch[2]} 坐标`
    }
    return field.label
  }
  const match = /^(?:(left|right|expression))?[Cc]oord([XY])$/.exec(field.key)
  if (!match) return field.label
  if (modeConfig.value?.key === 'pixelColor') {
    const scope = modeType.value === 'getRelativePixelColor' ? '窗口内' : '屏幕'
    return `${scope} ${match[2]} 坐标`
  }
  const prefix = match[1] || ''
  const commandKey = prefix ? `${prefix}Command` : 'command'
  const sourceKey = prefix ? `${prefix}Source` : 'source'
  const command = params.value[commandKey]
  if ((command === 'getPixelColor' || command === 'getRelativePixelColor')
    && params.value[sourceKey] === 'command') {
    const scope = command === 'getRelativePixelColor' ? '窗口内' : '屏幕'
    return `${scope} ${match[2]} 坐标`
  }
  return field.label
}
const visibleFields = computed(() => {
  const fields = getVisibleFields(activeFields.value, params.value)
  return fields.map((field) => {
    const label = resolveFieldLabel(field)
    return label === field.label ? field : { ...field, label }
  })
})
const inputFields = computed(() => visibleFields.value.filter((field) => field.type !== 'warning'))
// 条件命令（if/ifElse/while）的字段带 column 标记，使用组合条件树编辑器（旧版扁平条件打开时转换为单条件树）。
const conditionLayout = computed(() => (definition.value?.fields || []).some((field) => field.column))
const conditionLeafFields = computed(() => (definition.value?.fields || []).filter((field) => field.column))
const conditionTree = ref(null)
const loopWarningField = computed(() => (definition.value?.fields || [])
  .find((field) => field.type === 'warning' && field.key === 'loopLastResultWarning'))
const showConditionLoopWarning = computed(() => conditionLayout.value
  && !!loopWarningField.value
  && !!conditionTree.value
  && conditionTreeHasLastResult(conditionTree.value))
const warningFields = computed(() => visibleFields.value.filter((field) => field.type === 'warning'
  && !(conditionLayout.value && field.key === 'loopLastResultWarning')))
// 条件三栏布局之外的无列字段（如 while 的「每次循环等待时间」）在树下方整行显示。
const extraFields = computed(() => (conditionLayout.value ? inputFields.value.filter((field) => !field.column) : []))
const modalWidth = computed(() => (conditionLayout.value ? 860 : 520))
const formSections = computed(() => {
  if (!conditionLayout.value) {
    return [{ key: 'default', title: '', fields: inputFields.value, emptyText: '' }]
  }
  return [
    { key: 'left', title: '左值', fields: inputFields.value.filter((field) => field.column === 'left') },
    { key: 'operator', title: '比较', fields: inputFields.value.filter((field) => field.column === 'operator') },
    { key: 'right', title: '右值', fields: inputFields.value.filter((field) => field.column === 'right'), emptyText: '当前比较方式不需要右值' },
    ...(extraFields.value.length
      ? [{ key: 'extra', title: '循环等待', fields: extraFields.value, emptyText: '' }]
      : []),
  ]
})

// 兼容旧脚本或切换即时查询命令后新出现的可见字段：没有值时按字段默认值补齐
// （阈值补 85、下拉补首项等；普通数字/文本默认空字符串，不会凭空填入示例数据）。
// 条件树的叶子由 ConditionGroupEditor 自行补齐，这里只处理非条件字段或循环等待字段。
function fillMissingVisibleDefaults() {
  if (!props.open) return
  const fields = conditionLayout.value ? extraFields.value : inputFields.value
  for (const field of fields) {
    if (!field || field.type === 'warning') continue
    if (params.value[field.key] === undefined) params.value[field.key] = defaultFieldValue(field)
  }
}

watch([() => params.value, () => props.open], fillMissingVisibleDefaults, { deep: true })

function appendTemplateToken(key, name) {
  if (!name) return
  if (!definition.value?.fields.some((field) => field.key === key && field.templateField)) return
  const token = '${' + name + '}'
  const current = String(params.value[key] ?? '')
  if (current.includes(token)) return
  params.value[key] = current ? `${current} ${token}` : token
}

function insertTemplate(name) {
  appendTemplateToken(activeTemplateField.value, name)
}

function onTemplateFocus(key) {
  activeTemplateField.value = key
}

watch(() => props.open, async (open) => {
  if (!open) return
  params.value = props.command ? cloneCommand(props.command).params : {}
  // 组合条件：打开时把新版条件树或旧版扁平条件字段统一转为可编辑树。
  conditionTree.value = conditionLayout.value
    ? editableConditionTree(params.value, conditionLeafFields.value)
    : null
  // 兼容旧脚本：移动命令早期只有 x/y，补默认坐标来源以便显示对应的输入项。
  if (definition.value?.fields.some((field) => field.key === 'coordSource') && !params.value.coordSource) {
    params.value.coordSource = 'literal'
  }
  if (props.command?.type === 'getWindowBase' && params.value.windowProcess === undefined) {
    params.value.windowProcess = ''
  }
  // 兼容旧脚本：等待命令原来只有固定 durationMs，打开编辑时转为最小=最大=原值。
  if (props.command?.type === 'wait' && params.value.minMs === undefined && params.value.maxMs === undefined) {
    const fixed = params.value.durationMs ?? 0
    params.value.minMs = fixed
    params.value.maxMs = fixed
  }
  // 兼容旧循环脚本：缺少「每次循环等待时间」时按 0（不等待）显示，保存后显式写入 0。
  if ((props.command?.type === 'while' || props.command?.type === 'for')
    && params.value.loopWaitMinMs === undefined && params.value.loopWaitMaxMs === undefined) {
    params.value.loopWaitMinMs = 0
    params.value.loopWaitMaxMs = 0
  }
  // 打开含窗口选择/程序选择字段的弹窗时重新加载当前窗口列表。
  if ((definition.value?.fields || []).some((field) => field.type === 'windowSelect' || field.type === 'programSelect')) {
    windowList.value = []
    refreshWindows()
  }
  // 兼容旧脚本：颜色相似条件早期没有容差字段，补默认值与执行器保持一致。
  if (!conditionLayout.value && params.value.tolerance === undefined
    && ['colorSimilar', 'colorNotSimilar'].includes(params.value.operator)) {
    params.value.tolerance = 10
  }
  activeTemplateField.value = 'message'
  // 兼容旧脚本：删除曾经用于快捷插入的废弃字段，消息文本本身就是唯一来源。
  if (hasTemplateHint.value) {
    delete params.value.messageSource
    delete params.value.messageVariable
  }
  const config = getCommandModeSelector(props.command?.type)
  modeType.value = config && config.options.some((option) => option.value === props.command?.type)
    ? props.command.type
    : (config?.defaultValue || '')
  initFunctionArgs(props.command?.type === 'callScript' ? params.value.args : null)
  // 每次打开都重新读取脚本列表，避免在其它地方新增/改名/删除后仍显示旧列表。
  if (hasScriptSelect.value) {
    scripts.value = []
    refreshScripts()
  }
  // 含图片对象字段（命令参数或条件叶子）时加载当前脚本的图片列表。
  if ((definition.value?.fields || []).some((field) => field.type === 'image')) {
    images.value = []
    refreshImages()
  }
  await nextTick()
})

function validateCallScript() {
  const id = String(params.value.scriptId ?? '').trim()
  if (!id) throw new Error('请选择要调用的函数脚本')
  const record = scripts.value.find((item) => item.id === id)
  if (!record) throw new Error('所选函数脚本不存在，请重新选择')
  if (!isFunctionScript(record)) throw new Error(`「${record.name}」不是函数脚本，不能被调用`)
  for (const name of functionParams.value) {
    const entry = functionArgs.value[name] || { source: 'unset' }
    if (entry.source !== 'variable') continue
    const variable = String(entry.variable ?? '').trim()
    if (!variable) throw new Error(`请为参数 ${name} 选择来源变量，或将来源改为「不传（用默认值）」`)
    if (!/^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$/.test(variable)) throw new Error(`参数 ${name} 的来源变量名不合法`)
  }
}

function buildCallScriptArgs() {
  const args = []
  for (const name of functionParams.value) {
    const entry = functionArgs.value[name]
    if (!entry || entry.source === 'unset' || entry.source === 'none') continue
    if (entry.source === 'literal') {
      args.push({ name, source: 'literal', literal: String(entry.literal ?? '') })
    } else if (entry.source === 'variable') {
      args.push({ name, source: 'variable', variable: String(entry.variable ?? '').trim() })
    } else if (entry.source === 'lastResult') {
      args.push({ name, source: 'lastResult' })
    }
  }
  return args
}

function validateConditionTree(node) {
  if (!node || typeof node !== 'object') throw new Error('条件无效')
  if (isConditionGroup(node)) {
    if (!Array.isArray(node.items) || !node.items.length) throw new Error('条件组至少需要包含一个条件')
    for (const item of node.items) validateConditionTree(item)
    return
  }
  for (const field of getVisibleFields(conditionLeafFields.value, node)) {
    if (field.type === 'warning') continue
    validateField(field, node)
  }
  if (node.operator === 'colorSimilar' || node.operator === 'colorNotSimilar') {
    const tolerance = Number(node.tolerance)
    if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) {
      throw new Error('颜色容差必须是 0 到 255 的整数')
    }
  }
}

function submit() {
  try {
    if (!definition.value || !props.command) return
    if (conditionLayout.value) {
      validateConditionTree(conditionTree.value)
      for (const field of extraFields.value) validateField(field, params.value)
    } else {
      for (const field of inputFields.value) validateField(field, params.value)
    }
    if (isCallScript.value) validateCallScript()
    if (params.value.mind !== undefined && Number(params.value.mind) > Number(params.value.maxd)) {
      throw new Error('最小延迟不能大于最大延迟')
    }
    if (params.value.minPx !== undefined && Number(params.value.minPx) > Number(params.value.maxPx)) {
      throw new Error('最小过冲距离不能大于最大过冲距离')
    }
    if (props.command?.type === 'wait') {
      const min = Number(params.value.minMs)
      const max = Number(params.value.maxMs)
      if (!Number.isInteger(min) || !Number.isInteger(max)) throw new Error('等待时间必须是整数（毫秒）')
      if (min > max) throw new Error('最小等待时间不能大于最大等待时间')
    }
    if (props.command?.type === 'while' || props.command?.type === 'for') {
      const min = Number(params.value.loopWaitMinMs)
      const max = Number(params.value.loopWaitMaxMs)
      if (!Number.isInteger(min) || !Number.isInteger(max)) throw new Error('每次循环等待时间必须是整数（毫秒）')
      if (min > max) throw new Error('每次循环等待的最短时间不能大于最长时间')
    }
    if (props.command?.type === 'setRandomLongRest') {
      for (const key of ['restMinMinutes', 'restMaxMinutes']) {
        const v = Number(params.value[key])
        if (!Number.isInteger(v) || v < 1) throw new Error('休息时长必须是不小于 1 的整数（分钟）')
      }
      if (Number(params.value.restMinMinutes) > Number(params.value.restMaxMinutes)) {
        throw new Error('单次休息最短时长不能大于最长时长')
      }
      if (params.value.triggerMode === 'time') {
        for (const key of ['timeMinMinutes', 'timeMaxMinutes']) {
          const v = Number(params.value[key])
          if (!Number.isInteger(v) || v < 1) throw new Error('按时间触发间隔必须是不小于 1 的整数（分钟）')
        }
        if (Number(params.value.timeMinMinutes) > Number(params.value.timeMaxMinutes)) {
          throw new Error('按时间最短触发间隔不能大于最长触发间隔')
        }
      } else {
        for (const key of ['commandMin', 'commandMax']) {
          const v = Number(params.value[key])
          if (!Number.isInteger(v) || v < 1) throw new Error('按命令数触发条数必须是不小于 1 的整数')
        }
        if (Number(params.value.commandMin) > Number(params.value.commandMax)) {
          throw new Error('按命令数最少触发条数不能大于最多触发条数')
        }
      }
    }
    const result = cloneCommand(props.command)
    if (modeConfig.value) result.type = modeType.value
    result.params = { ...params.value }
    if (conditionLayout.value) {
      // 只保存组合条件树与额外字段，清掉旧版扁平条件字段与原始 condition 引用。
      for (const field of conditionLeafFields.value) delete result.params[field.key]
      delete result.params.condition
      result.params.condition = pruneConditionTree(
        conditionTree.value,
        (leaf) => getVisibleFields(conditionLeafFields.value, leaf)
      )
    }
    if (isCallScript.value) {
      result.params.scriptId = String(params.value.scriptId ?? '').trim()
      result.params.scriptName = selectedFunction.value?.name || String(params.value.scriptName ?? '')
      result.params.args = buildCallScriptArgs()
    }
    if (result.type === 'wait') delete result.params.durationMs
    // 基点和落点偏移已改为脚本级全局命令，编辑旧脚本时清掉曾保存在移动命令内的对应参数。
    for (const key of ['baseCoordSource', 'baseX', 'baseY', 'baseCoordVariable', 'baseCoordObject', 'targetJitter']) {
      delete result.params[key]
    }
    if (result.type === 'getWindowBase' && result.params.windowProcess === undefined) {
      result.params.windowProcess = ''
    }
    emit('save', result)
  } catch (err) {
    message.error(err.message || String(err))
  }
}

</script>

<template>
  <a-modal
    :open="open"
    :title="modalTitle"
    :width="modalWidth"
    ok-text="确定"
    cancel-text="取消"
    @ok="submit"
    @cancel="emit('close')"
  >
    <a-form layout="vertical">
      <a-form-item v-if="modeConfig" :label="modeConfig.label" required>
        <a-select v-model:value="modeType" style="width: 100%">
          <a-select-option
            v-for="option in modeConfig.options"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </a-select-option>
        </a-select>
      </a-form-item>
      <a-alert v-if="alertMessage" type="info" :message="alertMessage" show-icon class="params-hint-alert" />
      <div v-if="hasTemplateHint" class="template-helper">
        <a-alert
          type="info"
          message="变量插值"
          description="文字中可以混排 ${lastResult}（上一条命令结果）和 ${变量名}（前面“设置变量”命令定义的变量）。点击下方按钮可插入，插入位置为最后聚焦的输入框。"
          show-icon
        />
        <div class="template-token-list">
          <a-button
            v-for="token in templateTokens"
            :key="token"
            size="small"
            @click="insertTemplate(token)"
          >{{ '${' + token + '}' }}</a-button>
        </div>
        <div v-if="!availableVariables.length" class="template-empty">
          当前位置之前还没有设置变量；仍可手动输入变量名，运行时不存在会显示为 &lt;未定义&gt;。
        </div>
      </div>
      <a-alert
        v-for="field in warningFields"
        :key="field.key"
        type="warning"
        :message="field.message"
        show-icon
        style="margin-bottom: 12px"
      />
      <!-- 条件命令：组合条件树（AND/OR 分组与嵌套），旧版单条件打开时自动转为单条件树 -->
      <div v-if="conditionLayout" class="condition-tree-section">
        <a-alert
          v-if="showConditionLoopWarning"
          type="warning"
          :message="loopWarningField.message"
          show-icon
          class="condition-loop-warning"
        />
        <ConditionGroupEditor
          v-if="conditionTree"
          :group="conditionTree"
          :fields="conditionLeafFields"
          :available-variables="availableVariables"
          :script-id="scriptId"
          :depth="0"
          :max-depth="MAX_CONDITION_DEPTH"
        />
        <div v-if="extraFields.length" class="condition-extra-fields">
          <div class="condition-col-title">循环等待</div>
          <a-form-item
            v-for="field in extraFields"
            :key="field.key"
            :label="field.label"
            :required="field.required"
          >
            <a-input-number
              v-if="field.type === 'number'"
              v-model:value="params[field.key]"
              :min="field.min"
              :max="field.max"
              :precision="field.precision"
              style="width: 100%"
            />
            <a-input v-else v-model:value="params[field.key]" />
          </a-form-item>
        </div>
      </div>
      <div v-else :class="''">
        <template v-for="(section, index) in formSections" :key="section.key">
          <a-divider
            v-if="conditionLayout && index > 0 && section.key !== 'extra'"
            type="vertical"
            class="condition-divider"
          />
          <div :class="conditionLayout ? (section.key === 'extra' ? 'condition-col condition-extra' : 'condition-col') : ''">
            <div v-if="section.title" class="condition-col-title">{{ section.title }}</div>
            <a-form-item
              v-for="field in section.fields"
              :key="field.key"
              :label="field.label"
              :required="field.required"
            >
              <a-input-number
                v-if="field.type === 'number'"
                v-model:value="params[field.key]"
                :min="field.min"
                :max="field.max"
                :precision="field.precision"
                style="width: 100%"
              />
              <a-select v-else-if="field.type === 'caseSensitive'" v-model:value="params[field.key]" style="width: 100%">
                <a-select-option :value="1">开启</a-select-option>
                <a-select-option :value="0">关闭</a-select-option>
              </a-select>
              <a-select v-else-if="field.type === 'select'" v-model:value="params[field.key]" style="width: 100%">
                <a-select-option
                  v-for="option in field.options || []"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </a-select-option>
              </a-select>
              <a-select
                v-else-if="field.type === 'windowSelect'"
                :value="selectedWindowValue"
                :options="windowOptions"
                :loading="windowsLoading"
                show-search
                option-filter-prop="label"
                :dropdown-match-select-width="false"
                placeholder="输入窗口名搜索并选择"
                style="width: 100%"
                @focus="ensureWindows"
                @change="onWindowSelectChange"
              />
              <a-select
                v-else-if="field.type === 'scriptSelect'"
                :value="params[field.key] || undefined"
                :options="scriptOptions(field)"
                :loading="scriptsLoading"
                show-search
                option-filter-prop="label"
                :dropdown-match-select-width="false"
                allow-clear
                :placeholder="field.placeholder || '搜索并选择脚本'"
                style="width: 100%"
                @focus="ensureScripts"
                @change="onScriptSelectChange(field, $event)"
              />
              <a-auto-complete
                v-else-if="field.type === 'image'"
                v-model:value="params[field.key]"
                :options="imageOptions"
                :filter-option="filterImageOption"
                :placeholder="field.placeholder || '选择当前脚本图片，或粘贴图片对象 {&quot;imgName&quot;: &quot;img_xxx.png&quot;}'"
                style="width: 100%"
              />
              <a-select
                v-else-if="field.type === 'variable' && !field.allowCreate"
                v-model:value="params[field.key]"
                show-search
                :options="variableOptions"
                :filter-option="filterVariableOption"
                placeholder="搜索或选择变量名"
                style="width: 100%"
              />
              <a-auto-complete
                v-else-if="field.type === 'variable'"
                v-model:value="params[field.key]"
                :options="variableOptions"
                :filter-option="filterVariableOption"
                :placeholder="field.placeholder || '输入或选择变量名'"
                style="width: 100%"
              />
              <a-auto-complete
                v-else-if="field.type === 'programSelect'"
                v-model:value="params[field.key]"
                :options="programOptions"
                :filter-option="filterProgramOption"
                :placeholder="field.placeholder || '选择当前打开的窗口程序，或输入程序路径 / 进程名'"
                style="width: 100%"
              />
              <a-select v-else-if="field.type === 'mouseButton'" v-model:value="params[field.key]" style="width: 100%">
                <a-select-option :value="1">左键</a-select-option>
                <a-select-option :value="2">右键</a-select-option>
                <a-select-option :value="3">中键</a-select-option>
                <a-select-option :value="4">滚轮上</a-select-option>
                <a-select-option :value="5">滚轮下</a-select-option>
              </a-select>
              <KeyCaptureField
                v-else-if="field.type === 'key'"
                :model-value="params[field.key]"
                @update:model-value="params[field.key] = $event"
              />
              <a-input
                v-else-if="field.type === 'text'"
                v-model:value="params[field.key]"
                :placeholder="field.placeholder || '请输入内容'"
                @focus="onTemplateFocus(field.key)"
              >
                <template v-if="field.showLiteralType" #suffix>
                  <span class="literal-type">{{ literalTypeText }}</span>
                </template>
              </a-input>
              <a-textarea
                v-else-if="field.type === 'textarea'"
                v-model:value="params[field.key]"
                :auto-size="{ minRows: 3, maxRows: 6 }"
                :placeholder="field.placeholder || '请输入内容'"
                @focus="onTemplateFocus(field.key)"
              />
            </a-form-item>
            <div v-if="section.emptyText && !section.fields.length" class="condition-empty">
              {{ section.emptyText }}
            </div>
          </div>
        </template>
      </div>
      <div v-if="isCallScript" class="function-args-section">
        <div class="function-args-title">参数赋值</div>
        <template v-if="selectedFunction">
          <div v-if="!functionParams.length" class="function-args-empty">
            该函数脚本未声明参数（可在函数脚本中使用「设置参数」命令声明）。
          </div>
          <a-form-item v-for="name in functionParams" :key="name" :label="`参数 ${name}`">
            <div class="function-arg-row">
              <a-select
                v-model:value="functionArgs[name].source"
                :options="ARG_SOURCE_OPTIONS"
                style="width: 168px; flex: none"
              />
              <a-input
                v-if="functionArgs[name].source === 'literal'"
                v-model:value="functionArgs[name].literal"
                placeholder="支持 123、true、false 或普通文本"
              />
              <a-select
                v-else-if="functionArgs[name].source === 'variable'"
                v-model:value="functionArgs[name].variable"
                show-search
                :options="variableOptions"
                :filter-option="filterVariableOption"
                placeholder="搜索或选择变量名"
                style="flex: 1; min-width: 0"
              />
              <div v-else class="function-arg-hint">{{ argSourceHint(functionArgs[name].source) }}</div>
            </div>
          </a-form-item>
        </template>
        <div v-else class="function-args-empty">
          {{ params.scriptId ? '所选函数脚本不存在或已不是函数脚本，请重新选择。' : '请先选择函数脚本，再为其参数赋值。' }}
        </div>
      </div>
    </a-form>
    <template #footer>
      <a-space>
        <a-button @click="emit('close')"><AppIcon name="cancel" />取消</a-button>
        <a-button type="primary" @click="submit"><AppIcon name="confirm" />确定</a-button>
      </a-space>
    </template>
  </a-modal>
</template>

<style scoped>
.template-helper {
  margin-bottom: 12px;
}

.template-token-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.template-empty {
  margin-top: 8px;
  color: #8c8c8c;
  font-size: 12px;
}

.literal-type {
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  user-select: none;
  pointer-events: none;
}

.params-hint-alert {
  margin-bottom: 16px;
}

.condition-tree-section {
  margin-bottom: 4px;
}

.condition-loop-warning {
  margin-bottom: 12px;
}

.condition-extra-fields {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--ant-color-border-secondary);
}

.condition-extra-fields :deep(.ant-form-item) {
  margin-bottom: 0;
}

.condition-grid {
  display: flex;
  flex-wrap: wrap;
  row-gap: 14px;
  align-items: stretch;
}

.condition-col {
  flex: 1 1 0;
  min-width: 0;
}

/* 条件三栏下方的整行额外字段（例如 while 的每次循环等待时间）。 */
.condition-extra {
  flex: 1 1 100%;
  padding-top: 14px;
  border-top: 1px solid var(--ant-color-border-secondary);
}

.condition-grid :deep(.condition-divider.ant-divider-vertical) {
  height: auto;
  align-self: stretch;
  margin: 0 14px;
}

.condition-col-title {
  margin-bottom: 10px;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.condition-col :deep(.ant-form-item) {
  margin-bottom: 14px;
}

.condition-col :deep(.ant-form-item:last-child) {
  margin-bottom: 0;
}

.condition-empty {
  padding: 24px 8px;
  border: 1px dashed var(--ant-color-border);
  border-radius: 6px;
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  text-align: center;
}

.function-args-section {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--ant-color-border-secondary);
}

.function-args-title {
  margin-bottom: 10px;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.function-arg-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.function-arg-hint {
  flex: 1;
  min-width: 0;
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  line-height: 1.5;
}

.function-args-empty {
  padding: 12px 10px;
  border: 1px dashed var(--ant-color-border);
  border-radius: 6px;
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
}
</style>
