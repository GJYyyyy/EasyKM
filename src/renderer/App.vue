<script setup>
import { onMounted, onUnmounted } from 'vue'
import { message, Modal } from 'ant-design-vue'
import CommandDialogHost from './components/CommandDialogHost.vue'
import {
  lastError,
  initConfigs,
  loadSettingsInfo,
  scriptRunning,
  applySettingsChanged,
} from './store'

let unsubRunning = null
let unsubRejected = null
let unsubSettingsChanged = null
let unsubScriptFinished = null

onMounted(() => {
  // 应用启动时把初始参数写入主进程，并拉取持久化设置
  initConfigs()
  loadSettingsInfo()

  // 脚本运行态：设置页据此禁用表单
  unsubRunning = window.easykm.onScriptRunningChanged((running) => {
    scriptRunning.value = !!running
  })
  // 设置页独立窗口修改设置后，其它窗口同步刷新
  unsubSettingsChanged = window.easykm.onSettingsChanged(applySettingsChanged)
  // 首页（或任意无选中脚本页面）按启动快捷键时给出可见提示
  unsubRejected = window.easykm.onStartRejected((text) => {
    message.warning(text || '请先选择或进入一个脚本页面，再启动脚本')
  })
  // 脚本结束状态提示：成功绿色、失败红色、手动停止蓝色
  unsubScriptFinished = window.easykm.onScriptFinished((payload) => {
    const content = payload?.message || ''
    if (payload?.status === 'success') {
      Modal.success({ title: '脚本运行完毕', content, okText: '确定' })
    } else if (payload?.status === 'error') {
      Modal.error({ title: '脚本运行失败', content: content || '未知错误', okText: '确定' })
    } else if (payload?.status === 'stopped') {
      Modal.info({ title: '脚本已停止', content: content || '脚本已被手动停止', okText: '确定' })
    }
  })
})

onUnmounted(() => {
  if (unsubRunning) unsubRunning()
  if (unsubRejected) unsubRejected()
  if (unsubSettingsChanged) unsubSettingsChanged()
  if (unsubScriptFinished) unsubScriptFinished()
})
</script>

<template>
  <a-config-provider>
    <router-view />
    <CommandDialogHost />
    <a-alert
      v-if="lastError"
      type="error"
      :message="lastError"
      show-icon
    />
  </a-config-provider>
</template>
