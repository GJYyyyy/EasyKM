<script setup>
import { reactive, computed, onMounted } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from '../components/AppIcon.vue'
import {
  settingsInfo,
  scriptRunning,
  loadSettingsInfo,
  clearError,
  fitWindowToContent,
} from '../store'

// 快捷键预设只有 F1~F12 单键，组合键与字母/数字单键不提供：
// 字母/数字作为全局热键会拦截正常输入。
const fallbackOptions = ['F7', 'F8', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F9', 'F10', 'F11', 'F12']
const options = computed(() =>
  settingsInfo.hotkeyOptions.length ? settingsInfo.hotkeyOptions : fallbackOptions
)

const form = reactive({
  recordStartHotkey: 'F5',
  recordStopHotkey: 'F6',
  startHotkey: 'F7',
  stopHotkey: 'F8',
  pickerToggleHotkey: 'F9',
  backend: 'gbil',
  hideWindowOnRun: false,
})

// 只有探针确认硬件存在时才显示后端切换项；脚本运行时整张表单只读。
const hasHardware = computed(() => !!settingsInfo.backend.hardware)
const disabled = computed(() => !!scriptRunning.value)

async function load() {
  clearError()
  const r = await loadSettingsInfo()
  if (r && r.ok) {
    form.recordStartHotkey = r.settings.recordStartHotkey
    form.recordStopHotkey = r.settings.recordStopHotkey
    form.startHotkey = r.settings.startHotkey
    form.stopHotkey = r.settings.stopHotkey
    form.pickerToggleHotkey = r.settings.pickerToggleHotkey
    form.backend = r.backend.backend || r.settings.backend
    form.hideWindowOnRun = !!r.settings.hideWindowOnRun
  }
  fitWindowToContent()
}

async function saveHotkeys() {
  if (disabled.value) return
  try {
    const r = await window.easykm.setHotkeys(
      form.recordStartHotkey,
      form.recordStopHotkey,
      form.startHotkey,
      form.stopHotkey,
      form.pickerToggleHotkey
    )
    if (!r || !r.ok) {
      message.error((r && r.error) || '快捷键设置失败')
      // 主进程已回退到默认键并持久化，这里按默认值刷新表单
      form.recordStartHotkey = 'F5'
      form.recordStopHotkey = 'F6'
      form.startHotkey = 'F7'
      form.stopHotkey = 'F8'
      form.pickerToggleHotkey = 'F9'
    } else {
      message.success(
        `快捷键已生效：${r.hotkeys.recordStart} 录制 / ${r.hotkeys.recordStop} 停止录制 / ` +
        `${r.hotkeys.start} 启动 / ${r.hotkeys.stop} 停止 / ` +
        `${r.hotkeys.pickerToggle} 取点取色截屏（仅取色窗口打开时生效）`
      )
    }
    await loadSettingsInfo()
  } catch (err) {
    message.error(err.message || String(err))
  }
  fitWindowToContent()
}

async function saveBehavior() {
  if (disabled.value) return
  try {
    const r = await window.easykm.setHideWindowOnRun(form.hideWindowOnRun)
    if (!r || !r.ok) {
      message.error((r && r.error) || '设置失败')
    } else {
      message.success('运行窗口设置已保存')
    }
    await loadSettingsInfo()
  } catch (err) {
    message.error(err.message || String(err))
  }
  fitWindowToContent()
}

async function changeBackend(value) {
  if (disabled.value) return
  try {
    const r = await window.easykm.setBackend(value)
    if (!r || !r.ok) {
      message.error((r && r.error) || '后端切换失败')
    } else {
      message.success(`后端已切换：${r.backend.backend}`)
    }
    await loadSettingsInfo()
    form.backend = settingsInfo.backend.backend || form.backend
  } catch (err) {
    message.error(err.message || String(err))
  }
  fitWindowToContent()
}

onMounted(load)
</script>

<template>
  <a-space direction="vertical" size="middle" style="padding: 1rem;">
    <a-breadcrumb>
      <a-breadcrumb-item>EasyKM</a-breadcrumb-item>
      <a-breadcrumb-item>设置</a-breadcrumb-item>
    </a-breadcrumb>

    <a-alert
      v-if="disabled"
      type="info"
      message="脚本运行中，设置项暂不可修改"
      show-icon
    />

    <a-form :model="form" layout="vertical" :disabled="disabled">
      <a-form-item label="录制启动快捷键">
        <a-select v-model:value="form.recordStartHotkey" :disabled="disabled">
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="录制停止快捷键">
        <a-select v-model:value="form.recordStopHotkey" :disabled="disabled">
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="启动快捷键">
        <a-select v-model:value="form.startHotkey" :disabled="disabled">
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="停止快捷键">
        <a-select v-model:value="form.stopHotkey" :disabled="disabled">
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="取点取色截屏快捷键">
        <a-select v-model:value="form.pickerToggleHotkey" :disabled="disabled">
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
        <div class="setting-hint">仅在「取点取色」窗口打开时生效：按一下截屏一次、覆盖上一张，可用方向键、方向按钮或点击整体视图移动准星。窗口关闭后该键不生效。</div>
      </a-form-item>

      <a-form-item>
        <a-button type="primary" :disabled="disabled" @click="saveHotkeys"><AppIcon name="confirm" />应用快捷键</a-button>
      </a-form-item>

      <a-form-item label="运行时隐藏窗口">
        <a-switch v-model:checked="form.hideWindowOnRun" :disabled="disabled" />
        <div class="setting-hint">默认为“否”。开启后启动脚本会隐藏窗口；弹窗命令和结束提示会临时恢复窗口。</div>
      </a-form-item>

      <a-form-item>
        <a-button :disabled="disabled" @click="saveBehavior"><AppIcon name="confirm" />保存运行设置</a-button>
      </a-form-item>

      <a-form-item v-if="hasHardware" label="运行后端">
        <a-select v-model:value="form.backend" :disabled="disabled" @change="changeBackend">
          <a-select-option value="gbil">专用硬件</a-select-option>
          <a-select-option value="win32">Win32 模拟</a-select-option>
        </a-select>
      </a-form-item>
    </a-form>
  </a-space>
</template>

<style scoped>
.setting-hint {
  margin-top: 6px;
  color: #8c8c8c;
  font-size: 12px;
}
</style>
