<script setup>
import { onMounted } from 'vue'
import {
  mouseConfig,
  selectScript,
  startScript,
  stopScript,
  clearError,
  fitWindowToContent,
} from '../store'

onMounted(() => {
  // 进入鼠标连点页自动选中对应脚本
  clearError()
  selectScript('spamMouseClick')
  fitWindowToContent()
})
</script>

<template>
  <a-space direction="vertical" size="middle" style="padding: 1rem;">
    <a-breadcrumb>
      <a-breadcrumb-item><router-link to="/" @click="clearError">EasyKM</router-link></a-breadcrumb-item>
      <a-breadcrumb-item>鼠标连点</a-breadcrumb-item>
    </a-breadcrumb>

    <a-form :model="mouseConfig" layout="vertical">
      <a-form-item label="鼠标按键">
        <a-select v-model:value="mouseConfig.mouseButton">
          <a-select-option :value="1">左键</a-select-option>
          <a-select-option :value="2">右键</a-select-option>
          <a-select-option :value="3">中键</a-select-option>
          <a-select-option :value="4">滚轮上</a-select-option>
          <a-select-option :value="5">滚轮下</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="间隔时间">
        <a-input-number v-model:value="mouseConfig.intervalMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item label="启动延迟">
        <a-input-number v-model:value="mouseConfig.delayMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item label="持续时间" tooltip="设置为 0 则不限制运行时间">
        <a-input-number v-model:value="mouseConfig.durationMs" :min="0" addon-after="毫秒" />
      </a-form-item>

      <a-form-item>
        <a-space>
          <a-button type="primary" @click="startScript">启动(F7)</a-button>
          <a-button @click="stopScript">停止(F8)</a-button>
        </a-space>
      </a-form-item>
    </a-form>
  </a-space>
</template>
