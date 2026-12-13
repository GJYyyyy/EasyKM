<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  startHotkey: { type: String, default: 'F5' },
  stopHotkey: { type: String, default: 'F6' },
  existingNames: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'start'])

const name = ref('')
const countdown = ref(0)
const inputRef = ref()
let timer = null
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

function localScriptName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
  ].join('')
}

function clearTimer() {
  if (!timer) return
  clearInterval(timer)
  timer = null
}

function reset() {
  clearTimer()
  countdown.value = 0
}

function validateName() {
  const trimmed = String(name.value ?? '').trim()
  if (!trimmed) throw new Error('脚本名不能为空')
  if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符')
  if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
    throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线')
  }
  if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称')
  if (props.existingNames.some((item) => String(item).trim().toLowerCase() === trimmed.toLowerCase())) {
    throw new Error('同一来源下已存在同名脚本')
  }
  return trimmed
}

function beginCountdown() {
  if (countdown.value > 0) return
  try {
    validateName()
  } catch (err) {
    message.error(err.message || String(err))
    return
  }
  countdown.value = 3
  timer = setInterval(() => {
    countdown.value -= 1
    if (countdown.value > 0) return
    clearTimer()
    emit('start', validateName())
  }, 1000)
}

function cancel() {
  reset()
  emit('close')
}

watch(() => props.open, async (open) => {
  reset()
  if (!open) return
  name.value = localScriptName()
  await nextTick()
  inputRef.value?.focus()
  inputRef.value?.select()
})

defineExpose({ beginCountdown })
onBeforeUnmount(clearTimer)
</script>

<template>
  <a-modal
    :open="open"
    title="录制脚本"
    :footer="null"
    :closable="countdown === 0"
    :mask-closable="countdown === 0"
    @cancel="cancel"
  >
    <a-form layout="vertical">
      <a-form-item label="脚本名称" required>
        <a-input
          ref="inputRef"
          v-model:value="name"
          :maxlength="32"
          show-count
          :disabled="countdown > 0"
          placeholder="请输入脚本名称"
        />
      </a-form-item>

      <a-alert
        v-if="countdown > 0"
        type="info"
        show-icon
        :message="`${countdown} 秒后开始录制，可使用 ${stopHotkey} 停止录制。`"
      />
      <a-alert
        v-else
        type="info"
        show-icon
        message="开始后窗口会自动隐藏，录制期间可使用停止快捷键结束录制。"
      />

      <a-form-item style="margin-top: 16px; margin-bottom: 0">
        <a-space>
          <a-button type="primary" :disabled="countdown > 0" @click="beginCountdown">
            <AppIcon name="record" />开始录制（{{ startHotkey }}）
          </a-button>
          <a-button :disabled="countdown > 0" @click="cancel"><AppIcon name="cancel" />取消</a-button>
        </a-space>
      </a-form-item>
    </a-form>
  </a-modal>
</template>
