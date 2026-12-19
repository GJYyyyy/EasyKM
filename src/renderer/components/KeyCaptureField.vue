<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { vkDisplayName } from '../functions/keyboard'

const props = defineProps({
  modelValue: { type: [Number, String], default: null },
  disabled: { type: Boolean, default: false },
  placeholder: { type: String, default: '请点击右侧按钮选择按键' },
})
const emit = defineEmits(['update:modelValue', 'capture-start', 'capture-end'])

const capturing = ref(false)
const display = computed(() => vkDisplayName(props.modelValue))

function stopCapture() {
  if (!capturing.value) return
  capturing.value = false
  document.removeEventListener('keydown', onCaptureKey, true)
  window.removeEventListener('blur', stopCapture)
  emit('capture-end')
}

function onCaptureKey(event) {
  if (!capturing.value) return
  event.preventDefault()
  event.stopPropagation()
  const keyCode = event.keyCode
  stopCapture()
  if (event.key === 'Escape') return
  emit('update:modelValue', keyCode)
}

function startCapture() {
  if (props.disabled || capturing.value) return
  capturing.value = true
  document.addEventListener('keydown', onCaptureKey, true)
  window.addEventListener('blur', stopCapture)
  emit('capture-start')
}

onBeforeUnmount(stopCapture)
</script>

<template>
  <div class="key-capture-row">
    <a-spin :spinning="capturing" size="small" class="key-capture-spin">
      <a-input :value="display" readonly :placeholder="placeholder" class="key-capture-input" />
    </a-spin>
    <a-button
      class="key-capture-btn"
      :type="capturing ? 'primary' : 'default'"
      :disabled="disabled || capturing"
      @click="startCapture"
    >
      <AppIcon name="capture" />{{ capturing ? '请按下按键' : '点击选择按键' }}
    </a-button>
  </div>
</template>

<style scoped>
.key-capture-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}

.key-capture-spin {
  flex: 1 1 0;
  min-width: 0;
  display: block;
}

.key-capture-spin :deep(.ant-spin-container) {
  width: 100%;
}

.key-capture-input {
  width: 100%;
  min-width: 0;
}

.key-capture-btn {
  flex: 0 0 auto;
}
</style>
