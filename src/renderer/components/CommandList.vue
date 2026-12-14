<script setup>
import draggable from 'vuedraggable'
import AppIcon from './AppIcon.vue'
import { commandSummary } from '../commandCatalog'
import { commandIconName } from '../iconCatalog'

defineOptions({ name: 'CommandList' })

const props = defineProps({
  commands: { type: Array, required: true },
  availableVariables: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  insertTarget: { type: Object, default: null },
  title: { type: String, default: '' },
  depth: { type: Number, default: 0 },
})

const emit = defineEmits(['change', 'edit', 'select-insert'])

function isCurrentInsert(index) {
  return props.insertTarget?.commands === props.commands && props.insertTarget.index === index
}

function selectInsert(index) {
  if (props.disabled) return
  emit('select-insert', { commands: props.commands, index })
}

function variablesBefore(index) {
  const names = [...props.availableVariables]
  for (const command of props.commands.slice(0, index)) {
    const name = command?.params?.name
    if (command?.type === 'setVariable' && name && name !== 'lastResult' && !names.includes(name)) {
      names.push(name)
    }
  }
  return names
}

function ensureBlock(command, key) {
  if (!Array.isArray(command[key])) command[key] = []
  return command[key]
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

function removeCommand(command) {
  if (props.disabled) return
  const index = props.commands.findIndex((item) => item.id === command.id)
  if (index < 0) return
  props.commands.splice(index, 1)
  emit('change')
}

function onDragEnd() {
  emit('change')
}
</script>

<template>
  <div class="command-list" :class="{ nested: depth > 0 }">
    <div v-if="title" class="block-title">{{ title }}</div>

    <draggable
      :list="commands"
      item-key="id"
      handle=".drag-handle"
      ghost-class="command-ghost"
      chosen-class="command-chosen"
      :disabled="disabled"
      @end="onDragEnd"
    >
      <template #item="{ element, index }">
        <div class="command-item">
          <button
            type="button"
            class="insert-line"
            :class="{ current: isCurrentInsert(index) }"
            :disabled="disabled"
            @click="selectInsert(index)"
          >
            <span>{{ isCurrentInsert(index) ? '当前插入位置' : '点击在此处插入' }}</span>
          </button>

          <div class="command-row">
            <span class="drag-handle" title="拖拽排序">⋮⋮</span>
            <span class="command-index">{{ index + 1 }}</span>
            <AppIcon class="command-icon" :name="commandIconName(element.type)" />
            <div class="command-summary">{{ commandSummary(element) }}</div>
            <a-button type="link" size="small" :disabled="disabled" @click="requestEdit(element, index)">编辑</a-button>
            <a-button type="link" size="small" danger :disabled="disabled" @click="removeCommand(element)">删除</a-button>
          </div>

          <CommandList
            v-if="element.type === 'if'"
            :commands="ensureBlock(element, 'thenCommands')"
            title="条件成立时执行"
            :available-variables="variablesBefore(index)"
            :disabled="disabled"
            :insert-target="insertTarget"
            :depth="depth + 1"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @select-insert="emit('select-insert', $event)"
          />
          <template v-else-if="element.type === 'ifElse'">
            <CommandList
              :commands="ensureBlock(element, 'thenCommands')"
              title="条件成立时执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :insert-target="insertTarget"
              :depth="depth + 1"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @select-insert="emit('select-insert', $event)"
            />
            <CommandList
              :commands="ensureBlock(element, 'elseCommands')"
              title="否则执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :insert-target="insertTarget"
              :depth="depth + 1"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @select-insert="emit('select-insert', $event)"
            />
          </template>
        </div>
      </template>
    </draggable>

    <button
      type="button"
      class="insert-line bottom"
      :class="{ current: isCurrentInsert(commands.length) }"
      :disabled="disabled"
      @click="selectInsert(commands.length)"
    >
      <span>{{ isCurrentInsert(commands.length) ? '当前插入位置' : '点击在末尾插入' }}</span>
    </button>
  </div>
</template>

<style scoped>
.command-list {
  width: 100%;
}

.command-list.nested {
  margin: 6px 0 6px 18px;
  padding: 8px;
  border-left: 2px solid #1677ff;
  border-radius: 6px;
  background: #fafafa;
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

.command-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 3px 8px;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  background: #fff;
}

.drag-handle {
  color: #bfbfbf;
  cursor: grab;
  user-select: none;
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

.command-ghost {
  opacity: 0.35;
}

.command-chosen {
  border-color: #1677ff;
}
</style>
