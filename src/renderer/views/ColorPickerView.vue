<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from '../components/AppIcon.vue'
import HotkeyHint from '../components/HotkeyHint.vue'
import { hotkeys } from '../store'

// 实时态：100ms 轮询光标坐标与该点颜色。
// 截屏态：点按钮或按截屏快捷键（默认 Ctrl+Alt+F9）抓一次全屏位图到内存（每次覆盖上一次），虚拟准星可用
// 方向键 / 方向按钮 / 整体视图点击移动；取色与放大镜都读快照，鼠标 hover 只
// 影响真实屏幕、改不到位图，因此能取到截屏瞬间的原始颜色。
// 方向键由本窗口 keydown 处理：窗口失焦后不再生效，也不会抢走其它程序的方向键。
const sample = ref(null)
const captured = ref(false)
const error = ref('')
const captureError = ref('')
const region = ref(null)
// 取图模式：「point」取点取色（默认），「region」取区域取图片（起点/终点框选一块区域）。
const mode = ref('point')
const startPoint = ref(null)
const endPoint = ref(null)
const savedImageName = ref('')
const savingImage = ref(false)
let captureIdSeen = -1
// 整体视图是定格位图的原分辨率 PNG（data URL），窗口最大化时依然清晰。
const overview = shallowRef(null)
let overviewVersionSeen = -1
const zoomCanvasRef = ref(null)
// 目标窗口：不选时默认截全屏；选中后截屏只截该窗口，并展示窗口基点坐标对象与窗口内坐标对象。
const windows = ref([])
const windowsLoading = ref(false)
const selectedHwnd = ref(null)
const liveWindow = ref(null)
const windowError = ref('')
const capturedWindow = ref(null)
let timer = null
let unsubState = null
let tickBusy = false

const toggleKey = computed(() => hotkeys.pickerToggle || 'Ctrl+Alt+F9')

// 取色窗口需要让内容宽度跟随窗口（最大化时整体视图一起变宽），而 index.html
// 为其它固定尺寸窗口设置了 fit-content，这里仅在取色窗口根节点打开全宽布局。
document.documentElement.classList.add('picker-window')
document.body.classList.add('picker-window')

// 未截屏时整体视图的占位框按虚拟桌面比例撑开；先用当前屏尺寸同步占位，
// 挂载后再取多屏并集尺寸修正，避免首帧比例闪烁。
const screenSize = ref(
  window.screen && window.screen.width && window.screen.height
    ? { width: window.screen.width, height: window.screen.height }
    : null
)

// 截屏后使用定格位图的真实像素比例；实时态用屏幕尺寸保持同样的占位高度。
const overviewAspect = computed(() => {
  const ov = overview.value
  if (captured.value && ov && ov.fullWidth > 0 && ov.fullHeight > 0) {
    return `${ov.fullWidth} / ${ov.fullHeight}`
  }
  if (screenSize.value && screenSize.value.width > 0 && screenSize.value.height > 0) {
    return `${screenSize.value.width} / ${screenSize.value.height}`
  }
  return '16 / 9'
})

const hex = computed(() => {
  const c = sample.value?.color
  if (!c) return '——————'
  const h = (n) => Number(n).toString(16).padStart(2, '0').toUpperCase()
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`
})

const coordJson = computed(() => {
  if (!sample.value) return ''
  return JSON.stringify({ x: sample.value.x, y: sample.value.y })
})

const colorJson = computed(() => {
  const c = sample.value?.color
  if (!c) return ''
  return JSON.stringify({ r: c.r, g: c.g, b: c.b, a: c.a })
})

function windowLabel(item) {
  const title = item.title || '(无标题)'
  const proc = item.processName || '未知进程'
  return `${title} — ${proc}${item.minimized ? '（已最小化）' : ''}`
}

const windowOptions = computed(() =>
  windows.value.map((item) => ({ value: item.hwnd, label: windowLabel(item) }))
)

const targetMinimized = computed(() => !captured.value && !!liveWindow.value?.minimized)

const liveBase = computed(() => {
  const rect = liveWindow.value?.rect
  if (!selectedHwnd.value || !rect) return null
  return { x: Number(rect.x) || 0, y: Number(rect.y) || 0 }
})

// 截屏态基点锁定在截屏瞬间；实时态跟随目标窗口当前位置。
const activeBase = computed(() => {
  if (captured.value) return capturedWindow.value?.base || null
  return liveBase.value
})

const windowBaseJson = computed(() => {
  const base = activeBase.value
  if (!base) return ''
  return JSON.stringify({ x: base.x, y: base.y })
})

const relativeCoordJson = computed(() => {
  const base = activeBase.value
  const s = sample.value
  if (!base || !s) return ''
  return JSON.stringify({ x: s.x - base.x, y: s.y - base.y })
})

// 起点与终点都设置后得到屏幕区域对象（整数物理像素、含两端点，规范化 x1≤x2、y1≤y2）。
const selectedRegion = computed(() => {
  const a = startPoint.value
  const b = endPoint.value
  if (!a || !b) return null
  return {
    x1: Math.min(a.x, b.x),
    y1: Math.min(a.y, b.y),
    x2: Math.max(a.x, b.x),
    y2: Math.max(a.y, b.y),
  }
})

const regionJson = computed(() => (selectedRegion.value ? JSON.stringify(selectedRegion.value) : ''))

// 窗口内区域对象：屏幕区域坐标减去窗口基点坐标（基点取截屏瞬间锁定的值）。
const relativeRegionJson = computed(() => {
  const base = activeBase.value
  const r = selectedRegion.value
  if (!base || !r) return ''
  return JSON.stringify({ x1: r.x1 - base.x, y1: r.y1 - base.y, x2: r.x2 - base.x, y2: r.y2 - base.y })
})

// 整体视图上的准星标记：百分比定位，窗口缩放后依然对齐。
const markerStyle = computed(() => {
  const ov = overview.value
  const s = sample.value
  if (!ov || !s) return {}
  const px = Math.min(100, Math.max(0, ((s.x - ov.originX + 0.5) / ov.fullWidth) * 100))
  const py = Math.min(100, Math.max(0, ((s.y - ov.originY + 0.5) / ov.fullHeight) * 100))
  return { left: `${px}%`, top: `${py}%` }
})

function overviewPointStyle(ov, pt) {
  if (!ov || !pt) return null
  const px = Math.min(100, Math.max(0, ((pt.x - ov.originX + 0.5) / ov.fullWidth) * 100))
  const py = Math.min(100, Math.max(0, ((pt.y - ov.originY + 0.5) / ov.fullHeight) * 100))
  return { left: `${px}%`, top: `${py}%` }
}

const startMarkerStyle = computed(() => overviewPointStyle(overview.value, startPoint.value))
const endMarkerStyle = computed(() => overviewPointStyle(overview.value, endPoint.value))

// 整体视图上的选区矩形：按包含两端点的像素范围换算成百分比（宽 = x2-x1+1）。
const regionRectStyle = computed(() => {
  const ov = overview.value
  const r = selectedRegion.value
  if (!ov || !r) return null
  const left = ((r.x1 - ov.originX) / ov.fullWidth) * 100
  const top = ((r.y1 - ov.originY) / ov.fullHeight) * 100
  const width = ((r.x2 - r.x1 + 1) / ov.fullWidth) * 100
  const height = ((r.y2 - r.y1 + 1) / ov.fullHeight) * 100
  const clampedLeft = Math.min(100, Math.max(0, left))
  const clampedTop = Math.min(100, Math.max(0, top))
  return {
    left: `${clampedLeft}%`,
    top: `${clampedTop}%`,
    width: `${Math.max(0, Math.min(100 - clampedLeft, width + Math.min(0, left)))}%`,
    height: `${Math.max(0, Math.min(100 - clampedTop, height + Math.min(0, top)))}%`,
  }
})

const imageObjectJson = computed(() => (savedImageName.value ? JSON.stringify({ imgName: savedImageName.value }) : ''))

// 重新截屏、切回实时态或选区变化后，已生成的临时图片对象不再对应当前选区。
// 同一选区多次点击「复制」复用同一张临时图片，不重复生成文件。
let savedImageKey = ''
let savedImagePromise = null
let savedImageRequestSeq = 0
function currentRegionKey() {
  const r = selectedRegion.value
  return r ? `${captureIdSeen}:${r.x1},${r.y1},${r.x2},${r.y2}` : ''
}
function clearSavedSelection() {
  savedImageName.value = ''
  savedImageKey = ''
  savedImagePromise = null
  savedImageRequestSeq++
  savingImage.value = false
}
watch([startPoint, endPoint], clearSavedSelection)

function resetSelection() {
  startPoint.value = null
  endPoint.value = null
  clearSavedSelection()
}

function setStart() {
  if (!captured.value || !sample.value) return
  startPoint.value = { x: sample.value.x, y: sample.value.y }
}

function setEnd() {
  if (!captured.value || !sample.value) return
  endPoint.value = { x: sample.value.x, y: sample.value.y }
}

function clearSelection() {
  resetSelection()
}

// 确保当前选区已生成对应的临时图片对象（同一选区只保存一次）。
async function ensureRegionImage() {
  const r = selectedRegion.value
  if (!r) return ''
  if (!captured.value) {
    message.warning('请先截屏后再取区域图片')
    return ''
  }
  const key = currentRegionKey()
  if (savedImageName.value && savedImageKey === key) return savedImageName.value
  if (savedImagePromise && savedImageKey === key) return savedImagePromise
  const seq = ++savedImageRequestSeq
  savedImageKey = key
  savingImage.value = true
  const request = (async () => {
    try {
      const ret = await window.easykm.savePickerRegionImage(r)
      if (!ret || !ret.ok) {
        if (seq === savedImageRequestSeq) message.error(ret?.error || '保存图片对象失败')
        return ''
      }
      if (seq !== savedImageRequestSeq || savedImageKey !== key) return ''
      savedImageName.value = ret.name
      return ret.name
    } catch (err) {
      if (seq === savedImageRequestSeq) message.error(err?.message || String(err))
      return ''
    } finally {
      if (seq === savedImageRequestSeq) {
        savingImage.value = false
        savedImagePromise = null
      }
    }
  })()
  savedImagePromise = request
  return request
}

// 复制图片对象：尚未生成临时图片时自动先保存为临时图片，再复制图片对象 JSON。
async function copyImageObject() {
  const name = await ensureRegionImage()
  if (!name) return
  await copy(JSON.stringify({ imgName: name }), '图片对象')
}

async function tick() {
  if (captured.value || tickBusy) return
  tickBusy = true
  try {
    const r = await window.easykm.sampleColor()
    // 采样期间可能已进入截屏态：丢弃在途的实时采样结果，避免覆盖冻结快照的点位。
    if (captured.value) return
    if (selectedHwnd.value) {
      if (r && r.window) {
        liveWindow.value = r.window
        windowError.value = ''
      } else if (r && r.windowError) {
        liveWindow.value = null
        windowError.value = r.windowError
      }
    } else {
      liveWindow.value = null
      windowError.value = ''
    }
    if (!r || !r.ok) {
      error.value = r?.error || '取色失败'
      return
    }
    sample.value = r
    error.value = ''
  } catch (err) {
    if (!captured.value) error.value = err?.message || String(err)
  } finally {
    tickBusy = false
  }
}

function normalizeWindowList(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => ({ ...item, hwnd: Number(item.hwnd) || 0 }))
    .filter((item) => item.hwnd)
    .sort((a, b) => {
      const proc = String(a.processName || '').localeCompare(String(b.processName || ''), 'zh-CN')
      if (proc !== 0) return proc
      return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    })
}

async function refreshWindows() {
  if (windowsLoading.value) return
  windowsLoading.value = true
  try {
    const r = await window.easykm.listPickerWindows()
    if (!r || !r.ok) {
      windowError.value = r?.error || '获取窗口列表失败'
      return
    }
    const list = normalizeWindowList(r.windows)
    windows.value = list
    if (selectedHwnd.value && !list.some((item) => item.hwnd === selectedHwnd.value)) {
      // 选中的窗口已不在列表中：清空选择回到全屏模式。
      selectedHwnd.value = null
      liveWindow.value = null
      capturedWindow.value = null
      await window.easykm.setPickerTarget(null)
    }
  } catch (err) {
    windowError.value = err?.message || String(err)
  } finally {
    windowsLoading.value = false
  }
}

async function onWindowChange(value) {
  const hwnd = value ? Number(value) || null : null
  if (hwnd === selectedHwnd.value) return
  selectedHwnd.value = hwnd
  windowError.value = ''
  captureError.value = ''
  liveWindow.value = null
  try {
    if (!hwnd) {
      await window.easykm.setPickerTarget(null)
      return
    }
    const r = await window.easykm.setPickerTarget(hwnd)
    if (r && r.ok && r.window) {
      liveWindow.value = r.window
    } else {
      windowError.value = r?.error || '无法选择该窗口'
      selectedHwnd.value = null
      await window.easykm.setPickerTarget(null)
    }
  } catch (err) {
    windowError.value = err?.message || String(err)
    selectedHwnd.value = null
  }
}

async function refreshTargetInfo() {
  if (!selectedHwnd.value) {
    liveWindow.value = null
    return
  }
  try {
    const r = await window.easykm.getPickerWindowInfo()
    if (r && r.ok && r.window) {
      liveWindow.value = r.window
      windowError.value = ''
    } else if (r && !r.ok) {
      liveWindow.value = null
      windowError.value = r.error || '目标窗口不存在或已关闭'
    }
  } catch (err) {
    windowError.value = err?.message || String(err)
  }
}

async function windowAction(action) {
  if (!selectedHwnd.value) return
  const payload = action === 'move' ? { x: 0, y: 0 } : {}
  try {
    const r = await window.easykm.pickerWindowAction(action, payload)
    if (!r || !r.ok) {
      const text = r?.error || '窗口操作失败'
      windowError.value = text
      message.error(text)
      return
    }
    if (action === 'activate') {
      message.success(r.active === false ? '已尝试激活（系统可能限制前台切换）' : '已激活目标窗口')
    } else if (action === 'move') {
      message.success('已移动到 (0, 0)')
    } else if (action === 'minimize') {
      message.success('已最小化目标窗口')
    } else if (action === 'maximize') {
      message.success('已最大化目标窗口')
    } else if (action === 'restore') {
      message.success('已还原目标窗口')
    } else if (action === 'close') {
      message.success('已发送关闭请求')
    }
    await refreshTargetInfo()
    refreshWindows()
  } catch (err) {
    const text = err?.message || String(err)
    windowError.value = text
    message.error(text)
  }
}

async function capture() {
  captureError.value = ''
  try {
    await window.easykm.capturePickerScreen()
  } catch (err) {
    captureError.value = err?.message || String(err)
  }
}

async function nudge(dx, dy) {
  if (!captured.value) return
  try {
    await window.easykm.nudgePicker(dx, dy)
  } catch (err) {
    error.value = err?.message || String(err)
  }
}

// 点击整体视图：按显示比例换算回虚拟屏幕坐标（支持副屏负坐标）。
async function onOverviewClick(e) {
  const ov = overview.value
  if (!ov) return
  const rect = e.currentTarget.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const fx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
  const fy = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
  const x = Math.round(ov.originX + fx * (ov.fullWidth - 1))
  const y = Math.round(ov.originY + fy * (ov.fullHeight - 1))
  try {
    await window.easykm.movePickerTo(x, y)
  } catch (err) {
    error.value = err?.message || String(err)
  }
}

function onKeydown(e) {
  if (!captured.value) return
  const dirs = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  }
  const d = dirs[e.key]
  if (!d) return
  e.preventDefault()
  nudge(d[0], d[1])
}

// 把 native 返回的扁平 RGBA 数组画到放大镜 canvas，中心十字标记准星；
// 取区域模式下同时把起点、终点与选区矩形（高亮覆盖选中的像素格）画在同一张画布上。
function drawZoom() {
  const canvas = zoomCanvasRef.value
  const r = region.value
  if (!canvas || !r) return
  const side = Number(r.width) || 0
  if (!side || !Array.isArray(r.data) || r.data.length < side * side * 4) return
  const ctx = canvas.getContext('2d')
  // canvas 真实尺寸 = 像素矩阵尺寸，靠 CSS image-rendering:pixelated 放大，像素不糊。
  canvas.width = side
  canvas.height = side
  const image = ctx.createImageData(side, side)
  for (let i = 0; i < side * side; ++i) {
    const src = i * 4
    image.data[src] = r.data[src]
    image.data[src + 1] = r.data[src + 1]
    image.data[src + 2] = r.data[src + 2]
    image.data[src + 3] = 255
  }
  ctx.putImageData(image, 0, 0)

  // 放大镜以当前准星为左上角偏移后的方阵：像素 (col,row) 对应屏幕坐标
  // (cursor.x - radius + col, cursor.y - radius + row)。
  const radius = (side - 1) / 2
  const ox = (sample.value?.x ?? 0) - radius
  const oy = (sample.value?.y ?? 0) - radius

  if (mode.value === 'region') {
    const sel = selectedRegion.value
    if (sel) {
      const ix1 = Math.max(0, sel.x1 - ox)
      const iy1 = Math.max(0, sel.y1 - oy)
      const ix2 = Math.min(side, sel.x2 - ox + 1)
      const iy2 = Math.min(side, sel.y2 - oy + 1)
      if (ix2 > ix1 && iy2 > iy1) {
        ctx.fillStyle = 'rgba(24, 144, 255, 0.32)'
        ctx.fillRect(ix1, iy1, ix2 - ix1, iy2 - iy1)
        ctx.strokeStyle = '#1890ff'
        ctx.lineWidth = 1
        ctx.strokeRect(ix1 + 0.5, iy1 + 0.5, Math.max(0.5, ix2 - ix1 - 1), Math.max(0.5, iy2 - iy1 - 1))
      }
    }
    // 起点（绿）与终点（蓝）：落在放大镜视野内的像素格整格填色，再描一圈白边。
    drawZoomPoint(ctx, side, ox, oy, startPoint.value, '#52c41a')
    drawZoomPoint(ctx, side, ox, oy, endPoint.value, '#1890ff')
  }

  // 中心准星：画在原始像素坐标上，随 CSS 一起放大。
  const cx = side / 2
  ctx.strokeStyle = '#ff4d4f'
  ctx.lineWidth = 0.5
  ctx.beginPath()
  ctx.moveTo(cx, 0.5)
  ctx.lineTo(cx, side - 0.5)
  ctx.moveTo(0.5, cx)
  ctx.lineTo(side - 0.5, cx)
  ctx.stroke()
}

function drawZoomPoint(ctx, side, ox, oy, pt, color) {
  if (!pt) return
  const col = pt.x - ox
  const row = pt.y - oy
  if (col < 0 || row < 0 || col >= side || row >= side) return
  // 放大镜每格只有 1 像素，先铺 3×3 白色外圈再填中心分类色（绿=起点、蓝=终点），
  // 否则 1 像素格描白边会把整格盖成白色，缩放后看不出起点与终点。
  ctx.fillStyle = '#ffffff'
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const c = col + dx
      const r = row + dy
      if (c < 0 || r < 0 || c >= side || r >= side) continue
      ctx.fillRect(c, r, 1, 1)
    }
  }
  ctx.fillStyle = color
  ctx.fillRect(col, row, 1, 1)
}

function onPickerState(state) {
  if (!state) return
  const wasCaptured = captured.value
  captured.value = !!state.captured
  if (!captured.value) {
    capturedWindow.value = null
    if (wasCaptured || startPoint.value || endPoint.value) resetSelection()
  }
  if (!state.ok) {
    captureError.value = state.error || '截屏取色失败'
    if (!state.captured) tick()
    return
  }
  captureError.value = ''
  error.value = ''
  if (state.captured) {
    // 每次重新截屏都会递增 captureId：选区属于上一张定格画面，清空起点/终点。
    if (state.captureId !== undefined && state.captureId !== captureIdSeen) {
      captureIdSeen = state.captureId
      resetSelection()
    }
    // 整体视图只在重新截屏（版本号变化）时替换：截屏时随状态带整张原图 PNG，
    // 后续 nudge/定位只带同一个版本号，不再重复传输图片。
    if (state.overviewVersion !== undefined && state.overviewVersion !== overviewVersionSeen) {
      overviewVersionSeen = state.overviewVersion
      overview.value = state.overview || null
    }
    capturedWindow.value = state.window || null
    region.value = state.region || null
    sample.value = { x: state.x, y: state.y, color: state.color }
    nextTick(drawZoom)
  } else {
    overview.value = null
    overviewVersionSeen = -1
    region.value = null
    capturedWindow.value = null
    tick()
  }
}

async function copy(text, label) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    message.success(`已复制${label}`)
  } catch (err) {
    message.error(`复制失败：${err?.message || err}`)
  }
}

watch(region, () => nextTick(drawZoom))
watch([startPoint, endPoint, mode], () => nextTick(drawZoom))

onMounted(() => {
  tick()
  refreshWindows()
  timer = setInterval(tick, 100)
  window.addEventListener('keydown', onKeydown)
  unsubState = window.easykm.onPickerState(onPickerState)
  // 多屏时虚拟桌面可能是多显示器并集，异步取准确尺寸修正占位比例。
  window.easykm.getPickerScreenInfo().then((info) => {
    if (info && info.ok && info.width > 0 && info.height > 0) {
      screenSize.value = { width: info.width, height: info.height }
    }
  }).catch(() => {})
})
onUnmounted(() => {
  if (timer) clearInterval(timer)
  if (unsubState) unsubState()
  window.removeEventListener('keydown', onKeydown)
  document.documentElement.classList.remove('picker-window')
  document.body.classList.remove('picker-window')
})
</script>

<template>
  <div class="picker">
    <div class="title-row">
      <span class="title">{{ mode === 'region' ? '取区域取图片' : '取点取色' }}</span>
      <a-popover trigger="click" placement="bottomRight" :overlay-style="{ width: '330px' }">
        <template #content>
          <div class="help-content">
            <ol>
              <li>点「截屏」或按 <b>{{ toggleKey }}</b>，把当前屏幕抓到内存；每次都会重新截屏、覆盖上一张。</li>
              <li><b>取点取色</b>：用整体视图 / 方向键 / 方向按钮把十字准星移到目标像素，读取该点颜色与坐标。</li>
              <li><b>取区域取图片</b>：把准星移到区域一角点「设为起点」，再移到对角点「设为终点」；起点、终点与矩形框会同时显示在整体视图和放大镜里，可随时重选或清除。</li>
              <li>点「复制」把定格画面中该区域裁成临时 PNG，并自动复制图片对象 <code v-pre>{"imgName": "img_xxx.png"}</code>（同一选区多次点击只保存一次临时图片）；脚本保存时被引用的临时图片会自动移入「脚本目录/脚本ID/」，未被引用的旧图片会被清理。图片对象可用于「搜索图片位置」、图片相等 / 相似条件或设置变量固定值。</li>
              <li>「目标窗口」默认为空（截全屏）；选择其它应用窗口后，截屏只截该窗口的画面。截屏前请先恢复最小化的目标窗口并确保它没有被遮挡（取色窗口会在截屏瞬间自动隐藏）。</li>
              <li>截屏后可在下方整体视图里点击目标区域，或用方向键 / 方向按钮把十字准星移到目标像素；方向键只在取色窗口聚焦时生效，失焦后请用方向按钮或整体视图点击。</li>
              <li>选中目标窗口后，底部会显示「窗口基点坐标对象」和「窗口内坐标对象」/「窗口内区域对象」（当前点位或区域在目标窗口内的坐标，即减去窗口基点）；截屏态基点锁定在截屏瞬间。</li>
              <li>预期点位：<code v-pre>{"x":…,"y":…}</code>；预期颜色：<code v-pre>{"r":…,"g":…,"b":…,"a":255}</code>；区域对象：<code v-pre>{"x1":…,"y1":…,"x2":…,"y2":…}</code>（整数物理像素、含两端点）。</li>
              <li>独占全屏 / DirectX / DRM 画面可能取不到真实像素。</li>
            </ol>
          </div>
        </template>
        <a-button type="text" size="small" class="help-btn" title="使用方法">
          <AppIcon name="help" :size="16" />
        </a-button>
      </a-popover>
    </div>

    <div class="mode-row">
      <span class="window-label">取图模式</span>
      <a-radio-group v-model:value="mode" size="small" button-style="solid">
        <a-radio-button value="point">取点取色</a-radio-button>
        <a-radio-button value="region">取区域取图片</a-radio-button>
      </a-radio-group>
    </div>

    <div class="window-section">
      <div class="window-row">
        <span class="window-label">目标窗口</span>
        <a-select
          class="window-select"
          :value="selectedHwnd || undefined"
          :options="windowOptions"
          show-search
          allow-clear
          option-filter-prop="label"
          :dropdown-match-select-width="false"
          placeholder="全屏（默认）"
          :loading="windowsLoading"
          @change="onWindowChange"
        />
        <a-button size="small" class="refresh-btn" :loading="windowsLoading" title="刷新窗口列表" @click="refreshWindows">刷新</a-button>
      </div>
      <div v-if="selectedHwnd" class="window-actions">
        <a-button size="small" @click="windowAction('activate')">激活</a-button>
        <a-button size="small" @click="windowAction('move')">移到 0,0</a-button>
        <a-button size="small" @click="windowAction('restore')">还原</a-button>
        <a-button size="small" @click="windowAction('minimize')">最小化</a-button>
        <a-button size="small" @click="windowAction('maximize')">最大化</a-button>
        <a-button size="small" danger @click="windowAction('close')">关闭</a-button>
      </div>
      <div v-if="windowError" class="window-hint hint-error">{{ windowError }}</div>
      <div v-else-if="targetMinimized" class="window-hint">目标窗口已最小化，请先恢复后再截屏</div>
      <div v-else-if="selectedHwnd && !captured" class="window-hint">截屏为屏幕裁剪：请确保目标窗口未被遮挡（取色窗口会在截屏瞬间自动隐藏）</div>
    </div>

    <a-button block type="primary" class="capture-btn" @click="capture">
      <AppIcon name="capture" />截屏（<HotkeyHint :hotkey="toggleKey" :fit-chars="12" />）
    </a-button>
    <div class="state" :class="{ locked: captured }">
      {{ captured ? `● 截屏取色中（按 ${toggleKey} 重新截屏）` : `● 实时取色中（按 ${toggleKey} 截屏）` }}
    </div>
    <div v-if="captureError" class="error capture-error">{{ captureError }}</div>

    <div v-if="mode === 'region'" class="region-section">
      <div class="region-actions">
        <a-button size="small" type="primary" :disabled="!captured || !sample" @click="setStart">设为起点</a-button>
        <a-button size="small" type="primary" :disabled="!captured || !sample" @click="setEnd">设为终点</a-button>
        <a-button size="small" :disabled="!startPoint && !endPoint" @click="clearSelection">清除选区</a-button>
      </div>
      <div class="region-status">
        <span>起点：{{ startPoint ? `(${startPoint.x}, ${startPoint.y})` : '未设置' }}</span>
        <span>终点：{{ endPoint ? `(${endPoint.x}, ${endPoint.y})` : '未设置' }}</span>
        <span v-if="selectedRegion">大小：{{ selectedRegion.x2 - selectedRegion.x1 + 1 }} × {{ selectedRegion.y2 - selectedRegion.y1 + 1 }}</span>
      </div>
      <div v-if="!captured" class="window-hint">请先截屏，再在定格画面上用准星设置起点和终点；每次重新截屏会清空选区</div>
    </div>

    <div v-if="mode === 'point'" class="swatch" :style="{ background: sample?.color ? hex : '#e5e5e5' }">
      <span class="swatch-hex">{{ hex }}</span>
    </div>

    <div class="section">
      <div class="label">整体视图（原图，点击可移动准星）</div>
      <div class="overview-wrap" :style="{ aspectRatio: overviewAspect }">
        <template v-if="captured && overview">
          <img
            class="overview-canvas"
            :src="overview.dataUrl"
            alt=""
            draggable="false"
            @click="onOverviewClick"
          />
          <div v-if="mode === 'region' && regionRectStyle" class="overview-region" :style="regionRectStyle"></div>
          <div v-if="mode === 'region' && startMarkerStyle" class="overview-point start" :style="startMarkerStyle"></div>
          <div v-if="mode === 'region' && endMarkerStyle" class="overview-point end" :style="endMarkerStyle"></div>
          <div class="overview-marker" :style="markerStyle"></div>
        </template>
        <div v-else class="overview-placeholder">
          <div class="placeholder-title">{{ captured ? '整体视图不可用' : '未截图' }}</div>
          <div class="placeholder-hint">
            {{ captured ? '仍可使用下方放大镜和方向按钮取色' : `点击上方「截屏」或按 ${toggleKey} 后显示全屏截图` }}
          </div>
        </div>
      </div>
    </div>

    <div class="zoom-row">
      <div class="zoom-left">
        <div class="label">放大镜（十字为当前点位，每格 1 像素）</div>
        <div class="zoom-box">
          <canvas v-if="captured && region" ref="zoomCanvasRef" class="zoom-canvas"></canvas>
          <div v-else class="zoom-placeholder">未截图</div>
        </div>
      </div>
      <div class="dpad">
        <a-button class="up" size="small" title="上移 1 像素" :disabled="!captured" @click="nudge(0, -1)">↑</a-button>
        <a-button class="left" size="small" title="左移 1 像素" :disabled="!captured" @click="nudge(-1, 0)">←</a-button>
        <a-button class="down" size="small" title="下移 1 像素" :disabled="!captured" @click="nudge(0, 1)">↓</a-button>
        <a-button class="right" size="small" title="右移 1 像素" :disabled="!captured" @click="nudge(1, 0)">→</a-button>
      </div>
    </div>

    <div v-if="error" class="error">取色失败：{{ error }}</div>

    <a-divider style="margin: 12px 0" />
    <template v-if="mode === 'point'">
      <div class="copy-row">
        <div class="copy-info">
          <div class="label">屏幕坐标对象</div>
          <div class="value">{{ coordJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" @click="copy(coordJson, '屏幕坐标对象')">复制</a-button>
      </div>
      <div class="copy-row">
        <div class="copy-info">
          <div class="label">颜色对象</div>
          <div class="value small">{{ colorJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" @click="copy(colorJson, '颜色对象')">复制</a-button>
      </div>
    </template>
    <template v-else>
      <div class="copy-row">
        <div class="copy-info">
          <div class="label">屏幕区域对象</div>
          <div class="value small">{{ regionJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" :disabled="!regionJson" @click="copy(regionJson, '屏幕区域对象')">复制</a-button>
      </div>
      <div class="copy-row">
        <div class="copy-info">
          <div class="label">图片对象</div>
          <div class="value small">{{ imageObjectJson || '—' }}</div>
        </div>
        <a-button
          type="primary"
          size="small"
          :loading="savingImage"
          :disabled="!selectedRegion || !captured"
          @click="copyImageObject"
        >复制</a-button>
      </div>
    </template>
    <template v-if="selectedHwnd || capturedWindow">
      <div class="copy-row">
        <div class="copy-info">
          <div class="label">窗口基点坐标对象</div>
          <div class="value small">{{ windowBaseJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" :disabled="!windowBaseJson" @click="copy(windowBaseJson, '窗口基点坐标对象')">复制</a-button>
      </div>
      <div v-if="mode === 'region'" class="copy-row">
        <div class="copy-info">
          <div class="label">窗口内区域对象</div>
          <div class="value small">{{ relativeRegionJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" :disabled="!relativeRegionJson" @click="copy(relativeRegionJson, '窗口内区域对象')">复制</a-button>
      </div>
      <div v-else class="copy-row">
        <div class="copy-info">
          <div class="label">窗口内坐标对象</div>
          <div class="value small">{{ relativeCoordJson || '—' }}</div>
        </div>
        <a-button type="primary" size="small" :disabled="!relativeCoordJson" @click="copy(relativeCoordJson, '窗口内坐标对象')">复制</a-button>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* 取色窗口根节点全宽：最大化时所有区块一起变宽，内容不足一屏时也填满背景。 */
:global(html.picker-window),
:global(body.picker-window) {
  width: 100%;
  height: auto;
}
:global(body.picker-window) {
  min-height: 100vh;
  overflow-x: hidden;
}
:global(body.picker-window #app) {
  display: block;
  width: 100%;
}
.picker {
  box-sizing: border-box;
  width: 100%;
  min-height: 100vh;
  padding: 12px 14px 16px;
  font-size: 13px;
}
.title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.title { font-size: 15px; font-weight: 600; }
.help-btn { padding: 0 6px; }
.mode-row { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.region-section { margin: -2px 0 10px; padding: 8px 10px; border-radius: 6px; background: var(--ant-color-fill-quaternary); }
.region-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.region-status { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; color: var(--ant-color-text-secondary); font-size: 12px; line-height: 1.4; }
.window-section { margin-bottom: 10px; }
.window-row { display: flex; align-items: center; gap: 6px; }
.window-label { flex: none; color: var(--ant-color-text-secondary); font-size: 12px; }
.window-select { flex: 1; min-width: 0; }
.refresh-btn { flex: none; }
.window-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.window-actions :deep(.ant-btn) { padding: 0 7px; font-size: 12px; }
.window-hint { margin-top: 5px; color: var(--ant-color-text-secondary); font-size: 12px; line-height: 1.4; }
.window-hint.hint-error { color: var(--ant-color-error); }
.capture-btn { margin-bottom: 8px; }
.state { color: var(--ant-color-text-secondary); margin-bottom: 6px; font-size: 12px; }
.state.locked { color: var(--ant-color-success); font-weight: 600; }
.swatch { box-sizing: border-box; height: 72px; border-radius: 8px; margin-bottom: 4px; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(127, 127, 127, 0.3); }
.swatch-hex { font-size: 18px; font-weight: 500; padding: 4px 10px; border-radius: 6px; background: rgba(255, 255, 255, 0.75); color: #333; }
.section { margin-top: 12px; }
.label { color: var(--ant-color-text-secondary); margin-bottom: 2px; }
/* 宽高比由 aspect-ratio 控制，内部画布/占位绝对定位铺满，边框用内阴影避免
   影响尺寸：窗口拉宽时高度严格按屏幕比例同步放大。 */
.overview-wrap {
  position: relative;
  width: 100%;
  margin-top: 6px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--ant-color-fill-quaternary);
  box-shadow: inset 0 0 0 1px var(--ant-color-border);
}
.overview-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: crosshair; object-fit: contain; user-select: none; -webkit-user-drag: none; }
.overview-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 12px;
  box-sizing: border-box;
  text-align: center;
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  line-height: 1.45;
}
.placeholder-title { font-size: 14px; font-weight: 500; color: var(--ant-color-text-secondary); }
.overview-marker { position: absolute; width: 12px; height: 12px; border: 2px solid #ff4d4f; border-radius: 50%; transform: translate(-50%, -50%); box-shadow: 0 0 0 1px #fff; pointer-events: none; }
.overview-region { position: absolute; box-sizing: border-box; border: 1px solid #1890ff; background: rgba(24, 144, 255, 0.22); pointer-events: none; }
.overview-point { position: absolute; width: 10px; height: 10px; box-sizing: border-box; border-radius: 50%; border: 2px solid #fff; transform: translate(-50%, -50%); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45); pointer-events: none; }
.overview-point.start { background: #52c41a; }
.overview-point.end { background: #1890ff; }
.zoom-row { display: flex; align-items: flex-end; gap: 12px; margin-top: 12px; }
.zoom-left { flex: 1; min-width: 0; }
/* 默认保持 200px；窗口拉宽时随左栏放大到 320px，始终是正方形。 */
.zoom-box {
  position: relative;
  width: clamp(200px, 45%, 320px);
  aspect-ratio: 1;
  margin-top: 6px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--ant-color-fill-quaternary);
  box-shadow: inset 0 0 0 1px var(--ant-color-border);
}
.zoom-canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; }
.zoom-placeholder { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--ant-color-text-tertiary); font-size: 12px; }
.dpad { display: grid; grid-template-columns: repeat(3, 30px); grid-template-rows: repeat(2, 30px); gap: 3px; flex: none; }
.dpad :deep(.ant-btn) { padding: 0; font-size: 14px; }
.dpad .up { grid-column: 2; grid-row: 1; }
.dpad .left { grid-column: 1; grid-row: 2; }
.dpad .down { grid-column: 2; grid-row: 2; }
.dpad .right { grid-column: 3; grid-row: 2; }
.copy-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.copy-info { flex: 1; min-width: 0; }
.copy-row .value { font-size: 13px; font-weight: 500; word-break: break-all; }
.copy-row .value.small { font-size: 12px; }
.image-actions { display: flex; gap: 6px; flex: none; }
.error { color: var(--ant-color-error); margin-top: 6px; }
.capture-error { margin: -2px 0 8px; font-size: 12px; }
.help-content ol { margin: 0; padding-left: 18px; }
.help-content li { margin-bottom: 6px; line-height: 1.6; }
.help-content code { padding: 1px 4px; border-radius: 3px; background: rgba(127, 127, 127, 0.15); font-size: 12px; }
</style>
