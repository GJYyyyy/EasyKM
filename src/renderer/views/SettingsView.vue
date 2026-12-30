<script setup>
import { reactive, computed, onMounted, onUnmounted, ref, nextTick, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'
import {
  settingsInfo,
  scriptRunning,
  loadSettingsInfo,
  clearError,
} from '../store'
import HotkeyInput from '../components/HotkeyInput.vue'

// 快捷键控件：修饰键多选（Ctrl/Alt/Shift）+ 主键下拉；配置由主进程随设置一并下发。
const FALLBACK_HOTKEY_MODIFIERS = ['Ctrl', 'Alt', 'Shift']
const FALLBACK_HOTKEY_KEYS = [
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  ...'0123456789'.split(''),
]
const hotkeyOptions = computed(() => {
  const opts = settingsInfo.hotkeyOptions
  return {
    modifiers:
      opts && Array.isArray(opts.modifiers) && opts.modifiers.length
        ? opts.modifiers
        : FALLBACK_HOTKEY_MODIFIERS,
    keys:
      opts && Array.isArray(opts.keys) && opts.keys.length ? opts.keys : FALLBACK_HOTKEY_KEYS,
  }
})

const form = reactive({
  recordStartHotkey: 'Ctrl+Alt+F5',
  recordStopHotkey: 'Ctrl+Alt+F6',
  startHotkey: 'Ctrl+Alt+F7',
  stopHotkey: 'Ctrl+Alt+F8',
  pickerToggleHotkey: 'Ctrl+Alt+F9',
  backend: 'gbil',
  hideWindowOnRun: false,
  autoStart: false,
  maxRuntimeHours: 24,
  logEnabled: false,
  logPort: 4466,
  ocrEngine: 'windows',
  imageMatchEngine: 'opencv',
})

// 只有探针/硬件监控确认硬件在位时才显示后端切换项；脚本运行时整张表单只读。
const hasHardware = computed(() => !!settingsInfo.backend.hardware)
const disabled = computed(() => !!scriptRunning.value)
const hotkeySaving = ref(false)
const behaviorSaving = ref(false)
const maxRuntimeSaving = ref(false)
const logEnabledSaving = ref(false)
const logPortSaving = ref(false)
const engineSaving = ref(false)
const scriptsDirInfo = computed(() => settingsInfo.scriptsDir || { currentDir: '', defaultDir: '', isCustom: false })
const installInfo = computed(() => settingsInfo.installLocation || {
  currentDir: '',
  exeDir: '',
  versionDir: '',
  isPackaged: false,
  isSquirrel: false,
  canMigrate: false,
  reason: '',
})
const installBusy = ref(false)

// 后端由主进程在任何窗口/硬件插拔触发切换后，设置页表单值跟随同步；
// 「运行后端」显示/隐藏变化时重新自适应窗口高度。
watch(
  () => settingsInfo.backend.backend,
  (value) => {
    if (value) form.backend = value
  }
)
watch(hasHardware, () => fitSettingsWindow())

async function migrateInstallDir() {
  if (disabled.value || installBusy.value) return
  if (!installInfo.value.canMigrate) {
    message.info(installInfo.value.reason === 'portable'
      ? '免安装版直接移动整个程序文件夹即可'
      : '开发模式下不支持迁移安装目录')
    return
  }
  installBusy.value = true
  let picked = null
  try {
    picked = await window.easykm.chooseInstallDir()
  } catch (err) {
    picked = { ok: false, error: err?.message || String(err) }
  } finally {
    installBusy.value = false
  }
  if (!picked || picked.canceled) return
  if (!picked.ok) {
    message.error((picked && picked.error) || '选择安装目录失败')
    return
  }
  const target = picked.path
  const current = picked.currentDir || installInfo.value.currentDir
  Modal.confirm({
    title: '迁移安装目录',
    content: `将把 EasyKM 从\n${current}\n迁移到\n${target}\n\n迁移时会关闭应用，移动完成后自动从新位置重启，并更新快捷方式和卸载信息。目标目录需为空文件夹。`,
    okText: '迁移并重启',
    cancelText: '取消',
    centered: true,
    width: 460,
    onOk: async () => {
      let ret = null
      try {
        ret = await window.easykm.migrateInstallDir(target)
      } catch (err) {
        ret = { ok: false, error: err?.message || String(err) }
      }
      if (!ret || !ret.ok) {
        message.error((ret && ret.error) || '迁移安装目录失败')
        return
      }
      message.info('正在关闭应用并迁移安装目录，请稍候…')
    },
  })
}

// 应用内更新状态（由主进程维护并推送）。设置页只负责展示与触发检查/安装。
const updateInfo = reactive({
  supported: false,
  reason: '',
  currentVersion: '',
  status: 'idle',
  error: '',
  releaseName: '',
  lastCheckedAt: null,
})
const updateLoaded = ref(false)
let unsubUpdateState = null

function applyUpdateState(state) {
  if (!state || typeof state !== 'object') return
  updateInfo.supported = !!state.supported
  updateInfo.reason = state.reason || ''
  updateInfo.currentVersion = state.currentVersion || ''
  updateInfo.status = state.status || (state.supported ? 'idle' : 'unsupported')
  updateInfo.error = state.error || ''
  updateInfo.releaseName = state.releaseName || ''
  updateInfo.lastCheckedAt = state.lastCheckedAt || null
  updateLoaded.value = true
}

async function loadUpdateState() {
  try {
    const state = await window.easykm.getUpdateState()
    applyUpdateState(state)
  } catch (_) {
    updateLoaded.value = true
  }
}

const updateBusy = computed(() => ['checking', 'downloading', 'installing'].includes(updateInfo.status))
const updateStatusText = computed(() => {
  if (!updateInfo.supported) {
    if (updateInfo.reason === 'dev') return '开发模式不支持应用内更新。'
    if (updateInfo.reason === 'platform') return '当前系统不支持应用内更新。'
    return '当前为免安装版，不支持应用内更新。'
  }
  switch (updateInfo.status) {
    case 'checking':
      return '正在检查更新…'
    case 'downloading':
      return '发现新版本，正在后台下载（可继续使用，不影响运行脚本）…'
    case 'downloaded':
      return updateInfo.releaseName
        ? `新版本（${updateInfo.releaseName}）已下载，重启后生效。`
        : '新版本已下载，重启后生效。'
    case 'up-to-date':
      return '当前已是最新版本。'
    case 'error':
      return '检查更新失败，请稍后重试；当前版本仍可正常使用。'
    case 'installing':
      return '正在重启并安装更新…'
    default:
      return '点击「检查更新」从 GitHub Releases 检查新版本。'
  }
})
const updateAlertType = computed(() => {
  if (!updateInfo.supported) return ''
  switch (updateInfo.status) {
    case 'downloaded':
    case 'up-to-date':
      return 'success'
    case 'error':
      return 'error'
    case 'checking':
    case 'downloading':
    case 'installing':
      return 'info'
    default:
      return ''
  }
})
const updateCheckDisabled = computed(() => {
  if (!updateInfo.supported || !updateLoaded.value) return true
  if (updateBusy.value) return true
  if (updateInfo.status === 'downloaded') return true
  return false
})
const updateCheckLabel = computed(() => {
  if (updateInfo.status === 'checking') return '检查中…'
  if (updateInfo.status === 'downloading') return '下载中…'
  return '检查更新'
})
const updateInstallDisabled = computed(() => disabled.value || updateInfo.status === 'installing')

// 设置页使用独立滚动容器：内容小于屏幕高度时窗口贴合内容，超过时窗口限高并内部滚动。
const pageRef = ref(null)
document.documentElement.classList.add('settings-window')
document.body.classList.add('settings-window')

let fitTimer = null

async function measureAndResizeSettingsWindow() {
  const page = pageRef.value
  if (!page) return
  const width = Math.ceil(page.offsetWidth)
  const height = Math.ceil(page.scrollHeight)
  if (!width || !height) return
  try {
    await window.easykm.resizeWindow(width, height)
  } catch (err) {
    message.error(err?.message || String(err))
  }
}

function fitSettingsWindow() {
  nextTick(() => {
    let done = false
    const run = () => {
      if (done) return
      done = true
      if (fitTimer) {
        clearTimeout(fitTimer)
        fitTimer = null
      }
      measureAndResizeSettingsWindow()
    }
    // Ant Design Vue 的 CSS-in-JS 在首帧之后才注入样式，双 rAF 等布局稳定；
    // 窗口被遮挡或处于后台时 rAF 可能暂停，用定时器兜底保证仍会自适应。
    requestAnimationFrame(() => requestAnimationFrame(run))
    if (fitTimer) clearTimeout(fitTimer)
    fitTimer = setTimeout(run, 150)
  })
}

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
    form.autoStart = !!r.settings.autoStart
    form.maxRuntimeHours = Number(r.settings.maxRuntimeHours ?? 24)
    form.logEnabled = r.settings.logEnabled === true
    form.logPort = Number(r.settings.logPort ?? 4466)
    form.ocrEngine = r.settings.ocrEngine === 'tesseract' ? 'tesseract' : 'windows'
    form.imageMatchEngine = r.settings.imageMatchEngine === 'native' ? 'native' : 'opencv'
  }
  fitSettingsWindow()
}

async function saveOcrEngine(value) {
  if (disabled.value || engineSaving.value) return
  engineSaving.value = true
  try {
    const r = await window.easykm.setOcrEngine(value)
    if (!r || !r.ok) {
      message.error((r && r.error) || '保存文字识别引擎失败')
    } else {
      message.success(value === 'tesseract' ? '文字识别引擎已切换为 Tesseract 5' : '文字识别引擎已切换为 Windows 内置 OCR')
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    engineSaving.value = false
  }
  await loadSettingsInfo()
  form.ocrEngine = settingsInfo.settings.ocrEngine === 'tesseract' ? 'tesseract' : 'windows'
  fitSettingsWindow()
}

async function saveImageMatchEngine(value) {
  if (disabled.value || engineSaving.value) return
  engineSaving.value = true
  try {
    const r = await window.easykm.setImageMatchEngine(value)
    if (!r || !r.ok) {
      message.error((r && r.error) || '保存图片识别引擎失败')
    } else {
      message.success(value === 'native' ? '图片识别引擎已切换为自研算法' : '图片识别引擎已切换为 OpenCV')
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    engineSaving.value = false
  }
  await loadSettingsInfo()
  form.imageMatchEngine = settingsInfo.settings.imageMatchEngine === 'native' ? 'native' : 'opencv'
  fitSettingsWindow()
}

async function changeAutoStart(checked) {
  if (disabled.value || !settingsInfo.isPackaged) return
  try {
    const r = await window.easykm.setAutoStart(!!checked)
    if (!r || !r.ok) {
      message.error((r && r.error) || '设置跟随系统启动失败')
    } else {
      message.success(checked ? '已开启跟随系统启动' : '已关闭跟随系统启动')
    }
  } catch (err) {
    message.error(err.message || String(err))
  }
  await loadSettingsInfo()
  form.autoStart = !!settingsInfo.settings.autoStart
  fitSettingsWindow()
}

async function saveMaxRuntime() {
  if (disabled.value || maxRuntimeSaving.value) return
  const raw = form.maxRuntimeHours
  const hours = Number(raw)
  const current = Number(settingsInfo.settings.maxRuntimeHours ?? 24)
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(hours) || hours < 0) {
    message.error('最长脚本运行时间必须是非负数字（小时）')
    form.maxRuntimeHours = current
    return
  }
  if (hours === current) return
  maxRuntimeSaving.value = true
  try {
    const r = await window.easykm.setMaxRuntimeHours(hours)
    if (!r || !r.ok) {
      message.error((r && r.error) || '保存最长脚本运行时间失败')
    } else {
      message.success(`最长脚本运行时间已保存：${hours > 0 ? `${hours} 小时` : '不限制'}`)
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    maxRuntimeSaving.value = false
  }
  await loadSettingsInfo()
  form.maxRuntimeHours = Number(settingsInfo.settings.maxRuntimeHours ?? 24)
  fitSettingsWindow()
}

function onMaxRuntimeChange(value) {
  form.maxRuntimeHours = value
  saveMaxRuntime()
}

async function saveLogEnabled(checked) {
  if (disabled.value || logEnabledSaving.value) return
  logEnabledSaving.value = true
  try {
    const r = await window.easykm.setLogEnabled(!!checked)
    if (!r || !r.ok) {
      message.error((r && r.error) || (checked ? '开启日志服务失败' : '关闭日志服务失败'))
    } else if (checked) {
      if (r.changed) {
        message.warning(`端口 ${r.requested} 已被占用，已改用最近可用端口 ${r.port} 并保存`)
      } else {
        message.success(`日志服务已开启：${r.urls && r.urls[0] ? r.urls[0] : ''}`)
      }
    } else {
      message.success('日志服务已关闭')
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    logEnabledSaving.value = false
  }
  await loadSettingsInfo()
  form.logEnabled = settingsInfo.settings.logEnabled === true
  form.logPort = Number(settingsInfo.settings.logPort ?? 4466)
  fitSettingsWindow()
}

function onLogEnabledChange(checked) {
  form.logEnabled = !!checked
  saveLogEnabled(!!checked)
}

async function saveLogPort() {
  if (disabled.value || logPortSaving.value) return
  const raw = form.logPort
  const port = Number(raw)
  const current = Number(settingsInfo.settings.logPort ?? 4466)
  if (raw === null || raw === undefined || raw === '' || !Number.isInteger(port) || port < 1024 || port > 65535) {
    message.error('日志端口必须是 1024 到 65535 之间的整数')
    form.logPort = current
    return
  }
  if (port === current) return
  logPortSaving.value = true
  try {
    const r = await window.easykm.setLogPort(port)
    if (!r || !r.ok) {
      message.error((r && r.error) || '保存日志端口失败')
    } else if (r.changed) {
      message.warning(`端口 ${port} 已被占用，已改用最近可用端口 ${r.port} 并保存`)
    } else {
      message.success(`日志端口已保存：${r.port}`)
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    logPortSaving.value = false
  }
  await loadSettingsInfo()
  form.logPort = Number(settingsInfo.settings.logPort ?? 4466)
  fitSettingsWindow()
}

function onLogPortChange(value) {
  form.logPort = value
  saveLogPort()
}

async function chooseScriptsDir() {
  if (disabled.value) return
  try {
    const r = await window.easykm.chooseScriptsDir()
    if (!r || !r.ok) {
      message.error((r && r.error) || '更改脚本存放目录失败')
    } else if (!r.canceled) {
      if (r.changed) {
        const kept = r.kept ? `，${r.kept} 个同 ID 较新脚本已保留` : ''
        message.success(`脚本存放目录已更新，已迁移 ${r.migrated} 个脚本${kept}`)
      } else {
        message.info('脚本存放目录未变化')
      }
    }
  } catch (err) {
    message.error(err.message || String(err))
  }
  await loadSettingsInfo()
  fitSettingsWindow()
}

async function resetScriptsDir() {
  if (disabled.value || !scriptsDirInfo.value.isCustom) return
  try {
    const r = await window.easykm.resetScriptsDir()
    if (!r || !r.ok) {
      message.error((r && r.error) || '恢复默认脚本存放目录失败')
    } else if (r.changed) {
      message.success(`已恢复默认目录，已迁移 ${r.migrated} 个脚本`)
    }
  } catch (err) {
    message.error(err.message || String(err))
  }
  await loadSettingsInfo()
  fitSettingsWindow()
}

async function saveHotkeys() {
  if (disabled.value || hotkeySaving.value) return
  hotkeySaving.value = true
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
      // 失败时主进程会保留修改前的快捷键（运行/录制中则未做修改），以主进程实际设置为准重新加载。
      // 以主进程实际设置为准重新加载，避免表单显示与生效值不一致。
      await load()
    } else {
      message.success(
        `快捷键已生效：${r.hotkeys.recordStart} 录制 / ${r.hotkeys.recordStop} 停止录制 / ` +
        `${r.hotkeys.start} 启动 / ${r.hotkeys.stop} 停止 / ` +
        `${r.hotkeys.pickerToggle} 取点取色截屏（仅取色窗口打开时生效）`
      )
      await loadSettingsInfo()
    }
  } catch (err) {
    message.error(err.message || String(err))
    await load()
  } finally {
    hotkeySaving.value = false
  }
  fitSettingsWindow()
}

function onHotkeyChange(key, value) {
  form[key] = value
  saveHotkeys()
}

async function saveBehavior() {
  if (disabled.value || behaviorSaving.value) return
  behaviorSaving.value = true
  try {
    const r = await window.easykm.setHideWindowOnRun(form.hideWindowOnRun)
    if (!r || !r.ok) {
      message.error((r && r.error) || '设置失败')
      await loadSettingsInfo()
      form.hideWindowOnRun = !!settingsInfo.settings.hideWindowOnRun
    } else {
      message.success('运行窗口设置已保存')
      await loadSettingsInfo()
    }
  } catch (err) {
    message.error(err.message || String(err))
    await loadSettingsInfo()
    form.hideWindowOnRun = !!settingsInfo.settings.hideWindowOnRun
  } finally {
    behaviorSaving.value = false
  }
  fitSettingsWindow()
}

function onHideWindowChange(checked) {
  form.hideWindowOnRun = !!checked
  saveBehavior()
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
  fitSettingsWindow()
}

async function checkForUpdates() {
  try {
    const r = await window.easykm.checkForUpdates()
    if (r && r.state) applyUpdateState(r.state)
    if (!r || !r.ok) {
      message.error((r && r.error) || '检查更新失败')
    }
  } catch (err) {
    message.error(err?.message || String(err))
  }
}

async function installUpdate() {
  if (disabled.value) {
    message.warning('脚本运行中，请先停止脚本再重启更新')
    return
  }
  try {
    const r = await window.easykm.installUpdate()
    if (r && r.state) applyUpdateState(r.state)
    if (!r || !r.ok) {
      message.error((r && r.error) || '重启更新失败')
    }
  } catch (err) {
    message.error(err?.message || String(err))
  }
}

async function openReleasesPage() {
  try {
    const r = await window.easykm.openReleasesPage()
    if (!r || !r.ok) {
      message.error((r && r.error) || '打开发布页失败')
    }
  } catch (err) {
    message.error(err?.message || String(err))
  }
}

async function openFeedbackDialog() {
  try {
    const r = await window.easykm.openFeedbackDialog()
    if (!r || !r.ok) message.error((r && r.error) || '打开反馈窗口失败')
  } catch (err) {
    message.error(err?.message || String(err))
  }
}

onMounted(() => {
  unsubUpdateState = window.easykm.onUpdateState(applyUpdateState)
  loadUpdateState()
  load()
})

onUnmounted(() => {
  if (unsubUpdateState) {
    unsubUpdateState()
    unsubUpdateState = null
  }
  if (fitTimer) {
    clearTimeout(fitTimer)
    fitTimer = null
  }
  document.documentElement.classList.remove('settings-window')
  document.body.classList.remove('settings-window')
})
</script>

<template>
  <div ref="pageRef" class="settings-page">
    <a-space direction="vertical" size="middle">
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
      <a-divider orientation="left" plain class="section-divider">快捷键</a-divider>
      <a-form-item label="录制启动快捷键">
        <HotkeyInput
          :value="form.recordStartHotkey"
          :modifiers="hotkeyOptions.modifiers"
          :keys="hotkeyOptions.keys"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('recordStartHotkey', value)"
        />
      </a-form-item>
      <a-form-item label="录制停止快捷键">
        <HotkeyInput
          :value="form.recordStopHotkey"
          :modifiers="hotkeyOptions.modifiers"
          :keys="hotkeyOptions.keys"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('recordStopHotkey', value)"
        />
      </a-form-item>
      <a-form-item label="启动快捷键">
        <HotkeyInput
          :value="form.startHotkey"
          :modifiers="hotkeyOptions.modifiers"
          :keys="hotkeyOptions.keys"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('startHotkey', value)"
        />
      </a-form-item>

      <a-form-item label="停止快捷键">
        <HotkeyInput
          :value="form.stopHotkey"
          :modifiers="hotkeyOptions.modifiers"
          :keys="hotkeyOptions.keys"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('stopHotkey', value)"
        />
      </a-form-item>

      <a-form-item label="取点取色截屏快捷键">
        <HotkeyInput
          :value="form.pickerToggleHotkey"
          :modifiers="hotkeyOptions.modifiers"
          :keys="hotkeyOptions.keys"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('pickerToggleHotkey', value)"
        />
        <div class="setting-hint narrow-hint">
          支持 Ctrl / Alt / Shift 叠加 F1–F12、A–Z、0–9（如 Ctrl+Alt+F7），字母/数字主键必须至少选一个修饰键；
          继续兼容单个 F1–F12；不支持 Win 键。修改任一快捷键后立即保存并生效，五个快捷键不能重复；
          被其它程序占用或不可用时提示并保留原设置。取点取色截屏键仅在「取点取色」窗口打开时生效：
          按一下截屏一次、覆盖上一张，可用方向键、方向按钮或点击整体视图移动准星。窗口关闭后该键不生效。
        </div>
      </a-form-item>

      <a-divider orientation="left" plain class="section-divider">运行</a-divider>
      <a-form-item label="运行时隐藏窗口">
        <a-switch
          v-model:checked="form.hideWindowOnRun"
          :disabled="disabled || behaviorSaving"
          @change="onHideWindowChange"
        />
        <div class="setting-hint narrow-hint">默认为“否”。开启后启动脚本会隐藏窗口；弹窗命令和结束提示会临时恢复窗口。切换后立即保存。</div>
      </a-form-item>

      <a-form-item label="最长脚本运行时间">
        <a-input-number
          v-model:value="form.maxRuntimeHours"
          :min="0"
          :max="87600"
          :step="1"
          :precision="2"
          addon-after="小时"
          style="width: 180px"
          :disabled="disabled || maxRuntimeSaving"
          @change="onMaxRuntimeChange"
        />
        <div class="setting-hint narrow-hint">
          默认 24 小时，设为 0 表示不限制。修改后立即保存。脚本开始执行后计时（不含启动倒计时），
          超限自动停止并提示“脚本已超限停止”。
        </div>
      </a-form-item>

      <a-divider orientation="left" plain class="section-divider">日志</a-divider>
      <a-form-item label="启动日志">
        <a-switch
          v-model:checked="form.logEnabled"
          :disabled="disabled || logEnabledSaving"
          @change="onLogEnabledChange"
        />
        <div class="setting-hint narrow-hint">
          默认关闭，且程序每次启动都不会自动开启；开启后立即启动本地 HTTP 日志服务（监听所有 IPv4 网卡），
          关闭后立即停止。仅开启时下方「日志端口」可编辑。
        </div>
      </a-form-item>

      <a-form-item label="日志端口">
        <a-input-number
          v-model:value="form.logPort"
          :min="1024"
          :max="65535"
          :step="1"
          :precision="0"
          style="width: 180px"
          :disabled="disabled || logPortSaving || !form.logEnabled"
          @change="onLogPortChange"
        />
        <div class="setting-hint narrow-hint">
          默认 4466。开启「启动日志」时探测该端口，若被占用则依次加 1 直到找到可用端口；
          修改后立即重新探测并保存，被占用时顺延到最近可用端口并提示。
          网页实时显示 easymkm-native.exe 的输出，仅在内存中保留、不写入文件。
        </div>
        <div v-if="form.logEnabled && settingsInfo.logUrls.length" class="log-url-list">
          <div class="log-url-label">当前访问地址：</div>
          <div v-for="url in settingsInfo.logUrls" :key="url" class="log-url">{{ url }}</div>
          <div class="setting-hint narrow-hint">局域网内其它设备也可通过上方对应地址访问；若系统防火墙弹窗请允许访问。</div>
        </div>
      </a-form-item>

      <a-divider orientation="left" plain class="section-divider">图像识别</a-divider>
      <a-form-item label="文字识别引擎">
        <a-select
          v-model:value="form.ocrEngine"
          style="width: 240px"
          :disabled="disabled || engineSaving"
          @change="saveOcrEngine"
        >
          <a-select-option value="windows">Windows 内置 OCR（默认）</a-select-option>
          <a-select-option value="tesseract">Tesseract 5（第三方）</a-select-option>
        </a-select>
        <div class="setting-hint narrow-hint">
          默认 Windows 内置 OCR，可切换为随程序分发的 Tesseract 5（离线，含 chi_sim + eng 语言包），修改后立即保存。
          所选引擎不可用时（如语言包缺失）会直接报错，不会自动改用另一引擎。
        </div>
      </a-form-item>

      <a-form-item label="图片识别引擎">
        <a-select
          v-model:value="form.imageMatchEngine"
          style="width: 240px"
          :disabled="disabled || engineSaving"
          @change="saveImageMatchEngine"
        >
          <a-select-option value="opencv">OpenCV（默认）</a-select-option>
          <a-select-option value="native">自研算法（NCC 粗到精）</a-select-option>
        </a-select>
        <div class="setting-hint narrow-hint">
          作用于「搜索图片位置」的模板匹配与条件中的图片相等 / 不等 / 相似 / 不似比较；「取区域图片」只是截图存 PNG，不受影响。
          默认 OpenCV 全分辨率精确匹配；自研 NCC 算法采用降采样粗搜索 + 原分辨率精定位，全屏找图更快但少数场景结果可能略有差异。
        </div>
      </a-form-item>

      <a-divider orientation="left" plain class="section-divider">系统</a-divider>
      <a-form-item label="跟随系统启动">
        <a-switch
          v-model:checked="form.autoStart"
          :disabled="disabled || !settingsInfo.isPackaged"
          @change="changeAutoStart"
        />
        <div class="setting-hint narrow-hint">
          默认关闭。开启后登录系统时在后台自动启动并驻留托盘，不显示主窗口；
          仅打包版生效，开发模式不可用。
        </div>
      </a-form-item>

      <a-form-item label="脚本存放目录">
        <div class="dir-path" :title="scriptsDirInfo.currentDir">{{ scriptsDirInfo.currentDir }}</div>
        <div class="dir-actions">
          <a-button :disabled="disabled" @click="chooseScriptsDir">选择目录</a-button>
          <a-button :disabled="disabled || !scriptsDirInfo.isCustom" @click="resetScriptsDir">恢复默认</a-button>
        </div>
        <div class="setting-hint narrow-hint">
          默认目录：{{ scriptsDirInfo.defaultDir }}。更改后会立即把当前脚本迁移到新目录；
          目标目录已有同 ID 脚本时保留较新的一份。脚本运行或录制期间不能更改。
        </div>
      </a-form-item>

      <a-form-item label="安装位置">
        <div class="dir-path" :title="installInfo.currentDir">{{ installInfo.currentDir || '—' }}</div>
        <div class="dir-actions">
          <a-button
            :disabled="disabled || installBusy || !installInfo.canMigrate"
            :loading="installBusy"
            @click="migrateInstallDir"
          >
            迁移安装目录
          </a-button>
        </div>
        <div class="setting-hint narrow-hint">
          <template v-if="installInfo.canMigrate">
            当前程序文件所在目录。迁移会关闭应用，把整个安装目录移动到新位置后自动重启，
            并同步更新桌面/开始菜单快捷方式和卸载信息；应用内更新在新位置继续可用。
            目标目录需为空文件夹；脚本运行或录制期间不能迁移。
          </template>
          <template v-else-if="installInfo.reason === 'portable'">
            当前为免安装版，直接移动整个程序文件夹即可，设置与脚本数据不受影响。
          </template>
          <template v-else>开发模式下不适用。</template>
        </div>
      </a-form-item>

      <a-form-item v-if="hasHardware" label="运行后端">
        <a-select v-model:value="form.backend" :disabled="disabled" @change="changeBackend">
          <a-select-option value="gbil">专用硬件</a-select-option>
          <a-select-option value="win32">Win32 模拟</a-select-option>
        </a-select>
        <div class="setting-hint narrow-hint">
          插上 gbil 硬件且当前无脚本运行时显示：偏好为「专用硬件」会自动切回 gbil；
          手动选过 Win32 模拟则保持 Win32。拔出硬件会自动降级 Win32 并隐藏此项。
          脚本运行期间不实时切换，结束后若检测到硬件会询问是否切换到 gbil。
        </div>
      </a-form-item>

      <a-form-item label="反馈与建议">
        <a-button @click="openFeedbackDialog">打开反馈窗口</a-button>
        <div class="setting-hint narrow-hint">
          描述使用体验、遇到的问题或功能建议，提交时通过系统默认浏览器打开 GitHub 新建 Issue 页面（公开页面，需 GitHub 账号）。
        </div>
      </a-form-item>
    </a-form>

    <a-divider orientation="left" plain class="section-divider">更新</a-divider>
    <div class="update-panel">
      <div class="update-version-row">
        <span class="update-label">当前版本</span>
        <span class="update-version">v{{ updateInfo.currentVersion || '—' }}</span>
      </div>
      <template v-if="updateLoaded">
        <div class="update-actions">
          <template v-if="updateInfo.supported">
            <a-button
              :loading="updateInfo.status === 'checking' || updateInfo.status === 'downloading'"
              :disabled="updateCheckDisabled"
              @click="checkForUpdates"
            >
              {{ updateCheckLabel }}
            </a-button>
            <a-button
              v-if="updateInfo.status === 'downloaded' || updateInfo.status === 'installing'"
              type="primary"
              :loading="updateInfo.status === 'installing'"
              :disabled="updateInstallDisabled"
              @click="installUpdate"
            >
              立即重启并更新
            </a-button>
          </template>
          <a-button v-else @click="openReleasesPage">打开发布页</a-button>
        </div>
        <template v-if="updateInfo.supported">
          <a-alert
            v-if="updateAlertType"
            class="update-alert"
            :type="updateAlertType"
            :message="updateStatusText"
            show-icon
          />
          <div v-else class="setting-hint narrow-hint update-hint">{{ updateStatusText }}</div>
          <div v-if="updateInfo.status === 'downloaded' && disabled" class="setting-hint narrow-hint update-hint update-warning">
            脚本运行中，请先停止脚本后再点击「立即重启并更新」。
          </div>
          <div class="setting-hint narrow-hint update-hint">
            启动后会后台检查一次更新（失败不打扰，可继续使用），也可手动检查。发现新版本会自动下载，
            下载完成后由你决定何时重启安装。仅通过 Setup.exe 安装的版本支持应用内更新，
            免安装 zip 版需手动下载；脚本运行或录制期间不能重启更新。更新包为完整安装包。
          </div>
        </template>
        <div v-else class="setting-hint narrow-hint update-hint">
          <template v-if="updateInfo.reason === 'portable'">
            应用内更新仅支持通过 Setup.exe 安装的版本；请点击「打开发布页」手动下载新版本。免安装版与安装版共用同一份设置和脚本数据。
          </template>
          <template v-else>应用内更新仅支持通过 Setup.exe 安装的 Windows 版本。</template>
        </div>
      </template>
      <div v-else class="setting-hint narrow-hint update-hint">正在读取更新状态…</div>
    </div>
    </a-space>
  </div>
</template>

<style scoped>
:global(html.settings-window),
:global(body.settings-window) {
  overflow: hidden;
}
:global(html.settings-window #app) {
  display: block;
}
.settings-page {
  box-sizing: border-box;
  width: max-content;
  max-height: 100vh;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 1rem;
}
.setting-hint {
  margin-top: 6px;
  color: #8c8c8c;
  font-size: 12px;
}
.section-divider {
  margin: 4px 0 18px;
}
.section-divider :deep(.ant-divider-inner-text) {
  color: #8c8c8c;
  font-size: 12px;
  font-weight: 500;
}
.narrow-hint {
  max-width: 420px;
  line-height: 1.5;
}
.dir-path {
  box-sizing: border-box;
  max-width: 420px;
  padding: 4px 8px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  background: #fafafa;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
  user-select: text;
}
.dir-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.log-url-list {
  margin-top: 8px;
  max-width: 420px;
}
.log-url-label {
  color: #595959;
  font-size: 12px;
  margin-bottom: 4px;
}
.log-url {
  padding: 3px 8px;
  margin-top: 4px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  background: #fafafa;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
  user-select: text;
}
.update-panel {
  width: 340px;
  max-width: 420px;
}
.update-version-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.update-label {
  color: #595959;
  font-size: 13px;
}
.update-version {
  font-family: Consolas, 'Courier New', monospace;
  font-size: 13px;
  color: #262626;
}
.update-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.update-alert {
  max-width: 420px;
  margin-bottom: 8px;
}
.update-hint {
  margin-top: 8px;
}
.update-warning {
  color: #d48806;
}
</style>
