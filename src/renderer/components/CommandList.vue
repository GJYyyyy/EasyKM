<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import AppIcon from './AppIcon.vue'
import {
  commandSummarySegments,
  commandSummaryText,
  commandTone,
  compactCommandView,
  getCommandDefinition,
  isCompactCommand,
} from '../functions/commandCatalog'
import { commandIconName } from '../functions/iconCatalog'
import { cloneCommandTreeWithNewIds, collectVariablesBefore, ensureNestedBlock } from '../functions/commandTree'

defineOptions({ name: 'CommandList' })

const props = defineProps({
  commands: { type: Array, required: true },
  availableVariables: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  title: { type: String, default: '' },
  depth: { type: Number, default: 0 },
  // compact 简洁界面 / normal 常规界面；仅影响渲染，不改命令数据。
  viewMode: { type: String, default: 'normal' },
})

const emit = defineEmits(['change', 'edit', 'copy', 'request-insert'])

const isCompact = computed(() => props.viewMode === 'compact')
function itemIsCompact(element) {
  return isCompact.value && isCompactCommand(element.type)
}

// 连续简洁块的“块组开头”用整行横线插入，组内相邻块之间才用竖线。
function isCompactGroupStart(index) {
  const current = props.commands[index]
  return isCompact.value && itemIsCompact(current)
    && (index === 0 || !itemIsCompact(props.commands[index - 1]))
}

// 简洁块的组开头横线放在 draggable 外的覆盖层里，避免干扰拖拽排序。
const flowWrap = ref(null)
const compactGroupStarts = reactive([])
let resizeObserver = null

function measureCompactGroupStarts() {
  compactGroupStarts.splice(0, compactGroupStarts.length)
  const wrap = flowWrap.value
  if (!isCompact.value || !wrap) return
  props.commands.forEach((command, index) => {
    if (!isCompactGroupStart(index)) return
    const el = wrap.querySelector(`.command-item[data-command-index="${index}"]`)
    if (!el) return
    compactGroupStarts.push({ index, top: Math.max(0, el.offsetTop - 14) })
  })
}

function scheduleMeasure() {
  nextTick(measureCompactGroupStarts)
}

watch(() => [props.commands, props.viewMode], scheduleMeasure, { deep: true, flush: 'post' })
onMounted(() => {
  scheduleMeasure()
  if (typeof ResizeObserver !== 'undefined' && flowWrap.value) {
    resizeObserver = new ResizeObserver(scheduleMeasure)
    resizeObserver.observe(flowWrap.value)
  }
  window.addEventListener('resize', scheduleMeasure)
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  window.removeEventListener('resize', scheduleMeasure)
})

function requestInsertByIndex(event, index) {
  if (props.disabled) return
  emit('request-insert', {
    commands: props.commands,
    index,
    availableVariables: variablesBefore(index),
    anchor: event.currentTarget,
  })
}

function requestInsert(event, index) {
  requestInsertByIndex(event, index)
}

function commandBgClass(type) {
  const tone = commandTone(type)
  return tone ? `bg-${tone}` : ''
}

function compactBgClass(command) {
  return `bg-${compactCommandView(command).tone}`
}

function variablesBefore(index) {
  return collectVariablesBefore(props.commands, index, props.availableVariables)
}

function variablesForLoop(element, index) {
  const names = variablesBefore(index)
  const name = element.params?.name
  if (element.type === 'for' && name && name !== 'lastResult' && !names.includes(name)) {
    names.push(name)
  }
  return names
}

const ensureBlock = ensureNestedBlock

function switchCases(element) {
  if (!Array.isArray(element.cases)) element.cases = []
  if (!Array.isArray(element.defaultCommands)) element.defaultCommands = []
  return element.cases
}

function addSwitchCase(element) {
  if (props.disabled) return
  const cases = switchCases(element)
  cases.push({ value: '', commands: [] })
  emit('change')
}

function removeSwitchCase(element, index) {
  if (props.disabled) return
  const cases = switchCases(element)
  if (index < 0 || index >= cases.length) return
  cases.splice(index, 1)
  emit('change')
}

function requestEdit(command, index) {
  if (props.disabled) return
  emit('edit', {
    command,
    commands: props.commands,
    index,
    availableVariables: variablesBefore(index),
  })
}

function commandHint(command) {
  return getCommandDefinition(command.type)?.hint || ''
}

// 没有 hint 的命令不拼接分隔符，避免 Tooltip 末尾出现孤立的“｜”。
function compactTooltip(command) {
  const summary = commandSummaryText(command)
  const hint = commandHint(command)
  return hint ? `${summary}｜${hint}` : summary
}

function removeCommand(command) {
  if (props.disabled) return
  const index = props.commands.findIndex((item) => item.id === command.id)
  if (index < 0) return
  props.commands.splice(index, 1)
  emit('change')
}

// 复制只写入内部剪贴板；整棵子树递归克隆并重生成 ID，由上层在插入点执行粘贴。
function copyCommand(command) {
  if (props.disabled) return
  emit('copy', cloneCommandTreeWithNewIds(command))
}

// 右键菜单：编辑 / 复制 / 删除。用 Teleport 覆盖层定位，不依赖 Ant Design 的包裹结构。
const contextMenu = reactive({ visible: false, x: 0, y: 0, commands: null, command: null })

function openContextMenu(event, command) {
  if (props.disabled) return
  event.preventDefault()
  event.stopPropagation()
  contextMenu.visible = true
  contextMenu.x = Math.max(0, Math.min(event.clientX, window.innerWidth - 156))
  contextMenu.y = Math.max(0, Math.min(event.clientY, window.innerHeight - 124))
  contextMenu.commands = props.commands
  contextMenu.command = command
}

function closeContextMenu() {
  contextMenu.visible = false
}

function contextAction(action) {
  const commands = contextMenu.commands
  const command = contextMenu.command
  closeContextMenu()
  if (!commands || !command || props.disabled) return
  if (action === 'edit') {
    const index = commands.findIndex((item) => item.id === command.id)
    if (index >= 0) requestEdit(command, index)
  } else if (action === 'duplicate') {
    copyCommand(command)
  } else if (action === 'delete') {
    removeCommand(command)
  }
}

// 拖拽结束后的短暂窗口内忽略 click，避免拖动命令块时误开编辑弹窗。
let dragJustEnded = false
function onDragStart() {
  dragJustEnded = false
}
function onDragEnd() {
  dragJustEnded = true
  setTimeout(() => { dragJustEnded = false }, 150)
  emit('change')
}
function clickCompactCommand(command, index) {
  if (dragJustEnded) return
  requestEdit(command, index)
}

onBeforeUnmount(() => {
  closeContextMenu()
})
</script>

<template>
  <div class="command-list" :class="{ nested: depth > 0, 'compact-mode': isCompact }">
    <div v-if="title" class="block-title">{{ title }}</div>

    <div ref="flowWrap" class="compact-flow-wrap">
    <draggable
      :list="commands"
      item-key="id"
      handle=".drag-handle"
      filter=".no-drag"
      :distance="5"
      ghost-class="command-ghost"
      chosen-class="command-chosen"
      :disabled="disabled"
      :class="{ 'compact-flow': isCompact }"
      @start="onDragStart"
      @end="onDragEnd"
    >
      <template #item="{ element, index }">
        <div
          class="command-item"
          :class="[itemIsCompact(element) ? 'compact-item' : 'full-item', { 'compact-group-start': isCompactGroupStart(index) }]"
          :data-command-index="index"
        >
          <button
            v-if="!(itemIsCompact(element) && isCompactGroupStart(index))"
            type="button"
            class="insert-line"
            :class="{ 'vertical-insert': itemIsCompact(element) }"
            :disabled="disabled"
            @click="requestInsert($event, index)"
          >
            <span>{{ itemIsCompact(element) ? '插入' : '点击在此处插入命令' }}</span>
          </button>

          <a-tooltip
            v-if="itemIsCompact(element)"
            :title="compactTooltip(element)"
            placement="top"
          >
            <div
              class="compact-command drag-handle"
              :class="[`tone-${compactCommandView(element).tone}`, compactBgClass(element), { 'is-disabled': disabled }]"
              @click="clickCompactCommand(element, index)"
              @contextmenu="openContextMenu($event, element)"
            >
              <span class="compact-index">{{ index + 1 }}</span>
              <AppIcon
                class="compact-icon"
                :name="compactCommandView(element).icon"
                :size="30"
                :button="compactCommandView(element).button || 1"
                :direction="compactCommandView(element).direction || 'up'"
              />
              <span v-if="compactCommandView(element).param" class="compact-param">{{
                compactCommandView(element).param
              }}</span>
            </div>
          </a-tooltip>

          <div
            v-else
            class="command-row drag-handle"
            :class="[commandBgClass(element.type)]"
            @contextmenu="openContextMenu($event, element)"
          >
            <span class="drag-handle row-handle" title="拖拽排序">⋮⋮</span>
            <span class="command-index">{{ index + 1 }}</span>
            <span class="command-icon" :class="`tone-${commandTone(element.type)}`">
              <AppIcon :name="commandIconName(element.type)" />
            </span>
            <a-tooltip :title="commandHint(element)" placement="topLeft">
              <div class="command-summary"><span
                v-for="(seg, i) in commandSummarySegments(element)"
                :key="i"
                :class="{ 'summary-value': seg.kind === 'value' }"
              >{{ seg.text }}</span></div>
            </a-tooltip>
            <a-button class="no-drag" type="link" size="small" :disabled="disabled" @click="requestEdit(element, index)">编辑</a-button>
            <a-button class="no-drag" type="link" size="small" :disabled="disabled" @click="copyCommand(element)">复制</a-button>
            <a-button class="no-drag" type="link" size="small" danger :disabled="disabled" @click="removeCommand(element)">删除</a-button>
          </div>

          <CommandList
            v-if="element.type === 'if'"
            :commands="ensureBlock(element, 'thenCommands')"
            title="条件成立时执行"
            :available-variables="variablesBefore(index)"
            :disabled="disabled"
            :depth="depth + 1"
            :view-mode="viewMode"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
          />
          <template v-else-if="element.type === 'ifElse'">
            <CommandList
              :commands="ensureBlock(element, 'thenCommands')"
              title="条件成立时执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
            />
            <CommandList
              :commands="ensureBlock(element, 'elseCommands')"
              title="否则执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
            />
          </template>
          <CommandList
            v-else-if="element.type === 'while' || element.type === 'for'"
            :commands="ensureBlock(element, 'bodyCommands')"
            title="循环体"
            :available-variables="variablesForLoop(element, index)"
            :disabled="disabled"
            :depth="depth + 1"
            :view-mode="viewMode"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
          />
          <div v-else-if="element.type === 'switch'" class="switch-blocks">
            <div
              v-for="(branch, branchIndex) in switchCases(element)"
              :key="branchIndex"
              class="switch-case"
            >
              <div class="switch-case-header">
                <span class="block-title">分支 {{ branchIndex + 1 }}</span>
                <a-input
                  v-model:value="branch.value"
                  class="switch-case-value no-drag"
                  placeholder="匹配值，如 1 / true / 文本"
                  :disabled="disabled"
                  @change="emit('change')"
                />
                <a-button
                  class="no-drag"
                  type="link"
                  size="small"
                  danger
                  :disabled="disabled"
                  @click="removeSwitchCase(element, branchIndex)"
                >删除分支</a-button>
              </div>
              <CommandList
                :commands="ensureBlock(branch, 'commands')"
                title="命中时执行"
                :available-variables="variablesBefore(index)"
                :disabled="disabled"
                :depth="depth + 1"
                :view-mode="viewMode"
                @change="emit('change')"
                @edit="emit('edit', $event)"
                @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
              />
            </div>
            <a-button
              class="switch-add-case no-drag"
              type="dashed"
              size="small"
              :disabled="disabled"
              @click="addSwitchCase(element)"
            >+ 添加分支</a-button>
            <CommandList
              :commands="ensureBlock(element, 'defaultCommands')"
              title="默认分支（都不匹配时执行）"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
            />
          </div>
        </div>
      </template>
    </draggable>

      <div v-if="isCompact" class="compact-insert-overlay">
        <button
          v-for="entry in compactGroupStarts"
          :key="`group-start-${entry.index}`"
          type="button"
          class="insert-line group-start"
          :style="{ top: `${entry.top}px` }"
          :disabled="disabled"
          @click="requestInsertByIndex($event, entry.index)"
        >
          <span>点击在此处插入命令</span>
        </button>
      </div>
    </div>

    <button
      type="button"
      class="insert-line bottom"
      :disabled="disabled"
      @click="requestInsert($event, commands.length)"
    >
      <span>点击在末尾插入命令</span>
    </button>

    <Teleport to="body">
      <div
        v-if="contextMenu.visible"
        class="command-context-backdrop"
        @click="closeContextMenu"
        @contextmenu.prevent="closeContextMenu"
      >
        <div
          class="command-context-menu"
          :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
          @click.stop
        >
          <button type="button" @click="contextAction('edit')">编辑</button>
          <button type="button" @click="contextAction('duplicate')">复制</button>
          <button type="button" class="danger" @click="contextAction('delete')">删除</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.command-list {
  width: 100%;
}

.command-list.nested {
  margin: 6px 0 6px 18px;
  padding: 8px;
  border-left: 2px solid #722ed1;
  border-radius: 6px;
  background: #f8f5fd;
}

.block-title {
  margin-bottom: 6px;
  color: #595959;
  font-size: 12px;
  font-weight: 600;
}

.command-item {
  margin: 0;
}

/* 简洁界面：同一列表内的兄弟节点按横向自动换行，复杂命令强制占满整行 */
.compact-flow-wrap {
  position: relative;
}

/* 组开头横线会向行顶上方伸出 5px，顶部预留同样空间避免首行被裁切 */
.compact-mode .compact-flow-wrap {
  padding-top: 5px;
}

.compact-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 3px;
}

/* 所有简洁块同高；块组开头用 9px 上间距 + 2px 下间距保持总占位一致，同排垂直居中且底部间距不分行 */
.compact-flow .command-item.compact-item {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  margin-top: 7px;
}

.compact-flow .command-item.compact-group-start {
  margin-top: 9px;
  margin-bottom: 2px;
}

.compact-flow .command-item.full-item {
  display: block;
  flex: 0 0 100%;
  width: 100%;
}

.compact-insert-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.compact-insert-overlay .insert-line.group-start {
  position: absolute;
  left: 0;
  right: 0;
  width: auto;
  pointer-events: auto;
}

.insert-line {
  display: block;
  width: 100%;
  height: 14px;
  padding: 0;
  border: 0;
  background: transparent;
  color: transparent;
  cursor: pointer;
  position: relative;
}

.insert-line::before {
  content: '';
  position: absolute;
  top: 7px;
  left: 0;
  right: 0;
  border-top: 1px dashed #d9d9d9;
}

.insert-line span {
  position: absolute;
  left: 50%;
  top: 0;
  line-height: 14px;
  transform: translateX(-50%);
  padding: 0 8px;
  background: #fff;
  color: #8c8c8c;
  font-size: 12px;
  white-space: nowrap;
}

.insert-line:hover::before,
.insert-line.current::before {
  border-color: #1677ff;
}

.insert-line:hover span,
.insert-line.current span {
  color: #1677ff;
}

.insert-line:disabled {
  cursor: not-allowed;
}

.insert-line.bottom {
  margin-bottom: 12px;
}

/* 紧凑块之间的插入点：细竖线，点击仍走原有级联框 */
.insert-line.vertical-insert {
  display: inline-flex;
  flex: none;
  width: 10px;
  height: 46px;
  align-items: center;
  justify-content: center;
}

.insert-line.vertical-insert::before {
  top: 3px;
  bottom: 3px;
  left: 4px;
  right: auto;
  border-top: 0;
  border-left: 1px dashed #d9d9d9;
}

.insert-line.vertical-insert span {
  display: none;
}

.insert-line.vertical-insert:hover::before {
  border-left-color: #1677ff;
  border-left-width: 2px;
}

.command-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 3px 8px;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  background: #fff;
  cursor: grab;
}

.drag-handle {
  color: #bfbfbf;
  cursor: grab;
  user-select: none;
}

.row-handle {
  flex: none;
}

.command-index {
  min-width: 20px;
  color: #8c8c8c;
  font-size: 12px;
  text-align: center;
}

.command-icon {
  display: inline-flex;
  align-items: center;
  color: #595959;
}

.command-summary {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.command-summary .summary-value {
  color: #1677ff;
  font-weight: 500;
}

.compact-command {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 42px;
  padding: 5px 10px 5px 7px;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  background: #fff;
  cursor: grab;
  user-select: none;
  white-space: nowrap;
}

.compact-command.is-disabled {
  cursor: not-allowed;
  opacity: 0.65;
}

.compact-index {
  min-width: 15px;
  color: #bfbfbf;
  font-size: 11px;
  text-align: right;
}

.compact-icon {
  display: inline-flex;
  align-items: center;
}

.compact-param {
  color: inherit;
  font-size: 13px;
  font-weight: 600;
}

/* 同一图标两视图共用，分类色一致；参数只以纯文字呈现，不套色块 */
.tone-key { color: #cf1322; }
.tone-mouse { color: #08979c; }
.tone-other { color: #d46b08; }
.tone-branch { color: #722ed1; }
.tone-neutral { color: #595959; }

/* 有分类色的命令：命令行与命令块共用同色淡底（不透明实色，叠加不加深），边框保持浅灰；悬停同色加深 */
.bg-key { background: #f9e3e4; }
.bg-mouse { background: #e1f3f3; }
.bg-other { background: #faede1; }
.bg-branch { background: #eee6f9; }
.bg-neutral { background: #f2f2f2; }
.bg-key:hover { background: #f6d5d7; }
.bg-mouse:hover { background: #d3eced; }
.bg-other:hover { background: #f7e4d3; }
.bg-branch:hover { background: #e6d9f7; }
.bg-neutral:hover { background: #ebebeb; }

.command-ghost {
  opacity: 0.35;
}

.command-chosen {
  border-color: #1677ff;
}

.switch-blocks {
  margin: 6px 0 6px 18px;
}

.switch-case {
  margin-bottom: 10px;
  padding: 8px;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  background: #f8f5fd;
}

.switch-case-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.switch-case-header .block-title {
  margin-bottom: 0;
  flex-shrink: 0;
}

.switch-case-value {
  max-width: 240px;
  flex: 1;
}

.switch-add-case {
  margin-bottom: 8px;
}
</style>

<style>
.command-context-backdrop {
  position: fixed;
  inset: 0;
  z-index: 3000;
}

.command-context-menu {
  position: absolute;
  min-width: 142px;
  padding: 4px;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
}

.command-context-menu button {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #262626;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.command-context-menu button:hover {
  background: #f5f5f5;
}

.command-context-menu button.danger {
  color: #cf1322;
}
</style>
