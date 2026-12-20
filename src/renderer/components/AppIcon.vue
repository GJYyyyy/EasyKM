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
  'if', 'sliders', 'import', 'export',
])
const isCustom = computed(() => customNames.has(props.name))

const keyIconNames = new Set(['key-press', 'key-down', 'key-up', 'key-release-all'])
const mouseIconNames = new Set(['mouse-click', 'mouse-down', 'mouse-up', 'mouse-release-all', 'mouse-wheel'])
const textIcons = {
  'coord-x': 'X',
  'coord-y': 'Y',
  'caps-lock': 'CAPS',
  'num-lock': 'NUM',
  'case-sensitive': 'Aa',
  variable: 'V',
}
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
    <g v-else-if="keyIconNames.has(name)">
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 11h.01M11 11h.01M15 11h.01M7 14h.01M17 14h.01" />
      <path v-if="name === 'key-press'" d="M9 15h6" />
      <path v-if="name === 'key-down'" d="M12 12v8m-3-3 3 3 3-3" />
      <path v-if="name === 'key-up'" d="M12 20v-8m-3 3 3-3 3 3" />
      <path v-if="name === 'key-release-all'" d="m9 16 6-4m0 4-6-4" />
    </g>
    <g v-else-if="name === 'keyboard'">
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 11h.01M10 11h.01M13 11h.01M16 11h.01M7 14h.01M10 14h6M17 14h.01" />
    </g>
    <g v-else-if="mouseIconNames.has(name) || name === 'mouse'">
      <path d="M12 3c-3 0-5 2.6-5 5.8v6.4C7 18.4 9 21 12 21s5-2.6 5-5.8V8.8C17 5.6 15 3 12 3Z" />
      <path d="M12 3v5" />
      <circle v-if="name === 'mouse-click'" cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
      <path v-if="name === 'mouse-down'" d="M20 11v7m-2-2 2 2 2-2" />
      <path v-if="name === 'mouse-up'" d="M20 18v-7m-2 2 2-2 2 2" />
      <path v-if="name === 'mouse-release-all'" d="m10 12 4 4m0-4-4 4" />
      <path v-if="name === 'mouse-wheel'" d="M12 8v8m-2-6 2-2 2 2m-4 4 2 2 2-2" />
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
