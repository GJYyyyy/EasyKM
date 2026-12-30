<script setup>
// 单个命令参数字段的输入控件（供组合条件叶子等嵌套表单复用）。
// 与 CommandParamsModal 中的参数控件保持一致，特殊字段（窗口/脚本/程序选择）自行加载候选项。
import { computed, onMounted, ref, watch } from 'vue'
import KeyCaptureField from './KeyCaptureField.vue'
import { extractImageName, makeImageObjectText } from '../functions/imageObject'
import { classifyLiteralType } from '../functions/literalType'

const props = defineProps({
  field: { type: Object, required: true },
  // 当前字段所在参数对象（条件叶子 / 命令参数），直接读写 model[field.key]。
  model: { type: Object, required: true },
  availableVariables: { type: Array, default: () => [] },
  // 当前编辑的脚本 ID：用于列出脚本图片对象下拉项。
  scriptId: { type: String, default: '' },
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

// ── 窗口 / 进程选项（windowSelect、programSelect）────────────
const windowList = ref([])
const windowsLoading = ref(false)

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
  const name = String(props.model.windowName ?? '').trim()
  if (!name) return options
  const proc = String(props.model.windowProcess ?? '').trim()
  const matched = windowList.value.some((item) => item.title === name && (!proc || item.processName === proc))
  if (!matched) options.unshift({ value: '__saved__', label: `${name}${proc ? ` — ${proc}` : ''}（当前未找到）` })
  return options
})

const selectedWindowValue = computed(() => {
  const name = String(props.model.windowName ?? '').trim()
  if (!name) return undefined
  const proc = String(props.model.windowProcess ?? '').trim()
  const matched = windowList.value.find((item) => item.title === name && (!proc || item.processName === proc))
  return matched ? Number(matched.hwnd) : '__saved__'
})

function onWindowSelectChange(value) {
  if (value === '__saved__') return
  const item = windowList.value.find((entry) => Number(entry.hwnd) === Number(value))
  if (!item) return
  // 参数只保存窗口名（标题）与进程名，不保存句柄；运行时按窗口名重新查找。
  props.model.windowName = item.title || ''
  props.model.windowProcess = item.processName || ''
}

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

// ── 脚本选择（scriptSelect）──────────────────────────────────
const scripts = ref([])
const scriptsLoading = ref(false)
let scriptsRequestSeq = 0

function scriptFieldNameKey(field) {
  return String(field.key || '').replace(/Id$/, 'Name')
}

const scriptOptions = computed(() => {
  const field = props.field
  const list = scripts.value.filter((item) => !field.functionOnly || item?.settings?.scriptType === 'function')
  const options = list.map((item) => ({
    value: item.id,
    label: field.functionOnly
      ? item.name
      : `${item.name}${item?.settings?.scriptType === 'function' ? '（函数脚本）' : ''}`,
  }))
  const current = String(props.model[field.key] ?? '').trim()
  if (current && !options.some((option) => option.value === current)) {
    const fallback = String(props.model[scriptFieldNameKey(field)] ?? '').trim()
    options.unshift({
      value: current,
      label: `${fallback || current}（${field.functionOnly ? '不存在或不是函数脚本' : '不存在或已删除'}）`,
    })
  }
  return options
})

function onScriptSelectChange(value) {
  const field = props.field
  const id = value ? String(value) : ''
  props.model[field.key] = id
  const record = id ? scripts.value.find((item) => item.id === id) : null
  props.model[scriptFieldNameKey(field)] = record ? record.name : ''
}

async function refreshScripts() {
  const seq = ++scriptsRequestSeq
  scriptsLoading.value = true
  try {
    const ret = await window.easykm.listCustomScripts()
    if (seq !== scriptsRequestSeq) return
    if (ret && ret.ok) scripts.value = Array.isArray(ret.scripts) ? ret.scripts : []
  } catch (_) {
    // 脚本列表加载失败时保留已保存脚本名的占位选项。
  } finally {
    if (seq === scriptsRequestSeq) scriptsLoading.value = false
  }
}

function ensureScripts() {
  if (!scripts.value.length && !scriptsLoading.value) refreshScripts()
}

// ── 图片对象候选项（image）──────────────────────────────────
const images = ref([])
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
  try {
    const ret = await window.easykm.listScriptImages(scriptId)
    if (seq !== imagesRequestSeq) return
    images.value = ret && ret.ok && Array.isArray(ret.images) ? ret.images : []
  } catch (_) {
    // 图片列表加载失败时仍可手动输入文件名。
  }
}

watch(() => props.scriptId, () => {
  if (props.field.type === 'image') refreshImages()
})

onMounted(() => {
  if (props.field.type === 'windowSelect' || props.field.type === 'programSelect') refreshWindows()
  if (props.field.type === 'scriptSelect') refreshScripts()
  if (props.field.type === 'image') refreshImages()
})
</script>

<template>
  <a-input-number
    v-if="field.type === 'number'"
    v-model:value="model[field.key]"
    :min="field.min"
    :max="field.max"
    :precision="field.precision"
    style="width: 100%"
  />
  <a-select v-else-if="field.type === 'caseSensitive'" v-model:value="model[field.key]" style="width: 100%">
    <a-select-option :value="1">开启</a-select-option>
    <a-select-option :value="0">关闭</a-select-option>
  </a-select>
  <a-select v-else-if="field.type === 'select'" v-model:value="model[field.key]" style="width: 100%">
    <a-select-option v-for="option in field.options || []" :key="option.value" :value="option.value">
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
    :value="model[field.key] || undefined"
    :options="scriptOptions"
    :loading="scriptsLoading"
    show-search
    option-filter-prop="label"
    :dropdown-match-select-width="false"
    allow-clear
    :placeholder="field.placeholder || '搜索并选择脚本'"
    style="width: 100%"
    @focus="ensureScripts"
    @change="onScriptSelectChange"
  />
  <a-select
    v-else-if="field.type === 'variable' && !field.allowCreate"
    v-model:value="model[field.key]"
    show-search
    :options="variableOptions"
    :filter-option="filterVariableOption"
    placeholder="搜索或选择变量名"
    style="width: 100%"
  />
  <a-auto-complete
    v-else-if="field.type === 'variable'"
    v-model:value="model[field.key]"
    :options="variableOptions"
    :filter-option="filterVariableOption"
    :placeholder="field.placeholder || '输入或选择变量名'"
    style="width: 100%"
  />
  <a-auto-complete
    v-else-if="field.type === 'image'"
    v-model:value="model[field.key]"
    :options="imageOptions"
    :filter-option="filterImageOption"
    :placeholder="field.placeholder || '选择当前脚本图片，或粘贴图片对象 {&quot;imgName&quot;: &quot;img_xxx.png&quot;}'"
    style="width: 100%"
  />
  <a-auto-complete
    v-else-if="field.type === 'programSelect'"
    v-model:value="model[field.key]"
    :options="programOptions"
    :filter-option="filterProgramOption"
    :placeholder="field.placeholder || '选择当前打开的窗口程序，或输入程序路径 / 进程名'"
    style="width: 100%"
  />
  <a-select v-else-if="field.type === 'mouseButton'" v-model:value="model[field.key]" style="width: 100%">
    <a-select-option :value="1">左键</a-select-option>
    <a-select-option :value="2">右键</a-select-option>
    <a-select-option :value="3">中键</a-select-option>
    <a-select-option :value="4">滚轮上</a-select-option>
    <a-select-option :value="5">滚轮下</a-select-option>
  </a-select>
  <KeyCaptureField
    v-else-if="field.type === 'key'"
    :model-value="model[field.key]"
    @update:model-value="model[field.key] = $event"
  />
  <a-input
    v-else-if="field.type === 'text'"
    v-model:value="model[field.key]"
    :placeholder="field.placeholder || '请输入内容'"
  >
    <template v-if="field.showLiteralType" #suffix>
      <span class="literal-type">{{ classifyLiteralType(model[field.key]) }}</span>
    </template>
  </a-input>
  <a-textarea
    v-else-if="field.type === 'textarea'"
    v-model:value="model[field.key]"
    :auto-size="{ minRows: 3, maxRows: 6 }"
    :placeholder="field.placeholder || '请输入内容'"
  />
</template>

<style scoped>
.literal-type {
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  user-select: none;
  pointer-events: none;
}
</style>
