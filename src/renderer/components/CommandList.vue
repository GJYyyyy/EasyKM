<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import AppIcon from './AppIcon.vue'
import CommandSummary from './CommandSummary.vue'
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
import { blockKey, countCommandsTree } from '../functions/commandSelection'
import { classifyLiteralType } from '../functions/literalType'

defineOptions({ name: 'CommandList' })

const props = defineProps({
  commands: { type: Array, required: true },
  availableVariables: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  title: { type: String, default: '' },
  depth: { type: Number, default: 0 },
  // 当前脚本 ID：用于摘要中图片对象悬停预览。
  scriptId: { type: String, default: '' },
  // compact 简洁界面 / normal 常规界面；仅影响渲染，不改命令数据。
  viewMode: { type: String, default: 'normal' },
  // 命令多选：选中命令 id 集合与折叠子块 key 集合（向上透传给嵌套 CommandList）。
  selectedIds: { type: Object, default: () => new Set() },
  collapsedBlocks: { type: Object, default: () => new Set() },
  // 当前列表作为某个分支的子命令块时的折叠 key；顶层列表为空。
  collapseKey: { type: String, default: '' },
})

const emit = defineEmits(['change', 'edit', 'copy', 'request-insert', 'select', 'toggle-collapse'])

function hasInSet(set, key) {
  return !!set && typeof set.has === 'function' && set.has(key)
}

function isSelected(command) {
  return !!command?.id && hasInSet(props.selectedIds, command.id)
}

function isBlockCollapsed(key) {
  return hasInSet(props.collapsedBlocks, key)
}

const collapsed = computed(() => !!props.collapseKey && isBlockCollapsed(props.collapseKey))
const blockCommandCount = computed(() => countCommandsTree(props.commands))

function toggleCollapse() {
  if (props.collapseKey) emit('toggle-collapse', props.collapseKey)
}

function toggleBlockCollapse(commandId, block) {
  if (!commandId) return
  emit('toggle-collapse', blockKey(commandId, block))
}

function onSelectCommand(command, event) {
  if (!command?.id) return
  emit('select', {
    id: command.id,
    toggleKey: !!(event?.ctrlKey || event?.metaKey),
    shiftKey: !!event?.shiftKey,
  })
}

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
// 组开头块自身用 padding-top:14px 预留与插入条等高的空间（覆盖层横线对齐块的顶部），
// 插入条因此紧贴命令块且不会因长注释换行、外部替换脚本或窗口缩放而错位/消失。
const flowWrap = ref(null)
const compactGroupStarts = reactive([])
let resizeObserver = null
let observedFlowWrap = null
let observedItems = new Set()
let measureRaf = 0

function measureCompactGroupStarts() {
  compactGroupStarts.splice(0, compactGroupStarts.length)
  const wrap = flowWrap.value
  if (!isCompact.value || !wrap) return
  // 必须只查当前列表的直接子块：分支/循环体内也有 data-command-index，
  // 用 wrap.querySelector 会先命中嵌套块，导致外层组开头插入条位置算错或直接消失。
  const flowEl = wrap.querySelector(':scope > .compact-flow')
  if (!flowEl) return
  const wrapTop = wrap.getBoundingClientRect().top
  props.commands.forEach((command, index) => {
    if (!isCompactGroupStart(index)) return
    const el = flowEl.querySelector(`:scope > .command-item[data-command-index="${index}"]`)
    if (!el) return
    compactGroupStarts.push({ index, top: el.getBoundingClientRect().top - wrapTop })
  })
}

function observeLayout() {
  if (!resizeObserver || !flowWrap.value) return
  const wrap = flowWrap.value
  if (observedFlowWrap !== wrap) {
    if (observedFlowWrap) resizeObserver.unobserve(observedFlowWrap)
    observedFlowWrap = wrap
    resizeObserver.observe(wrap)
  }
  const flowEl = wrap.querySelector(':scope > .compact-flow')
  const items = new Set(flowEl ? flowEl.querySelectorAll(':scope > .command-item') : [])
  for (const el of observedItems) {
    if (!items.has(el)) resizeObserver.unobserve(el)
  }
  for (const el of items) {
    if (!observedItems.has(el)) resizeObserver.observe(el)
  }
  observedItems = items
}

function scheduleMeasure() {
  nextTick(() => {
    if (measureRaf) cancelAnimationFrame(measureRaf)
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0
      measureCompactGroupStarts()
      observeLayout()
    })
  })
}

watch(() => [props.commands, props.viewMode, collapsed.value], scheduleMeasure, { deep: true, flush: 'post' })
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') resizeObserver = new ResizeObserver(scheduleMeasure)
  scheduleMeasure()
  window.addEventListener('resize', scheduleMeasure)
})
onBeforeUnmount(() => {
  if (measureRaf) cancelAnimationFrame(measureRaf)
  resizeObserver?.disconnect()
  observedFlowWrap = null
  observedItems = new Set()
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
  const text = hint ? `${summary}｜${hint}` : summary
  return command.disabled === true ? `已禁用（运行时会跳过）｜${text}` : text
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
    <div v-if="collapseKey" class="block-header">
      <button
        type="button"
        class="block-collapse-toggle"
        :aria-expanded="!collapsed"
        :disabled="disabled"
        :title="collapsed ? '展开子命令块' : '折叠子命令块'"
        @click="toggleCollapse"
      >
        <span class="collapse-caret" :class="{ collapsed }" aria-hidden="true"></span>
        <span class="block-title">{{ title }}</span>
        <span v-if="collapsed" class="block-collapsed-count">已折叠 · {{ blockCommandCount }} 条</span>
      </button>
    </div>
    <div v-else-if="title" class="block-title">{{ title }}</div>

    <template v-if="!collapsed">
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
          :class="[itemIsCompact(element) ? 'compact-item' : 'full-item', {
            'compact-group-start': isCompactGroupStart(index),
            'command-selected-item': isSelected(element),
            'command-disabled-item': element.disabled === true,
          }]"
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
              :class="[`tone-${compactCommandView(element).tone}`, compactBgClass(element), {
                'is-disabled': disabled,
                'is-selected': isSelected(element),
                'is-command-disabled': element.disabled === true,
              }]"
              @click="clickCompactCommand(element, index)"
              @contextmenu="openContextMenu($event, element)"
            >
              <button
                type="button"
                class="compact-index no-drag"
                :class="{ selected: isSelected(element) }"
                :title="'点击选中命令，再次点击取消；Ctrl 点击多选，Shift 点击连选'"
                @click.stop="onSelectCommand(element, $event)"
              >{{ index + 1 }}</button>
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
            :class="[commandBgClass(element.type), {
              'is-selected': isSelected(element),
              'is-command-disabled': element.disabled === true,
            }]"
            @contextmenu="openContextMenu($event, element)"
          >
            <span class="command-row-left">
              <span class="drag-handle row-handle" title="拖拽排序">⋮⋮</span>
              <button
                type="button"
                class="command-index no-drag"
                :class="{ selected: isSelected(element) }"
                :title="'点击选中命令，再次点击取消；Ctrl 点击多选，Shift 点击连选'"
                @click.stop="onSelectCommand(element, $event)"
              >{{ index + 1 }}</button>
              <span class="command-icon" :class="`tone-${commandTone(element.type)}`">
                <AppIcon :name="commandIconName(element.type)" />
              </span>
            </span>
            <CommandSummary
              :segments="commandSummarySegments(element)"
              :hint="commandHint(element)"
              :script-id="scriptId"
              :disabled="element.disabled === true"
            />
            <span class="command-row-right no-drag">
              <span v-if="element.disabled === true" class="disabled-tag" title="已禁用：运行时会跳过该命令">已禁用</span>
              <a-button type="link" size="small" :disabled="disabled" @click="requestEdit(element, index)">编辑</a-button>
              <a-button type="link" size="small" :disabled="disabled" @click="copyCommand(element)">复制</a-button>
              <a-button type="link" size="small" danger :disabled="disabled" @click="removeCommand(element)">删除</a-button>
            </span>
          </div>

          <CommandList
            v-if="element.type === 'if'"
            :commands="ensureBlock(element, 'thenCommands')"
            :script-id="scriptId"
            title="条件成立时执行"
            :collapse-key="blockKey(element.id, 'then')"
            :available-variables="variablesBefore(index)"
            :disabled="disabled"
            :depth="depth + 1"
            :view-mode="viewMode"
            :selected-ids="selectedIds"
            :collapsed-blocks="collapsedBlocks"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
            @select="emit('select', $event)"
            @toggle-collapse="emit('toggle-collapse', $event)"
          />
          <template v-else-if="element.type === 'ifElse'">
            <CommandList
              :commands="ensureBlock(element, 'thenCommands')"
              :script-id="scriptId"
              title="条件成立时执行"
              :collapse-key="blockKey(element.id, 'then')"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              :selected-ids="selectedIds"
              :collapsed-blocks="collapsedBlocks"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
              @copy="emit('copy', $event)"
              @select="emit('select', $event)"
              @toggle-collapse="emit('toggle-collapse', $event)"
            />
            <CommandList
              :commands="ensureBlock(element, 'elseCommands')"
              :script-id="scriptId"
              title="否则执行"
              :collapse-key="blockKey(element.id, 'else')"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              :selected-ids="selectedIds"
              :collapsed-blocks="collapsedBlocks"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
              @copy="emit('copy', $event)"
              @select="emit('select', $event)"
              @toggle-collapse="emit('toggle-collapse', $event)"
            />
          </template>
          <CommandList
            v-else-if="element.type === 'while' || element.type === 'for'"
            :commands="ensureBlock(element, 'bodyCommands')"
            :script-id="scriptId"
            title="循环体"
            :collapse-key="blockKey(element.id, 'body')"
            :available-variables="variablesForLoop(element, index)"
            :disabled="disabled"
            :depth="depth + 1"
            :view-mode="viewMode"
            :selected-ids="selectedIds"
            :collapsed-blocks="collapsedBlocks"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
            @copy="emit('copy', $event)"
            @select="emit('select', $event)"
            @toggle-collapse="emit('toggle-collapse', $event)"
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
                >
                  <template #suffix>
                    <span class="literal-type">{{ classifyLiteralType(branch.value) }}</span>
                  </template>
                </a-input>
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
                :script-id="scriptId"
                title="命中时执行"
                :collapse-key="blockKey(element.id, `case:${branchIndex}`)"
                :available-variables="variablesBefore(index)"
                :disabled="disabled"
                :depth="depth + 1"
                :view-mode="viewMode"
                :selected-ids="selectedIds"
                :collapsed-blocks="collapsedBlocks"
                @change="emit('change')"
                @edit="emit('edit', $event)"
                @request-insert="emit('request-insert', $event)"
                @copy="emit('copy', $event)"
                @select="emit('select', $event)"
                @toggle-collapse="emit('toggle-collapse', $event)"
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
              :script-id="scriptId"
              title="默认分支（都不匹配时执行）"
              :collapse-key="blockKey(element.id, 'default')"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              :view-mode="viewMode"
              :selected-ids="selectedIds"
              :collapsed-blocks="collapsedBlocks"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
              @copy="emit('copy', $event)"
              @select="emit('select', $event)"
              @toggle-collapse="emit('toggle-collapse', $event)"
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
    </template>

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
  box-sizing: border-box;
  width: 100%;
}

.command-list.nested {
  width: auto;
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

/* 分支子命令块折叠标题：小三角旋转 + 折叠后的命令数 */
.block-header {
  margin-bottom: 6px;
}

.block-header .block-title {
  margin-bottom: 0;
}

.block-collapse-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 6px 2px 2px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #595959;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.block-collapse-toggle:hover {
  background: rgba(114, 46, 209, 0.08);
  color: #722ed1;
}

.block-collapse-toggle:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.collapse-caret {
  display: inline-block;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid currentColor;
  transition: transform 0.15s ease;
}

.collapse-caret.collapsed {
  transform: rotate(-90deg);
}

.block-collapsed-count {
  color: #8c8c8c;
  font-weight: 400;
}

.command-item {
  margin: 0;
}

/* 简洁界面：同一列表内的兄弟节点按横向自动换行，复杂命令强制占满整行 */
.compact-flow-wrap {
  position: relative;
}

.compact-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0;
}

/* 简洁块统一高 42px、右/下各留 2px 间距；组开头块用 padding-top:14px 预留插入条空间，
   align-items:flex-end 让同行块底部对齐，组开头块与组内块始终在同一水平线，且不会因
   额外 margin-top 把组开头块压低（此前多次复发的根因）。 */
.compact-flow .command-item.compact-item {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 42px;
  box-sizing: border-box;
  margin: 0 2px 2px 0;
}

.compact-flow .command-item.compact-group-start {
  height: 56px;
  padding-top: 14px;
}

/* 整行命令与常规模式一致：自带顶部插入条，上下都紧贴相邻命令，不加任何额外边距 */
.compact-flow .command-item.full-item {
  display: block;
  flex: 0 0 100%;
  width: 100%;
  margin: 0;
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
  height: 14px;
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

/* 紧凑块之间的插入点：细竖线，点击仍走原有级联框；高度与简洁块本体一致 */
.insert-line.vertical-insert {
  display: inline-flex;
  flex: none;
  box-sizing: border-box;
  width: 10px;
  height: 42px;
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

/* 命令行统一为左 / 中 / 右三栏，三栏垂直居中：
   左栏放拖拽柄、序号与命令图标，中栏放摘要（宽度不足时按键值对换行），右栏放操作按钮。 */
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

.command-row-left {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.command-row-right {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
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
  flex: none;
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #8c8c8c;
  font-size: 12px;
  line-height: 1;
  text-align: center;
  cursor: pointer;
}

.command-index:hover,
.compact-index:hover {
  background: rgba(22, 119, 255, 0.12);
  color: #1677ff;
}

.command-index.selected,
.compact-index.selected {
  background: var(--sel-border, #595959);
  color: #fff;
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
  height: 42px;
  box-sizing: border-box;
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
  flex: none;
  min-width: 18px;
  height: 20px;
  padding: 0 3px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #bfbfbf;
  font-size: 11px;
  line-height: 1;
  text-align: center;
  cursor: pointer;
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
/* --sel-border / --sel-bg 为该分类的选中色：边框取分类主色，底色取同色更重的淡底（无分类命令用深灰） */
.bg-key { background: #f9e3e4; --sel-border: #cf1322; --sel-bg: #f4c7ca; }
.bg-mouse { background: #e1f3f3; --sel-border: #08979c; --sel-bg: #bfe6e6; }
.bg-other { background: #faede1; --sel-border: #d46b08; --sel-bg: #f5d4b5; }
.bg-branch { background: #eee6f9; --sel-border: #722ed1; --sel-bg: #dcc9f3; }
.bg-neutral { background: #f2f2f2; --sel-border: #595959; --sel-bg: #e0e0e0; }
.bg-key:hover { background: #f6d5d7; }
.bg-mouse:hover { background: #d3eced; }
.bg-other:hover { background: #f7e4d3; }
.bg-branch:hover { background: #e6d9f7; }
.bg-neutral:hover { background: #ebebeb; }

/* 禁用命令（类似 IDE 注释）：灰化、删除线、虚线边框；分支命令的子命令块一并弱化 */
.command-item.command-disabled-item > .command-row,
.command-item.command-disabled-item > .compact-command.is-command-disabled {
  border-style: dashed;
  background: #f5f5f5;
}

.command-item.command-disabled-item > .command-row .command-summary,
.command-item.command-disabled-item > .command-row .command-icon,
.command-item.command-disabled-item > .command-row .tone-key,
.command-item.command-disabled-item > .command-row .tone-mouse,
.command-item.command-disabled-item > .command-row .tone-other,
.command-item.command-disabled-item > .command-row .tone-branch,
.command-item.command-disabled-item > .command-row .tone-neutral,
.command-item.command-disabled-item > .compact-command .compact-param,
.command-item.command-disabled-item > .compact-command .compact-icon {
  color: #bfbfbf;
}

.command-item.command-disabled-item > .command-row .command-summary,
.command-item.command-disabled-item > .compact-command .compact-param {
  text-decoration: line-through;
}

.command-item.command-disabled-item > .command-list.nested,
.command-item.command-disabled-item > .switch-blocks {
  opacity: 0.55;
  filter: grayscale(0.7);
}

.compact-command.is-command-disabled {
  border-style: dashed;
  opacity: 0.6;
}

.disabled-tag {
  flex: none;
  margin-right: 6px;
  padding: 0 6px;
  border: 1px solid #e0e0e0;
  border-radius: 10px;
  background: #f0f0f0;
  color: #8c8c8c;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}

/* 选中样式放在分类底色与禁用样式之后，保证覆盖背景与边框；颜色跟随命令分类（键盘红、鼠标青绿、等待橙、分支紫、其它深灰） */
.command-row.is-selected,
.compact-command.is-selected,
.command-item.command-disabled-item > .command-row.is-selected,
.command-item.command-disabled-item > .compact-command.is-selected {
  border-color: var(--sel-border, #595959);
  background: var(--sel-bg, #e0e0e0);
  box-shadow: inset 0 0 0 1px var(--sel-border, #595959);
}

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

.literal-type {
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
  user-select: none;
  pointer-events: none;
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
