import { reactive, ref, watch, nextTick } from 'vue'

// 鼠标连点页参数（与页面输入框双向绑定，跨路由保留）
export const mouseConfig = reactive({
    mouseButton: 1,
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 5000,
})

// 键盘连点页参数（与页面输入框双向绑定，跨路由保留）
// key 默认大写 'A'：与按键捕获录入的显示一致（捕获字母键显示为大写）
export const keyConfig = reactive({
    key: 'A',
    intervalMs: 500,
    delayMs: 3000,
    durationMs: 5000,
})

// 兼容旧引用；新代码请直接从 functions/keyboard 导入。
export { VK_NAMES, vkDisplayName } from './functions/keyboard'

// 全局错误提示
export const lastError = ref('')

// 运行时设置：快捷键、后端、脚本运行态。由主进程 settings:get 初始化，
// 并通过 script-running-changed 事件实时更新。
export const hotkeys = reactive({ recordStart: 'Ctrl+Alt+F5', recordStop: 'Ctrl+Alt+F6', start: 'Ctrl+Alt+F7', stop: 'Ctrl+Alt+F8', pickerToggle: 'Ctrl+Alt+F9' })
export const scriptRunning = ref(false)
export const scriptCountdown = ref(null)
export const settingsInfo = reactive({
  settings: {
    recordStartHotkey: 'Ctrl+Alt+F5',
    recordStopHotkey: 'Ctrl+Alt+F6',
    startHotkey: 'Ctrl+Alt+F7',
    stopHotkey: 'Ctrl+Alt+F8',
    pickerToggleHotkey: 'Ctrl+Alt+F9',
    backend: 'gbil',
    hideWindowOnRun: false,
    autoStart: false,
    scriptsDir: '',
    commandViewMode: 'normal',
    maxRuntimeHours: 24,
    logEnabled: false,
    logPort: 4466,
    ocrEngine: 'windows',
    imageMatchEngine: 'opencv',
  },
  backend: {
    backend: null,
    hardware: false,
    dllAvailable: false,
    available: [],
    preference: 'gbil',
    ready: false,
  },
  hotkeyOptions: { modifiers: ['Ctrl', 'Alt', 'Shift'], keys: [], help: '' },
  isAdmin: false,
  isPackaged: false,
  scriptsDir: {
    currentDir: '',
    defaultDir: '',
    isCustom: false,
  },
  installLocation: {
    currentDir: '',
    exeDir: '',
    versionDir: '',
    isPackaged: false,
    isSquirrel: false,
    canMigrate: false,
    reason: '',
  },
  logUrls: [],
})

function applySettingsPayload(payload) {
  if (!payload) return
  settingsInfo.settings = payload.settings || settingsInfo.settings
  settingsInfo.hotkeyOptions = payload.hotkeyOptions || settingsInfo.hotkeyOptions
  settingsInfo.backend = payload.backend || settingsInfo.backend
  settingsInfo.isAdmin = !!payload.isAdmin
  if (typeof payload.isPackaged === 'boolean') settingsInfo.isPackaged = payload.isPackaged
  if (payload.scriptsDir) settingsInfo.scriptsDir = payload.scriptsDir
  if (payload.installLocation) settingsInfo.installLocation = payload.installLocation
  if (Array.isArray(payload.logUrls)) settingsInfo.logUrls = payload.logUrls
  if (payload.hotkeys) {
    hotkeys.recordStart = payload.hotkeys.recordStart
    hotkeys.recordStop = payload.hotkeys.recordStop
    hotkeys.start = payload.hotkeys.start
    hotkeys.stop = payload.hotkeys.stop
    if (payload.hotkeys.pickerToggle) hotkeys.pickerToggle = payload.hotkeys.pickerToggle
  }
  scriptRunning.value = !!payload.scriptRunning
}

export function applySettingsChanged(payload) {
  applySettingsPayload(payload)
}

export async function loadSettingsInfo() {
  try {
    const r = await window.easykm.getSettings()
    if (!r || !r.ok) { showError(r); return r }
    applySettingsPayload(r)
    return r
  } catch (err) {
    showError(err)
    return null
  }
}

// 参数默认值（与主进程 baseScript.js 的 DEFAULT_*_CONFIG 保持一致）
export const MOUSE_DEFAULTS = { mouseButton: 1, intervalMs: 500, delayMs: 3000, durationMs: 5000 }
export const KEY_DEFAULTS = { key: 'A', intervalMs: 500, delayMs: 3000, durationMs: 5000 }

// 时间类字段校验：负数 / 空 / 非数字为非法，返回 null 由调用方恢复默认值
// 0 合法（间隔 0 表示连续点击；持续时间 0 表示不限制）
function normalizeMs(value, fallback) {
    if (value === null || value === undefined || value === '') return fallback
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) return fallback
    return n
}

function normalizeMouse(cfg) {
    let fixed = false
    for (const field of ['mouseButton', 'intervalMs', 'delayMs', 'durationMs']) {
        let v = cfg[field]
        if (field === 'mouseButton') {
            if (![1, 2, 3, 4, 5].includes(v)) { v = MOUSE_DEFAULTS.mouseButton }
        } else {
            v = normalizeMs(v, MOUSE_DEFAULTS[field])
        }
        if (v !== cfg[field]) { cfg[field] = v; fixed = true }
    }
    return fixed
}

function normalizeKey(cfg) {
    let fixed = false
    let k = cfg.key
    if (k === null || k === undefined || String(k).trim() === '') {
        k = KEY_DEFAULTS.key
    }
    if (k !== cfg.key) { cfg.key = k; fixed = true }
    for (const field of ['intervalMs', 'delayMs', 'durationMs']) {
        const v = normalizeMs(cfg[field], KEY_DEFAULTS[field])
        if (v !== cfg[field]) { cfg[field] = v; fixed = true }
    }
    return fixed
}

export function showError(err) {
    lastError.value = String((err && (err.error || err.message)) || err || '')
}

export function clearError() {
    lastError.value = ''
}

// 参数变化自动同步到主进程，使「点击启动」和「按启动快捷键」使用同一份配置。
// 在模块顶层 watch，不随页面组件销毁，跨路由持续生效。
// 非法值（负数/空/非数字）先自动恢复默认值再同步。
watch(mouseConfig, () => {
    if (normalizeMouse(mouseConfig)) return // 恢复默认值会再触发一次 watch，届时正常同步
    window.easykm.configureScript('spamMouseClick', { ...mouseConfig })
        .then((r) => { if (!r || !r.ok) showError(r) })
        .catch(showError)
}, { deep: true })

watch(keyConfig, () => {
    if (normalizeKey(keyConfig)) return
    window.easykm.configureScript('spamKeyPress', { ...keyConfig })
        .then((r) => { if (!r || !r.ok) showError(r) })
        .catch(showError)
}, { deep: true })

// 应用启动时把初始参数写入主进程
export function initConfigs() {
    clearError()
    return Promise.all([
        window.easykm.configureScript('spamMouseClick', { ...mouseConfig }),
        window.easykm.configureScript('spamKeyPress', { ...keyConfig }),
    ]).then((results) => {
        results.forEach((r) => { if (!r || !r.ok) showError(r) })
    }).catch(showError)
}

// 页面按钮与启动/停止快捷键走完全相同的后台逻辑
export async function startScript() {
    clearError()
    try {
        const r = await window.easykm.startSelected()
        if (!r || !r.ok) showError(r)
    } catch (err) {
        showError(err)
    }
}

export async function stopScript() {
    clearError()
    try {
        const r = await window.easykm.stopCurrent()
        if (!r || !r.ok) showError(r)
    } catch (err) {
        showError(err)
    }
}

// 只切换选中项（kind 为 null 时清空），不停止正在运行的脚本
export async function selectScript(kind) {
    try {
        const r = await window.easykm.setSelectedScript(kind)
        if (!r || !r.ok) showError(r)
        return r || { ok: false, error: '选择脚本失败' }
    } catch (err) {
        showError(err)
        return { ok: false, error: err.message || String(err) }
    }
}

// 启动提示弹窗显示期间暂停主窗口按内容自适应尺寸，避免首页内容较小把窗口缩到
// 放不下弹窗（弹窗是固定宽度，会被窗口裁切）。提示关闭后恢复并重新自适应一次。
let windowAutoFitSuspended = false

export function setWindowAutoFitSuspended(suspended) {
    windowAutoFitSuspended = !!suspended
}

// 页面渲染后测量内容尺寸，请求主进程把窗口调整到贴合内容
export async function fitWindowToContent() {
    if (windowAutoFitSuspended) return
    await nextTick()
    // Ant Design Vue 的 CSS-in-JS 在首帧之后才注入样式，布局要两帧才稳定
    requestAnimationFrame(() => {
        requestAnimationFrame(async () => {
            if (windowAutoFitSuspended) return
            try {
                const app = document.getElementById('app')
                if (!app) return
                const rect = app.getBoundingClientRect()
                await window.easykm.resizeWindow(rect.width, rect.height)
            } catch (err) {
                showError(err)
            }
        })
    })
}
