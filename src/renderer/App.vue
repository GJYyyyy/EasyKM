<script setup>
import { onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  lastError,
  initConfigs,
  loadSettingsInfo,
  scriptRunning,
} from './store'

const router = useRouter()
let unsubNavigate = null
let unsubRunning = null
let unsubRejected = null

onMounted(() => {
  // 应用启动时把初始参数写入主进程，并拉取持久化设置
  initConfigs()
  loadSettingsInfo()

  // 托盘「设置」入口：主进程恢复窗口后让渲染层切到设置页
  unsubNavigate = window.easykm.onNavigateSettings(() => {
    router.push('/settings')
  })
  // 脚本运行态：设置页据此禁用表单
  unsubRunning = window.easykm.onScriptRunningChanged((running) => {
    scriptRunning.value = !!running
  })
  // 首页（或任意无选中脚本页面）按启动快捷键时给出可见提示
  unsubRejected = window.easykm.onStartRejected((text) => {
    message.warning(text || '请先进入鼠标连点或键盘连点页面，再启动脚本')
  })
})

onUnmounted(() => {
  if (unsubNavigate) unsubNavigate()
  if (unsubRunning) unsubRunning()
  if (unsubRejected) unsubRejected()
})
</script>

<template>
  <a-config-provider>
    <router-view />
    <a-alert
      v-if="lastError"
      type="error"
      :message="lastError"
      show-icon
    />
  </a-config-provider>
</template>
