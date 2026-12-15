<script setup>
import { computed, ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import {
  getCommandDefinition,
  MOUSE_MOVE_TYPES,
  MOUSE_MOVE_MODE_OPTIONS,
} from '../commandCatalog'
import { vkDisplayName } from '../store'

const props = defineProps({
  open: { type: Boolean, default: false },
  command: { type: Object, default: null },
  editing: { type: Boolean, default: false },
  availableVariables: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'save'])

const params = ref({})
// 记录正在捕获的字段名（如 key、leftKey、rightKey），捕获结果写回该字段。
const capturingField = ref('')
const moveMode = ref('moveMouseTo')
const activeTemplateField = ref('message')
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
const templateTokens = computed(() => {
  const names = ['lastResult', ...props.availableVariables.filter((name) => name !== 'lastResult')]
  return [...new Set(names)]
})

// 部分字段只在特定来源/模式下显示，例如“设置变量”的固定值与条件右值。
function matchesVisibleCondition(condition) {
  const actual = params.value[condition.key]
  if (Object.prototype.hasOwnProperty.call(condition, 'value') && actual !== condition.value) return false
  if (Array.isArray(condition.in) && !condition.in.includes(actual)) return false
  if (Array.isArray(condition.not) && condition.not.includes(actual)) return false
  return true
}

const visibleFields = computed(() => {
  return (definition.value?.fields || []).filter((field) => {
    const all = field.visibleWhenAll
      || (field.visibleWhen ? [field.visibleWhen] : [])
    if (!all.every(matchesVisibleCondition)) return false
    if (Array.isArray(field.visibleWhenAny) && !field.visibleWhenAny.some(matchesVisibleCondition)) return false
    return true
  })
})
const inputFields = computed(() => visibleFields.value.filter((field) => field.type !== 'warning'))
const warningFields = computed(() => visibleFields.value.filter((field) => field.type === 'warning'))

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

function cloneCommand(command) {
  return {
    ...command,
    params: { ...(command?.params || {}) },
  }
}

watch(() => props.open, async (open) => {
  stopCapture()
  if (!open) return
  params.value = props.command ? cloneCommand(props.command).params : {}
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

function onCaptureKey(event) {
  const field = capturingField.value
  if (!field) return
  event.preventDefault()
  event.stopPropagation()
  stopCapture()
  if (event.key === 'Escape') return
  params.value[field] = event.keyCode
}

function onCaptureBlur() {
  stopCapture()
}

function startCapture(fieldKey) {
  if (!fieldKey || capturingField.value) return
  capturingField.value = fieldKey
  document.addEventListener('keydown', onCaptureKey, true)
  window.addEventListener('blur', onCaptureBlur)
}

function stopCapture() {
  if (!capturingField.value) return
  capturingField.value = ''
  document.removeEventListener('keydown', onCaptureKey, true)
  window.removeEventListener('blur', onCaptureBlur)
}

function validateField(field) {
  const value = params.value[field.key]
  if (field.required && (value === '' || value === null || value === undefined)) {
    throw new Error(`请填写${field.label}`)
  }
  if (field.type === 'number') {
    const number = Number(value)
    if (!Number.isFinite(number)) throw new Error(`${field.label}必须是数字`)
    if (field.min !== undefined && number < field.min) throw new Error(`${field.label}不能小于 ${field.min}`)
    if (field.max !== undefined && number > field.max) throw new Error(`${field.label}不能大于 ${field.max}`)
    params.value[field.key] = number
  }
  if (field.type === 'key' && !Number.isInteger(Number(value))) {
    throw new Error('请选择有效按键')
  }
  if (field.type === 'mouseButton' && ![1, 2, 3, 4, 5].includes(Number(value))) {
    throw new Error('请选择有效鼠标键')
  }
  if (field.type === 'caseSensitive' && ![0, 1].includes(Number(value))) {
    throw new Error('请选择大小写敏感状态')
  }
  if (field.type === 'select' && !field.options?.some((option) => option.value === value)) {
    throw new Error(`请选择有效的${field.label}`)
  }
  if (field.type === 'text') {
    const text = String(value ?? '')
    if (field.pattern && !new RegExp(field.pattern).test(text.trim())) {
      throw new Error(field.patternMessage || `${field.label}格式不正确`)
    }
    if (field.key === 'name' && text.trim() === 'lastResult') {
      throw new Error('lastResult 是内置名称，不能作为变量名')
    }
  }
}

function submit() {
  try {
    if (!definition.value || !props.command) return
    for (const field of inputFields.value) validateField(field)
    if (params.value.mind !== undefined && Number(params.value.mind) > Number(params.value.maxd)) {
      throw new Error('最小延迟不能大于最大延迟')
    }
    const result = cloneCommand(props.command)
    if (definition.value?.modeSelector) result.type = moveMode.value
    result.params = { ...params.value }
    emit('save', result)
  } catch (err) {
    message.error(err.message || String(err))
  }
}

onBeforeUnmount(stopCapture)
</script>

<template>
  <a-modal
    :open="open"
    :title="modalTitle"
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
      <a-alert v-if="alertMessage" type="info" :message="alertMessage" show-icon />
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
      <a-form-item
        v-for="field in inputFields"
        :key="field.key"
        :label="field.label"
        :required="field.required"
      >
        <a-input-number
          v-if="field.type === 'number'"
          v-model:value="params[field.key]"
          :min="field.min"
          :max="field.max"
          :precision="0"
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
        <a-select v-else-if="field.type === 'mouseButton'" v-model:value="params[field.key]" style="width: 100%">
          <a-select-option :value="1">左键</a-select-option>
          <a-select-option :value="2">右键</a-select-option>
          <a-select-option :value="3">中键</a-select-option>
          <a-select-option :value="4">滚轮上</a-select-option>
          <a-select-option :value="5">滚轮下</a-select-option>
        </a-select>
        <a-space v-else-if="field.type === 'key'">
          <a-input :value="vkDisplayName(params[field.key])" readonly placeholder="请点击右侧按钮选择按键" />
          <a-button
            :type="capturingField === field.key ? 'primary' : 'default'"
            :disabled="!!capturingField"
            @click="startCapture(field.key)"
          >
            <AppIcon name="capture" />{{ capturingField === field.key ? '请按下按键' : '点击选择按键' }}
          </a-button>
        </a-space>
        <a-input
          v-else-if="field.type === 'text'"
          v-model:value="params[field.key]"
          :placeholder="field.placeholder || '请输入内容'"
          @focus="onTemplateFocus(field.key)"
        />
        <a-textarea
          v-else-if="field.type === 'textarea'"
          v-model:value="params[field.key]"
          :auto-size="{ minRows: 3, maxRows: 6 }"
          :placeholder="field.placeholder || '请输入内容'"
          @focus="onTemplateFocus(field.key)"
        />
      </a-form-item>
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
</style>
