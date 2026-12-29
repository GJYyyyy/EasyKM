<script setup>
import { onMounted, onUnmounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import HotkeyHint from '../components/HotkeyHint.vue'
import KeyCaptureField from '../components/KeyCaptureField.vue'
import DurationField from '../components/DurationField.vue'
import {
  keyConfig,
  selectScript,
  startScript,
  stopScript,
  clearError,
  fitWindowToContent,
  hotkeys,
} from '../store'

onMounted(() => {
  // 进入键盘连点页自动选中对应脚本
  clearError()
  selectScript('spamKeyPress')
  fitWindowToContent()
})

onUnmounted(() => {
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
        <KeyCaptureField
          v-model="keyConfig.key"
          @capture-start="clearError(); fitWindowToContent()"
          @capture-end="fitWindowToContent()"
        />
      </a-form-item>

      <a-form-item label="间隔时间">
        <DurationField v-model="keyConfig.intervalMs" />
      </a-form-item>

      <a-form-item label="启动延迟">
        <DurationField v-model="keyConfig.delayMs" />
      </a-form-item>

      <a-form-item label="持续时间" tooltip="设置为 0 则不限制运行时间">
        <DurationField v-model="keyConfig.durationMs" />
      </a-form-item>

      <a-form-item>
        <a-space>
          <a-button type="primary" @click="startScript"><AppIcon name="play" />启动(<HotkeyHint :hotkey="hotkeys.start" />)</a-button>
          <a-button @click="stopScript"><AppIcon name="stop" />停止(<HotkeyHint :hotkey="hotkeys.stop" />)</a-button>
        </a-space>
      </a-form-item>
    </a-form>
  </a-space>
</template>
