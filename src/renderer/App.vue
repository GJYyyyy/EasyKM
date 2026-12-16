<script setup>
import { nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { message, Modal } from 'ant-design-vue'
import CommandDialogHost from './components/CommandDialogHost.vue'
import CountdownAlert from './components/CountdownAlert.vue'
import {
  lastError,
  initConfigs,
  loadSettingsInfo,
  scriptRunning,
  scriptCountdown,
  hotkeys,
  applySettingsChanged,
} from './store'

let unsubRunning = null
let unsubCountdown = null
let unsubRejected = null
let unsubSettingsChanged = null
let unsubScriptFinished = null
let unsubNavigateRecord = null

const router = useRouter()

// 设置窗口只同步设置和运行态，不挂载脚本命令弹窗宿主。
const isSettingsWindow = location.hash.startsWith('#/settings')

onMounted(() => {
  // 只有主窗口负责把内置脚本默认参数写入主进程。
  // 设置页是独立窗口，它同样会加载这个 App；如果也调用 initConfigs，
  // 会把用户已经设置好的鼠标连点/键盘连点参数重置成默认值。
  if (!location.hash.startsWith('#/settings')) initConfigs()
  loadSettingsInfo()

  // 脚本运行态：设置页据此禁用表单
  unsubRunning = window.easykm.onScriptRunningChanged((running) => {
    scriptRunning.value = !!running
    if (!running) scriptCountdown.value = null
  })
  unsubCountdown = window.easykm.onScriptCountdown((payload) => {
    scriptCountdown.value = payload
  })
  // 设置页独立窗口修改设置后，其它窗口同步刷新
  unsubSettingsChanged = window.easykm.onSettingsChanged(applySettingsChanged)
  // 托盘“录制脚本”：先跳转自定义脚本页，再通知页面打开录制弹窗。
  unsubNavigateRecord = window.easykm.onNavigateRecord(async () => {
    await router.push('/custom')
    await nextTick()
    window.dispatchEvent(new Event('easykm:open-record-modal'))
  })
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
  if (unsubCountdown) unsubCountdown()
  if (unsubRejected) unsubRejected()
  if (unsubSettingsChanged) unsubSettingsChanged()
  if (unsubScriptFinished) unsubScriptFinished()
  if (unsubNavigateRecord) unsubNavigateRecord()
})
</script>

<template>
  <a-config-provider>
    <router-view />
    <CommandDialogHost v-if="!isSettingsWindow" />
    <CountdownAlert
      v-if="!isSettingsWindow && scriptCountdown"
      :remaining-ms="scriptCountdown.remainingMs"
      action="启动脚本"
      :stop-hotkey="hotkeys.stop"
      floating
    />
    <a-alert
      v-if="lastError"
      type="error"
      :message="lastError"
      show-icon
    />
  </a-config-provider>
</template>
