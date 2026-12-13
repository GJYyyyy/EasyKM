<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import {
  keyConfig,
  vkDisplayName,
  selectScript,
  startScript,
  stopScript,
  clearError,
  fitWindowToContent,
  hotkeys,
} from '../store'

// ── 按键捕获 ──────────────────────────────────────────────
// 点「点击选择按键」进入捕获态：按钮变 primary 并禁用（文字不变），
// 输入框显示加载中，按任意单键即选中（取 Windows VK 键码）。
// 空格 / F1~F12 / 方向键等都能直接捕获，无需手打按键名。Esc 取消。
// 输入框全程只读，键值只能通过捕获获得。
const capturing = ref(false)

// 输入框只读展示：数字键码显示为键名（Space / F1 / ← 等）
const keyDisplay = computed(() => vkDisplayName(keyConfig.key))

function onCaptureKey(e) {
  e.preventDefault()
  e.stopPropagation()
  stopCapture()
  if (e.key === 'Escape') return
  keyConfig.key = e.keyCode
}

function onCaptureBlur() {
  // 窗口失焦（如按下全局快捷键）也结束捕获
  stopCapture()
}

function stopCapture() {
  if (!capturing.value) return
  capturing.value = false
  document.removeEventListener('keydown', onCaptureKey, true)
  window.removeEventListener('blur', onCaptureBlur)
  fitWindowToContent()
}

function startCapture() {
  if (capturing.value) return
  clearError()
  capturing.value = true
  document.addEventListener('keydown', onCaptureKey, true)
  window.addEventListener('blur', onCaptureBlur)
  fitWindowToContent()
}

onMounted(() => {
  // 进入键盘连点页自动选中对应脚本
  clearError()
  selectScript('spamKeyPress')
  fitWindowToContent()
})

onUnmounted(() => {
  stopCapture()
  // 退出连点页时清空选中项（不停脚本），避免其它页面用启动快捷键启动脚本
  selectScript(null)
})
</script>

<template>
  <a-space direction="vertical" size="middle" style="padding: 1rem;">
    <a-breadcrumb>
      <a-breadcrumb-item><router-link to="/" @click="clearError">EasyKM</router-link></a-breadcrumb-item>
      <a-breadcrumb-item>键盘连点</a-breadcrumb-item>
    </a-breadcrumb>

    <a-form :model="keyConfig" layout="vertical">
      <a-form-item label="键盘按键">
        <a-space>
          <a-spin :spinning="capturing" size="small">
            <a-input :value="keyDisplay" readonly class="key-input" placeholder="请点击右侧按钮选择按键" />
          </a-spin>
          <a-button :type="capturing ? 'primary' : 'default'" :disabled="capturing" @click="startCapture">
            <AppIcon name="capture" />点击选择按键
          </a-button>
        </a-space>
      </a-form-item>

      <a-form-item label="间隔时间">
        <a-input-number v-model:value="keyConfig.intervalMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item label="启动延迟">
        <a-input-number v-model:value="keyConfig.delayMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item label="持续时间" tooltip="设置为 0 则不限制运行时间">
        <a-input-number v-model:value="keyConfig.durationMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item>
        <a-space>
          <a-button type="primary" @click="startScript"><AppIcon name="play" />启动({{ hotkeys.start }})</a-button>
          <a-button @click="stopScript"><AppIcon name="stop" />停止({{ hotkeys.stop }})</a-button>
        </a-space>
      </a-form-item>
    </a-form>
  </a-space>
</template>

<style scoped>
.key-input {
  width: 160px;
}
</style>
