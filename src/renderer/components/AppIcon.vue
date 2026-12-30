<script setup>
import { computed } from 'vue'
import {
  AimOutlined,
  AppstoreOutlined,
  ArrowsAltOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  CodeOutlined,
  DeleteOutlined,
  EditOutlined,
  FieldStringOutlined,
  FieldTimeOutlined,
  FormOutlined,
  ForwardOutlined,
  HourglassOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  RedoOutlined,
  LockOutlined,
  UndoOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  SettingOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons-vue'

const props = defineProps({
  name: { type: String, default: '' },
  size: { type: [Number, String], default: 14 },
  // 鼠标图标高亮的按键：1 左键、2 右键、3 中键/滚轮
  button: { type: [Number, String], default: 1 },
  // 滚轮滚动方向：up / down
  direction: { type: String, default: 'up' },
})

const antIcons = {
  code: CodeOutlined,
  play: PlayCircleOutlined,
  stop: StopOutlined,
  plus: PlusOutlined,
  add: PlusOutlined,
  settings: SettingOutlined,
  other: AppstoreOutlined,
  edit: EditOutlined,
  delete: DeleteOutlined,
  cancel: CloseOutlined,
  confirm: CheckOutlined,
  info: InfoCircleOutlined,
  help: QuestionCircleOutlined,
  'dialog-confirm': CheckCircleOutlined,
  'dialog-input': FormOutlined,
  while: ReloadOutlined,
  break: StopOutlined,
  continue: ForwardOutlined,
  move: AimOutlined,
  'move-relative': ArrowsAltOutlined,
  string: FieldStringOutlined,
  clock: ClockCircleOutlined,
  search: SearchOutlined,
  undo: UndoOutlined,
  redo: RedoOutlined,
  lock: LockOutlined,
  speed: ThunderboltOutlined,
  'key-delay': FieldTimeOutlined,
  'string-delay': FieldStringOutlined,
  'mouse-delay': FieldTimeOutlined,
  'move-delay': HourglassOutlined,
}

const antComponent = computed(() => antIcons[props.name] || null)
const iconStyle = computed(() => ({ fontSize: `${props.size}px`, lineHeight: 1 }))

const customNames = new Set([
  'mouse', 'keyboard', 'record', 'key-capture', 'capture',
  'key-press', 'key-down', 'key-up', 'key-release-all',
  'mouse-click', 'mouse-down', 'mouse-up', 'mouse-release-all', 'mouse-wheel',
  'coord-x', 'coord-y', 'caps-lock', 'num-lock', 'case-sensitive', 'variable',
  'if', 'sliders', 'import', 'export', 'comment', 'return',
  'wait', 'move-set', 'move-to', 'move-rel', 'move-base',
  'batch', 'copy', 'disable', 'enable', 'eye', 'random',
])
const isCustom = computed(() => customNames.has(props.name))

const keyIconNames = new Set(['key-press', 'key-down', 'key-up', 'key-release-all'])
const mouseIconNames = new Set(['mouse-click', 'mouse-down', 'mouse-up', 'mouse-release-all', 'mouse-wheel'])
const moveIconNames = new Set(['move-set', 'move-to', 'move-rel', 'move-base'])
// 只有带方向三角的图标才缩小本体、放大三角；点击类等无三角图标保持原图形。
const triangleKeyIcons = new Set(['key-down', 'key-up'])
const triangleMouseIcons = new Set(['mouse-down', 'mouse-up', 'mouse-wheel'])
const textIcons = {
  'coord-x': 'X',
  'coord-y': 'Y',
  'caps-lock': 'CAPS',
  'num-lock': 'NUM',
  'case-sensitive': 'Aa',
  variable: 'V',
  comment: '//',
}

// 高亮矩形需要裁剪进鼠标轮廓；每个实例用独立 id，避免多个图标相互覆盖。
let iconSeq = 0
const clipId = `app-icon-clip-${++iconSeq}`
const mouseButtonClass = computed(() => {
  const value = Number(props.button)
  if (value === 2) return 'right'
  if (value === 3) return 'middle'
  return 'left'
})
const compactTriangleMouse = computed(() => triangleMouseIcons.has(props.name))
const mouseBodyPath = computed(() => compactTriangleMouse.value
  ? 'M12 4.5c-2.4 0-4 2.2-4 4.8v5.4C8 17.4 9.6 19.5 12 19.5s4-2.1 4-4.8V9.3c0-2.6-1.6-4.8-4-4.8Z'
  : 'M12 3c-3 0-5 2.6-5 5.8v6.4C7 18.4 9 21 12 21s5-2.6 5-5.8V8.8C17 5.6 15 3 12 3Z')
const mouseHighlight = computed(() => {
  const kind = mouseButtonClass.value
  if (compactTriangleMouse.value) {
    if (kind === 'middle') return { x: 11.2, y: 4.1, width: 1.6, height: 4.2 }
    if (kind === 'right') return { x: 12, y: 4, width: 3.6, height: 3.8 }
    return { x: 8.4, y: 4, width: 3.6, height: 3.8 }
  }
  if (kind === 'middle') return { x: 11, y: 3.6, width: 2, height: 4.8 }
  if (kind === 'right') return { x: 12.2, y: 3.5, width: 4.4, height: 4.2 }
  return { x: 7.4, y: 3.5, width: 4.4, height: 4.2 }
})
</script>

<template>
  <component :is="antComponent" v-if="antComponent" :style="iconStyle" aria-hidden="true" />
  <svg
    v-else-if="isCustom"
    class="app-icon-svg"
    :style="{ width: `${size}px`, height: `${size}px` }"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <g v-if="name === 'key-capture' || name === 'capture'">
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 11h.01M10 11h.01M7 14h.01" />
      <circle cx="15" cy="12" r="2.4" />
      <path d="M15 8.2v1M15 14.8v1M11.2 12h1M16.8 12h1" />
    </g>

    <!-- 键盘：上窄下宽的圆角梯形键帽；带三角的图标缩小键帽、放大三角；点击类保持原比例 -->
    <g v-else-if="keyIconNames.has(name)">
      <path v-if="name === 'key-down'" d="M7.5 2h9L12 7Z" fill="currentColor" stroke="none" />
      <path v-if="name === 'key-up'" d="M7.5 7h9L12 2Z" fill="currentColor" stroke="none" />
      <path :d="triangleKeyIcons.has(name) ? 'M9 8.5h6l2.4 10h-10.8L9 8.5Z' : 'M8.5 7h7l3 12h-13l3-12Z'" />
      <path :d="triangleKeyIcons.has(name) ? 'M10 12h.01M12 12h.01M14 12h.01' : 'M9.5 10.5h.01M12 10.5h.01M14.5 10.5h.01'" />
      <text
        v-if="name === 'key-release-all'"
        x="12"
        y="15"
        text-anchor="middle"
        dominant-baseline="central"
        font-size="7"
        fill="currentColor"
        stroke="none"
      >ALL</text>
    </g>
    <g v-else-if="name === 'keyboard'">
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 11h.01M10 11h.01M13 11h.01M16 11h.01M7 14h.01M10 14h6M17 14h.01" />
    </g>

    <!-- 鼠标：带方向三角的操作缩小本体、放大右侧三角；点击类等无三角图标保持原比例 -->
    <g v-else-if="mouseIconNames.has(name) || name === 'mouse'">
      <defs>
        <clipPath :id="clipId">
          <path :d="mouseBodyPath" />
        </clipPath>
      </defs>
      <path :d="mouseBodyPath" />
      <path :d="compactTriangleMouse ? 'M12 5.4v3.2' : 'M12 3v5'" />
      <rect
        v-if="name !== 'mouse-release-all'"
        :x="mouseHighlight.x"
        :y="mouseHighlight.y"
        :width="mouseHighlight.width"
        :height="mouseHighlight.height"
        rx="1"
        :clip-path="`url(#${clipId})`"
        fill="currentColor"
        stroke="none"
        opacity="0.3"
      />
      <path
        v-if="name === 'mouse-wheel' || mouseButtonClass === 'middle'"
        :d="compactTriangleMouse ? 'M12 5.4v3.2' : 'M12 4.2v3.6'"
      />
      <path
        v-if="name === 'mouse-wheel'"
        :d="direction === 'down' ? 'M18 3h6l-3 4Z' : 'M18 7h6l-3-4Z'"
        fill="currentColor"
        stroke="none"
      />
      <path v-if="name === 'mouse-down'" d="M18 10h6l-3 4Z" fill="currentColor" stroke="none" />
      <path v-if="name === 'mouse-up'" d="M18 14h6l-3-4Z" fill="currentColor" stroke="none" />
      <path v-if="name === 'mouse-release-all'" d="m8.6 10.5 5.4 5.4m0-5.4-5.4 5.4" />
    </g>

    <!-- 等待：时钟图形，参数由外层以纯文字组合，不套色块 -->
    <g v-else-if="name === 'wait'">
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 6.8v5.6l3.2 2" />
      <path d="M12 2.6v1.4M12 20v1.4M2.6 12H4M20 12h1.4" />
    </g>

    <!-- 随机数：五点骰子 -->
    <g v-else-if="name === 'random'">
      <rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3.6" />
      <circle cx="8.4" cy="8.4" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.6" cy="8.4" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="8.4" cy="15.6" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.6" cy="15.6" r="1.15" fill="currentColor" stroke="none" />
    </g>

    <!-- 移动类：全部以准星为基础，叠加最少标记区分四种模式 -->
    <g v-else-if="moveIconNames.has(name) || name === 'move'">
      <circle cx="12" cy="12" r="5" />
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <template v-if="name === 'move-to'">
        <path d="M4.5 19.5 10.5 13.5" stroke-dasharray="2 2" />
        <circle cx="4.5" cy="19.5" r="1.4" fill="currentColor" stroke="none" />
        <path d="M8.5 13.5h2v2" />
      </template>
      <template v-else-if="name === 'move-rel' || name === 'move-relative'">
        <path d="M4.5 19.5 10.5 13.5" />
        <circle cx="4.5" cy="19.5" r="1.6" />
        <path d="M8.5 13.5h2v2" />
      </template>
      <template v-else-if="name === 'move-base'">
        <path d="M4.5 19.5 10.5 13.5" stroke-dasharray="2 2" />
        <rect x="3.2" y="18.2" width="2.6" height="2.6" rx="0.4" />
        <path d="M8.5 13.5h2v2" />
      </template>
    </g>

    <circle v-else-if="name === 'record'" cx="12" cy="12" r="7" fill="currentColor" stroke="none" />
    <g v-else-if="name === 'if'">
      <path d="M6 4v5a4 4 0 0 0 4 4h8" />
      <path d="M10 13v7" />
      <path d="m14 10 4 3-4 3" />
      <circle cx="6" cy="4" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="10" cy="20" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="18" cy="13" r="1.5" fill="currentColor" stroke="none" />
    </g>
    <g v-else-if="name === 'sliders'">
      <path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10" />
      <circle cx="10" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="8" cy="18" r="2" />
    </g>
    <g v-else-if="name === 'import'">
      <path d="M12 3v10" />
      <path d="m8 9 4 4 4-4" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </g>
    <g v-else-if="name === 'export'">
      <path d="M12 13V3" />
      <path d="m8 7 4-4 4 4" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </g>
    <g v-else-if="name === 'return'">
      <path d="M20 5v6a4 4 0 0 1-4 4H5" />
      <path d="m9 11-4 4 4 4" />
    </g>
    <!-- 图像识别分组：眼睛，突出“视觉”概念 -->
    <g v-else-if="name === 'eye'">
      <path d="M2.6 12S6.1 5.8 12 5.8 21.4 12 21.4 12 17.9 18.2 12 18.2 2.6 12 2.6 12Z" />
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
    </g>

    <!-- 操作菜单：带勾选的命令列表，表示对选中命令批量操作 -->
    <g v-else-if="name === 'batch'">
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="m7 9.2 1.3 1.3 2-2.3" />
      <path d="M12.8 9h4.4" />
      <path d="M7.2 14.8h.01" />
      <path d="M11 14.8h6.2" />
      <path d="M7.2 18h.01" />
      <path d="M11 18h4" />
    </g>
    <!-- 复制：两张错位叠放的纸 -->
    <g v-else-if="name === 'copy'">
      <rect x="8.5" y="8.5" width="11" height="12" rx="2" />
      <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9.5a2 2 0 0 0 2 2h2.5" />
    </g>
    <!-- 禁用：禁止符号 -->
    <g v-else-if="name === 'disable'">
      <circle cx="12" cy="12" r="8.2" />
      <path d="m6.4 6.4 11.2 11.2" />
    </g>
    <!-- 启用：圆圈勾选 -->
    <g v-else-if="name === 'enable'">
      <circle cx="12" cy="12" r="8.2" />
      <path d="m8 12.3 2.7 2.7 5.3-5.7" />
    </g>
    <g v-else-if="textIcons[name]">
      <rect x="3" y="6" width="18" height="12" rx="3" />
      <text
        x="12"
        y="12"
        text-anchor="middle"
        dominant-baseline="central"
        font-size="8"
        fill="currentColor"
        stroke="none"
      >{{ textIcons[name] }}</text>
    </g>
  </svg>
  <CodeOutlined v-else :style="iconStyle" aria-hidden="true" />
</template>

<style scoped>
.app-icon-svg {
  display: inline-block;
  vertical-align: -0.15em;
  flex: none;
}
</style>

<style>
/* 点击时 Ant Design 会往按钮首位插入一个 wave 临时节点，
   若用 :first-child 判断图标位置，间距会在点击期间消失、动画结束后恢复。
   改用 flex gap，与按钮内部临时节点的插入无关。 */
.ant-btn:has(> .anticon),
.ant-btn:has(> .app-icon-svg) {
  gap: 6px;
}
.ant-btn > .anticon,
.ant-btn > .app-icon-svg {
  margin-right: 0;
}
</style>
