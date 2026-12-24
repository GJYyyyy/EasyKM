<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import KeyCaptureField from './KeyCaptureField.vue'
import {
  getCommandDefinition,
  MOUSE_MOVE_TYPES,
  MOUSE_MOVE_MODE_OPTIONS,
} from '../functions/commandCatalog'
import { cloneCommand } from '../functions/commandTree'
import { getVisibleFields, validateField } from '../functions/formFields'
import { classifyLiteralType } from '../functions/literalType'

const props = defineProps({
  open: { type: Boolean, default: false },
  command: { type: Object, default: null },
  editing: { type: Boolean, default: false },
  availableVariables: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'save'])

const params = ref({})
const moveMode = ref('moveMouseTo')
const activeTemplateField = ref('message')
const windowList = ref([])
const windowsLoading = ref(false)
const definition = computed(() => getCommandDefinition(props.command?.type))
const moveModeOption = computed(() => {
  if (!definition.value?.modeSelector) return null
  return MOUSE_MOVE_MODE_OPTIONS.find((option) => option.value === moveMode.value) || null
})
const modalTitle = computed(() => {
  const label = moveModeOption.value?.label || definition.value?.label || ''
  return `${props.editing ? '编辑' : '插入'}命令：${label}`
})
const alertMessage = computed(() => {
  if (moveModeOption.value) return moveModeOption.value.hint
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

const activeFields = computed(() => definition.value?.fields)
const visibleFields = computed(() => {
  const fields = getVisibleFields(activeFields.value, params.value)
  if (!definition.value?.modeSelector) return fields
  // 同一套坐标字段在三种移动方式下含义不同，标签按当前方式显示（基点与落点偏移由全局命令设置）。
  const labels = {
    moveMouseTo: ['X 坐标', 'Y 坐标'],
    moveMouseRelative: ['X 位移', 'Y 位移'],
    moveMouseRelativeToBase: ['相对点 X 偏移', '相对点 Y 偏移'],
  }[moveMode.value]
  if (!labels) return fields
  return fields.map((field) => {
    if (field.key === 'x') return { ...field, label: labels[0] }
    if (field.key === 'y') return { ...field, label: labels[1] }
    return field
  })
})
const inputFields = computed(() => visibleFields.value.filter((field) => field.type !== 'warning'))
const warningFields = computed(() => visibleFields.value.filter((field) => field.type === 'warning'))
// 条件命令（if/ifElse/while）的字段带 column 标记，弹窗用左/中/右三栏 + divider 展示。
const conditionLayout = computed(() => (definition.value?.fields || []).some((field) => field.column))
const modalWidth = computed(() => (conditionLayout.value ? 800 : 520))
const formSections = computed(() => {
  if (!conditionLayout.value) {
    return [{ key: 'default', title: '', fields: inputFields.value, emptyText: '' }]
  }
  return [
    { key: 'left', title: '左值', fields: inputFields.value.filter((field) => field.column === 'left') },
    { key: 'operator', title: '比较', fields: inputFields.value.filter((field) => field.column === 'operator') },
    { key: 'right', title: '右值', fields: inputFields.value.filter((field) => field.column === 'right'), emptyText: '当前比较方式不需要右值' },
  ]
})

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
  // 打开含窗口选择字段的弹窗时重新加载当前窗口列表。
  if ((definition.value?.fields || []).some((field) => field.type === 'windowSelect')) {
    windowList.value = []
    refreshWindows()
  }
  // 兼容旧脚本：颜色相似条件早期没有容差字段，补默认值与执行器保持一致。
  if (params.value.tolerance === undefined && ['colorSimilar', 'colorNotSimilar'].includes(params.value.operator)) {
    params.value.tolerance = 10
  }
  activeTemplateField.value = 'message'
  // 兼容旧脚本：删除曾经用于快捷插入的废弃字段，消息文本本身就是唯一来源。
  if (hasTemplateHint.value) {
    delete params.value.messageSource
    delete params.value.messageVariable
  }
  moveMode.value = definition.value?.modeSelector && MOUSE_MOVE_TYPES.has(props.command?.type)
    ? props.command.type
    : 'moveMouseTo'
  await nextTick()
})

function submit() {
  try {
    if (!definition.value || !props.command) return
    for (const field of inputFields.value) validateField(field, params.value)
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
    if (definition.value?.modeSelector) result.type = moveMode.value
    result.params = { ...params.value }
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
      <a-form-item v-if="definition?.modeSelector" label="移动方式" required>
        <a-select v-model:value="moveMode" style="width: 100%">
          <a-select-option
            v-for="option in MOUSE_MOVE_MODE_OPTIONS"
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
      <div :class="conditionLayout ? 'condition-grid' : ''">
        <template v-for="(section, index) in formSections" :key="section.key">
          <a-divider
            v-if="conditionLayout && index > 0"
            type="vertical"
            class="condition-divider"
          />
          <div :class="conditionLayout ? 'condition-col' : ''">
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

.condition-grid {
  display: flex;
  align-items: stretch;
}

.condition-col {
  flex: 1 1 0;
  min-width: 0;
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
</style>
