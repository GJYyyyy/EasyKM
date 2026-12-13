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
})
const emit = defineEmits(['close', 'save'])

const params = ref({})
const capturing = ref(false)
const moveMode = ref('moveMouseTo')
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
  if (!definition.value?.fields.length) return '该命令没有参数，点击确定即可。'
  return ''
})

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
  moveMode.value = definition.value?.modeSelector && MOUSE_MOVE_TYPES.has(props.command?.type)
    ? props.command.type
    : 'moveMouseTo'
  await nextTick()
})

function onCaptureKey(event) {
  event.preventDefault()
  event.stopPropagation()
  stopCapture()
  if (event.key === 'Escape') return
  params.value.key = event.keyCode
}

function onCaptureBlur() {
  stopCapture()
}

function startCapture() {
  if (capturing.value) return
  capturing.value = true
  document.addEventListener('keydown', onCaptureKey, true)
  window.addEventListener('blur', onCaptureBlur)
}

function stopCapture() {
  if (!capturing.value) return
  capturing.value = false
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
}

function submit() {
  try {
    if (!definition.value || !props.command) return
    for (const field of definition.value.fields) validateField(field)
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
      <a-form-item
        v-for="field in definition?.fields || []"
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
        <a-select v-else-if="field.type === 'mouseButton'" v-model:value="params[field.key]" style="width: 100%">
          <a-select-option :value="1">左键</a-select-option>
          <a-select-option :value="2">右键</a-select-option>
          <a-select-option :value="3">中键</a-select-option>
          <a-select-option :value="4">滚轮上</a-select-option>
          <a-select-option :value="5">滚轮下</a-select-option>
        </a-select>
        <a-space v-else-if="field.type === 'key'">
          <a-input :value="vkDisplayName(params[field.key])" readonly placeholder="请点击右侧按钮选择按键" />
          <a-button :type="capturing ? 'primary' : 'default'" :disabled="capturing" @click="startCapture">
            <AppIcon name="capture" />{{ capturing ? '请按下按键' : '点击选择按键' }}
          </a-button>
        </a-space>
        <a-textarea
          v-else-if="field.type === 'textarea'"
          v-model:value="params[field.key]"
          :auto-size="{ minRows: 3, maxRows: 6 }"
          placeholder="请输入字符串内容"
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
