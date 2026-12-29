<script setup>
import { ref, watch, nextTick, onBeforeUnmount, onMounted } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import HotkeyHint from './HotkeyHint.vue'
import CountdownAlert from './CountdownAlert.vue'
import { validateScriptName } from '../functions/scriptName'

const props = defineProps({
  open: { type: Boolean, default: false },
  startHotkey: { type: String, default: 'Ctrl+Alt+F5' },
  stopHotkey: { type: String, default: 'Ctrl+Alt+F6' },
  isAdmin: { type: Boolean, default: false },
  existingNames: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'start', 'stop'])

const name = ref('')
const mode = ref('all')
const delayMs = ref(3000)
const countdown = ref(0)
const modeOptions = [
  { value: 'all', label: '全部' },
  { value: 'keyboard', label: '仅键盘' },
  { value: 'mouse', label: '仅鼠标' },
  { value: 'mouseNoMove', label: '仅鼠标（但不含移动）' },
]
const inputRef = ref()
let unsubCountdown = null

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

function reset() {
  countdown.value = 0
}

function validateName() {
  return validateScriptName(name.value, props.existingNames)
}

function beginCountdown() {
  if (countdown.value > 0) return
  try {
    validateName()
  } catch (err) {
    message.error(err.message || String(err))
    return
  }
  const wait = Number(delayMs.value)
  if (!Number.isFinite(wait) || wait < 0) {
    message.error('录制启动时间必须是非负毫秒数')
    return
  }
  emit('start', { name: validateName(), mode: mode.value, delayMs: wait })
}

function cancel() {
  reset()
  emit('close')
}

watch(() => props.open, async (open) => {
  reset()
  if (!open) return
  name.value = localScriptName()
  mode.value = 'all'
  delayMs.value = 3000
  await nextTick()
  inputRef.value?.focus()
  inputRef.value?.select()
})

onMounted(() => {
  unsubCountdown = window.easykm.onRecordingCountdown((payload) => {
    countdown.value = Number(payload?.remainingMs || 0)
  })
})

defineExpose({ beginCountdown })
onBeforeUnmount(() => {
  if (unsubCountdown) unsubCountdown()
})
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

      <a-form-item label="录制命令" required>
        <a-select v-model:value="mode" :options="modeOptions" :disabled="countdown > 0" />
      </a-form-item>

      <a-form-item label="录制启动时间" required>
        <a-input-number
          v-model:value="delayMs"
          :min="0"
          :precision="0"
          :disabled="countdown > 0"
          addon-after="毫秒"
          style="width: 100%"
        />
      </a-form-item>

      <CountdownAlert
        v-if="countdown > 0"
        :remaining-ms="countdown"
        action="开始录制"
        :stop-hotkey="stopHotkey"
      />
      <a-alert
        v-else-if="isAdmin"
        type="info"
        show-icon
        message="开始后窗口会自动隐藏，录制期间可使用停止快捷键结束录制。"
      />
      <a-alert
        v-else
        type="warning"
        show-icon
        message="当前以普通权限运行，无法录制以管理员身份运行的窗口，相关热键也可能失效。如需录制这类窗口，请退出后以管理员身份重新启动 EasyKM。"
      />

      <a-form-item style="margin-top: 16px; margin-bottom: 0">
        <a-space>
          <a-button type="primary" :disabled="countdown > 0" @click="beginCountdown">
            <AppIcon name="record" />开始录制（<HotkeyHint :hotkey="startHotkey" :fit-chars="12" />）
          </a-button>
          <a-button v-if="countdown > 0" danger @click="emit('stop')">
            <AppIcon name="stop" />停止录制（<HotkeyHint :hotkey="stopHotkey" :fit-chars="12" />）
          </a-button>
          <a-button v-else @click="cancel"><AppIcon name="cancel" />取消</a-button>
        </a-space>
      </a-form-item>
    </a-form>
  </a-modal>
</template>
