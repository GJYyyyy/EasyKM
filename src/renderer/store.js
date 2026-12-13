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

// Windows 虚拟键码（VK code）→ 显示名，用于按键捕获后的展示
// 捕获得到的 keyCode 就是 VK code，直接传给 pressandreleasekeybyvalue
export const VK_NAMES = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter',
    16: 'Shift', 17: 'Ctrl', 18: 'Alt',
    160: '左Shift', 161: '右Shift', 162: '左Ctrl', 163: '右Ctrl', 164: '左Alt', 165: '右Alt',
    19: 'Pause', 20: 'CapsLock', 27: 'Esc', 32: 'Space',
    33: 'PgUp', 34: 'PgDn', 35: 'End', 36: 'Home',
    37: '←', 38: '↑', 39: '→', 40: '↓',
    44: 'PrintScreen', 45: 'Insert', 46: 'Delete',
    91: 'Win', 92: 'Win', 93: 'Menu',
    144: 'NumLock', 145: 'ScrollLock',
    186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`',
    219: '[', 220: '\\', 221: ']', 222: "'",
}

for (let i = 48; i <= 57; i++) VK_NAMES[i] = String.fromCharCode(i)      // 0-9
for (let i = 65; i <= 90; i++) VK_NAMES[i] = String.fromCharCode(i)      // A-Z
for (let i = 96; i <= 105; i++) VK_NAMES[i] = `Num${i - 96}`             // 小键盘 0-9
for (let i = 112; i <= 123; i++) VK_NAMES[i] = `F${i - 111}`             // F1-F12

export function vkDisplayName(key) {
    if (typeof key === 'number') return VK_NAMES[key] || `VK ${key}`
    return key
}


// 全局错误提示
export const lastError = ref('')

// 运行时设置：快捷键、后端、脚本运行态。由主进程 settings:get 初始化，
// 并通过 script-running-changed 事件实时更新。
export const hotkeys = reactive({ recordStart: 'F5', recordStop: 'F6', start: 'F7', stop: 'F8' })
export const scriptRunning = ref(false)
export const settingsInfo = reactive({
  settings: {
    recordStartHotkey: 'F5',
    recordStopHotkey: 'F6',
    startHotkey: 'F7',
    stopHotkey: 'F8',
    backend: 'gbil',
    hideWindowOnRun: false,
  },
  backend: {
    backend: null,
    hardware: false,
    dllAvailable: false,
    available: [],
    preference: 'gbil',
    ready: false,
  },
  hotkeyOptions: [],
})

function applySettingsPayload(payload) {
  if (!payload) return
  settingsInfo.settings = payload.settings || settingsInfo.settings
  settingsInfo.hotkeyOptions = payload.hotkeyOptions || settingsInfo.hotkeyOptions
  settingsInfo.backend = payload.backend || settingsInfo.backend
  if (payload.hotkeys) {
    hotkeys.recordStart = payload.hotkeys.recordStart
    hotkeys.recordStop = payload.hotkeys.recordStop
    hotkeys.start = payload.hotkeys.start
    hotkeys.stop = payload.hotkeys.stop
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

// 页面渲染后测量内容尺寸，请求主进程把窗口调整到贴合内容
export async function fitWindowToContent() {
    await nextTick()
    // Ant Design Vue 的 CSS-in-JS 在首帧之后才注入样式，布局要两帧才稳定
    requestAnimationFrame(() => {
        requestAnimationFrame(async () => {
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
