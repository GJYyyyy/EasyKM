<script setup>
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message, Modal } from 'ant-design-vue'
import CommandDialogHost from './components/CommandDialogHost.vue'
import CountdownAlert from './components/CountdownAlert.vue'
import FeedbackModal from './components/FeedbackModal.vue'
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
let unsubBackendPrompt = null
let unsubGbilLostPrompt = null
let unsubGbilLostCancelled = null
let unsubNavigateRecord = null
let unsubOpenFeedback = null
const feedbackOpen = ref(false)
let feedbackPrevSize = null

// 脚本结束提示同一时间只保留最新一条：连续执行短脚本时先关掉上一条，避免弹框叠加。
let scriptFinishedModal = null
function showScriptFinishedModal(type, config) {
  if (scriptFinishedModal) {
    const previous = scriptFinishedModal
    scriptFinishedModal = null
    try { previous.destroy() } catch (_) { /* 已关闭的实例忽略 */ }
  }
  let modal = null
  modal = Modal[type]({
    ...config,
    okText: '确定',
    afterClose: () => {
      const wasCurrent = scriptFinishedModal === modal
      if (wasCurrent) scriptFinishedModal = null
      if (wasCurrent && pendingBackendPrompt) {
        const payload = pendingBackendPrompt
        pendingBackendPrompt = null
        showBackendSwitchPrompt(payload)
      }
    },
  })
  scriptFinishedModal = modal
}

// gbil 硬件切换确认：在主窗口显示，用户选择结果回传主进程。
// 若此时脚本结束提示还开着，等它关闭后再弹出，避免两个弹框叠在一起。
let pendingBackendPrompt = null
function handleBackendSwitchPrompt(payload) {
  if (scriptFinishedModal) {
    pendingBackendPrompt = payload || {}
    return
  }
  showBackendSwitchPrompt(payload || {})
}

let backendPromptModal = null
function showBackendSwitchPrompt(payload) {
  if (backendPromptModal) {
    const previous = backendPromptModal
    backendPromptModal = null
    try { previous.destroy() } catch (_) { /* 已关闭的实例忽略 */ }
  }
  let answered = false
  let modal = null
  modal = Modal.confirm({
    title: '检测到 gbil 硬件',
    content: '脚本已运行结束，检测到已连接 gbil 专用硬件。是否切换到 gbil 硬件后端？',
    okText: '切换到 gbil',
    cancelText: '保持当前后端',
    centered: true,
    width: 400,
    maskClosable: false,
    keyboard: false,
    afterClose: () => {
      if (backendPromptModal === modal) backendPromptModal = null
    },
    onOk: async () => {
      answered = true
      let r = null
      try {
        r = await window.easykm.respondBackendSwitchPrompt(true)
      } catch (err) {
        r = { ok: false, error: err?.message || String(err) }
      }
      if (!r || !r.ok) {
        message.error((r && r.error) || '切换到 gbil 硬件后端失败')
        return
      }
      if (r.switched) message.success('已切换到 gbil 硬件后端')
    },
    onCancel: () => {
      if (answered) return
      answered = true
      try {
        const ret = window.easykm.respondBackendSwitchPrompt(false)
        if (ret && typeof ret.catch === 'function') ret.catch(() => {})
      } catch (_) { /* ignore */ }
    },
  })
  backendPromptModal = modal
}

// 脚本以 gbil 运行中硬件被拔出：脚本已暂停，询问切换到 Win32 继续还是停止脚本。
let gbilLostModal = null
function closeGbilLostPrompt() {
  if (!gbilLostModal) return
  const entry = gbilLostModal
  gbilLostModal = null
  entry.suppress = true
  try { entry.modal && entry.modal.destroy() } catch (_) { /* 已关闭的实例忽略 */ }
}
function showGbilLostPrompt() {
  closeGbilLostPrompt()
  const entry = { modal: null, suppress: false }
  let answered = false
  let modal = null
  modal = Modal.confirm({
    title: 'gbil 硬件已断开',
    content: '检测到 gbil 专用硬件已被拔出，脚本已暂停。是否切换到 Win32 模拟后端并继续运行当前脚本？',
    okText: '切换到 Win32 并继续',
    cancelText: '停止脚本',
    centered: true,
    width: 420,
    maskClosable: false,
    keyboard: false,
    closable: false,
    afterClose: () => {
      if (gbilLostModal === entry) gbilLostModal = null
    },
    onOk: async () => {
      if (entry.suppress) return
      answered = true
      let r = null
      try {
        r = await window.easykm.respondGbilLostPrompt(true)
      } catch (err) {
        r = { ok: false, error: err?.message || String(err) }
      }
      if (!r || !r.ok) {
        message.error((r && r.error) || '切换到 Win32 后端失败')
        return
      }
      if (r.resumed) message.success('已切换到 Win32 后端，脚本继续运行')
    },
    onCancel: () => {
      if (entry.suppress || answered) return
      answered = true
      try {
        const ret = window.easykm.respondGbilLostPrompt(false)
        if (ret && typeof ret.catch === 'function') ret.catch(() => {})
      } catch (_) { /* ignore */ }
    },
  })
  entry.modal = modal
  gbilLostModal = entry
}

const router = useRouter()

// 设置窗口只同步设置和运行态，不挂载脚本命令弹窗宿主。
const isSettingsWindow = location.hash.startsWith('#/settings')
const isPickerWindow = location.hash.startsWith('#/picker')

async function openFeedbackDialog() {
  if (isSettingsWindow || isPickerWindow || feedbackOpen.value) return
  feedbackPrevSize = { width: window.innerWidth, height: window.innerHeight }
  setWindowAutoFitSuspended(true)
  try {
    await window.easykm.resizeWindow(640, 640)
  } catch (_) { /* 尺寸调整失败时仍打开弹窗 */ }
  feedbackOpen.value = true
}

function closeFeedbackDialog() {
  if (!feedbackOpen.value) return
  feedbackOpen.value = false
  const prev = feedbackPrevSize
  feedbackPrevSize = null
  setWindowAutoFitSuspended(false)
  if (prev && prev.width > 0 && prev.height > 0) {
    try {
      const ret = window.easykm.resizeWindow(prev.width, prev.height)
      if (ret && typeof ret.catch === 'function') ret.catch(() => {})
    } catch (_) { /* ignore */ }
  } else {
    fitWindowToContent()
  }
}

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
  // 托盘「反馈与建议」/ 设置页按钮：主进程显示主窗口后通知打开反馈弹窗
  unsubOpenFeedback = window.easykm.onOpenFeedback(() => {
    openFeedbackDialog()
  })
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
  // 脚本运行结束后检测到 gbil 硬件时，主进程询问是否切换到 gbil 后端
  unsubBackendPrompt = window.easykm.onBackendSwitchPrompt((payload) => {
    handleBackendSwitchPrompt(payload)
  })
  // 脚本以 gbil 运行中硬件被拔出：主进程暂停脚本并询问是否切到 Win32 继续
  unsubGbilLostPrompt = window.easykm.onGbilLostPrompt(() => {
    showGbilLostPrompt()
  })
  // 提示未回答时脚本已被停止（停止快捷键 / 超限等）：关闭提示框
  unsubGbilLostCancelled = window.easykm.onGbilLostCancelled(() => {
    closeGbilLostPrompt()
  })
  // 脚本结束状态提示：成功绿色、失败红色、手动停止蓝色
  unsubScriptFinished = window.easykm.onScriptFinished((payload) => {
    // 脚本已结束，可能残留的「硬件断开」提示先关掉，避免与结束提示叠在一起。
    closeGbilLostPrompt()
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
  if (unsubBackendPrompt) unsubBackendPrompt()
  if (unsubGbilLostPrompt) unsubGbilLostPrompt()
  if (unsubGbilLostCancelled) unsubGbilLostCancelled()
  if (unsubNavigateRecord) unsubNavigateRecord()
  if (unsubOpenFeedback) unsubOpenFeedback()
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
    <FeedbackModal
      v-if="!isSettingsWindow && !isPickerWindow"
      :open="feedbackOpen"
      @close="closeFeedbackDialog"
    />
    <a-alert
      v-if="lastError"
      type="error"
      :message="lastError"
      show-icon
    />
  </a-config-provider>
</template>
