<script setup>
import { reactive, computed, onMounted, onUnmounted, ref, nextTick } from 'vue'
import { message } from 'ant-design-vue'
import {
  settingsInfo,
  scriptRunning,
  loadSettingsInfo,
  clearError,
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
  autoStart: false,
  maxRuntimeHours: 24,
  logPort: 4466,
})

// 只有探针确认硬件存在时才显示后端切换项；脚本运行时整张表单只读。
const hasHardware = computed(() => !!settingsInfo.backend.hardware)
const disabled = computed(() => !!scriptRunning.value)
const hotkeySaving = ref(false)
const behaviorSaving = ref(false)
const maxRuntimeSaving = ref(false)
const logPortSaving = ref(false)
const scriptsDirInfo = computed(() => settingsInfo.scriptsDir || { currentDir: '', defaultDir: '', isCustom: false })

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
    form.logPort = Number(r.settings.logPort ?? 4466)
  }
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
      // 失败时主进程可能已回退默认键，或保持原值（如录制中）；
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

onMounted(load)

onUnmounted(() => {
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
      <a-form-item label="录制启动快捷键">
        <a-select
          v-model:value="form.recordStartHotkey"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('recordStartHotkey', value)"
        >
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="录制停止快捷键">
        <a-select
          v-model:value="form.recordStopHotkey"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('recordStopHotkey', value)"
        >
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="启动快捷键">
        <a-select
          v-model:value="form.startHotkey"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('startHotkey', value)"
        >
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="停止快捷键">
        <a-select
          v-model:value="form.stopHotkey"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('stopHotkey', value)"
        >
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="取点取色截屏快捷键">
        <a-select
          v-model:value="form.pickerToggleHotkey"
          :disabled="disabled || hotkeySaving"
          @change="(value) => onHotkeyChange('pickerToggleHotkey', value)"
        >
          <a-select-option v-for="key in options" :key="key" :value="key">{{ key }}</a-select-option>
        </a-select>
        <div class="setting-hint">修改任一快捷键后立即保存并生效。仅在「取点取色」窗口打开时生效：按一下截屏一次、覆盖上一张，可用方向键、方向按钮或点击整体视图移动准星。窗口关闭后该键不生效。</div>
      </a-form-item>

      <a-form-item label="运行时隐藏窗口">
        <a-switch
          v-model:checked="form.hideWindowOnRun"
          :disabled="disabled || behaviorSaving"
          @change="onHideWindowChange"
        />
        <div class="setting-hint">默认为“否”。开启后启动脚本会隐藏窗口；弹窗命令和结束提示会临时恢复窗口。切换后立即保存。</div>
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

      <a-form-item label="日志端口">
        <a-input-number
          v-model:value="form.logPort"
          :min="1024"
          :max="65535"
          :step="1"
          :precision="0"
          style="width: 180px"
          :disabled="disabled || logPortSaving"
          @change="onLogPortChange"
        />
        <div class="setting-hint narrow-hint">
          默认 4466。EasyKM 启动时探测该端口，若被占用则依次加 1 直到找到可用端口；
          修改后立即重新探测并保存，被占用时顺延到最近可用端口并提示。
          网页实时显示 easymkm-native.exe 的输出，仅在内存中保留、不写入文件。
        </div>
        <div v-if="settingsInfo.logUrls.length" class="log-url-list">
          <div class="log-url-label">当前访问地址：</div>
          <div v-for="url in settingsInfo.logUrls" :key="url" class="log-url">{{ url }}</div>
          <div class="setting-hint narrow-hint">局域网内其它设备也可通过上方对应地址访问；若系统防火墙弹窗请允许访问。</div>
        </div>
      </a-form-item>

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

      <a-form-item v-if="hasHardware" label="运行后端">
        <a-select v-model:value="form.backend" :disabled="disabled" @change="changeBackend">
          <a-select-option value="gbil">专用硬件</a-select-option>
          <a-select-option value="win32">Win32 模拟</a-select-option>
        </a-select>
      </a-form-item>
    </a-form>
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
</style>
