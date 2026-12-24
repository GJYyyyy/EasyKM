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
  fitWindowToContent,
  setWindowAutoFitSuspended,
} from './store'

let unsubRunning = null
let unsubCountdown = null
let unsubRejected = null
let unsubSettingsChanged = null
let unsubScriptFinished = null
let unsubNavigateRecord = null

// 脚本结束提示同一时间只保留最新一条：连续执行短脚本时先关掉上一条，避免弹框叠加。
let scriptFinishedModal = null
function showScriptFinishedModal(type, config) {
  if (scriptFinishedModal) {
    const previous = scriptFinishedModal
    scriptFinishedModal = null
    try { previous.destroy() } catch (_) { /* 已关闭的实例忽略 */ }
  }
  const modal = Modal[type]({
    ...config,
    okText: '确定',
    afterClose: () => {
      if (scriptFinishedModal === modal) scriptFinishedModal = null
    },
  })
  scriptFinishedModal = modal
}

const router = useRouter()

// 设置窗口只同步设置和运行态，不挂载脚本命令弹窗宿主。
const isSettingsWindow = location.hash.startsWith('#/settings')
const isPickerWindow = location.hash.startsWith('#/picker')

// 首页内容很小，主窗口默认会被自适应到约 250px 宽，放不下固定宽度的 Modal。
// 提示期间先把主窗口撑到够放弹窗的尺寸（居中），关闭后恢复按内容自适应。
const STARTUP_NOTICE_WINDOW = { width: 448, height: 340 }

// 非管理员启动提示：每次进程启动在主窗口弹一次，把是否提权的选择权交给用户。
// 选择“保持现状”保持当前实例；选择“以管理员模式重启”时 UAC 失败/取消则保持当前实例并提示。
let startupNoticeOpen = false
async function showStartupAdminNotice() {
  if (startupNoticeOpen) return
  let notice = null
  try {
    notice = await window.easykm.getStartupNotice()
  } catch (_) {
    notice = null
  }
  if (!notice?.notAdmin) {
    setWindowAutoFitSuspended(false)
    fitWindowToContent()
    return
  }
  if (startupNoticeOpen) return
  startupNoticeOpen = true
  let restarting = false
  try {
    await window.easykm.resizeWindow(STARTUP_NOTICE_WINDOW.width, STARTUP_NOTICE_WINDOW.height)
  } catch (_) { /* 尺寸调整失败时仍显示弹窗 */ }
  Modal.confirm({
    title: '当前以普通权限运行',
    content: '当前非管理员模式启动，某些功能可能受限，建议使用管理员模式启动。',
    okText: '以管理员模式重启',
    cancelText: '保持现状',
    centered: true,
    width: 380,
    maskClosable: false,
    keyboard: false,
    afterClose: () => {
      startupNoticeOpen = false
      setWindowAutoFitSuspended(false)
      // 成功拉起管理员实例后本实例即将被新实例关闭，无需再缩回窗口。
      if (!restarting) fitWindowToContent()
    },
    onOk: async () => {
      try {
        const result = await window.easykm.restartAsAdmin()
        if (result?.ok) {
          restarting = true
        } else {
          message.error(result?.error || '无法以管理员模式启动')
        }
      } catch (err) {
        message.error(err?.message || String(err))
      }
    },
  })
}

onMounted(() => {
  if (!isSettingsWindow && !isPickerWindow) {
    setWindowAutoFitSuspended(true)
    showStartupAdminNotice()
  }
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
    // 固定 key：连续按启动快捷键只更新同一条提示，不堆叠 toast。
    message.warning({ content: text || '请先选择或进入一个脚本页面，再启动脚本', key: 'script-start-rejected' })
  })
  // 脚本结束状态提示：成功绿色、失败红色、手动停止蓝色
  unsubScriptFinished = window.easykm.onScriptFinished((payload) => {
    const content = payload?.message || ''
    if (payload?.status === 'success') {
      showScriptFinishedModal('success', { title: '脚本运行完毕', content })
    } else if (payload?.status === 'error') {
      showScriptFinishedModal('error', { title: '脚本运行失败', content: content || '未知错误' })
    } else if (payload?.status === 'stopped') {
      showScriptFinishedModal('info', { title: '脚本已停止', content: content || '脚本已被手动停止' })
    } else if (payload?.status === 'timeout') {
      showScriptFinishedModal('info', { title: '脚本已超限停止', content: '运行时间已达到设置的最长时长，脚本已自动停止。' })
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
