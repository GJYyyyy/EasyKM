<script setup>
import draggable from 'vuedraggable'
import AppIcon from './AppIcon.vue'
import { commandSummarySegments, getCommandDefinition } from '../functions/commandCatalog'
import { commandIconName } from '../functions/iconCatalog'
import { collectVariablesBefore, ensureNestedBlock } from '../functions/commandTree'

defineOptions({ name: 'CommandList' })

const props = defineProps({
  commands: { type: Array, required: true },
  availableVariables: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  title: { type: String, default: '' },
  depth: { type: Number, default: 0 },
})

const emit = defineEmits(['change', 'edit', 'request-insert'])

function requestInsert(event, index) {
  if (props.disabled) return
  emit('request-insert', {
    commands: props.commands,
    index,
    availableVariables: variablesBefore(index),
    anchor: event.currentTarget,
  })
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
            :disabled="disabled"
            @click="requestInsert($event, index)"
          >
            <span>点击在此处插入命令</span>
          </button>

          <div class="command-row">
            <span class="drag-handle" title="拖拽排序">⋮⋮</span>
            <span class="command-index">{{ index + 1 }}</span>
            <AppIcon class="command-icon" :name="commandIconName(element.type)" />
            <a-tooltip :title="commandHint(element)" placement="topLeft">
              <div class="command-summary"><span
                v-for="(seg, i) in commandSummarySegments(element)"
                :key="i"
                :class="{ 'summary-value': seg.kind === 'value' }"
              >{{ seg.text }}</span></div>
            </a-tooltip>
            <a-button type="link" size="small" :disabled="disabled" @click="requestEdit(element, index)">编辑</a-button>
            <a-button type="link" size="small" danger :disabled="disabled" @click="removeCommand(element)">删除</a-button>
          </div>

          <CommandList
            v-if="element.type === 'if'"
            :commands="ensureBlock(element, 'thenCommands')"
            title="条件成立时执行"
            :available-variables="variablesBefore(index)"
            :disabled="disabled"
            :depth="depth + 1"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
          />
          <template v-else-if="element.type === 'ifElse'">
            <CommandList
              :commands="ensureBlock(element, 'thenCommands')"
              title="条件成立时执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            />
            <CommandList
              :commands="ensureBlock(element, 'elseCommands')"
              title="否则执行"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            />
          </template>
          <CommandList
            v-else-if="element.type === 'while' || element.type === 'for'"
            :commands="ensureBlock(element, 'bodyCommands')"
            title="循环体"
            :available-variables="variablesForLoop(element, index)"
            :disabled="disabled"
            :depth="depth + 1"
            @change="emit('change')"
            @edit="emit('edit', $event)"
            @request-insert="emit('request-insert', $event)"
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
                  class="switch-case-value"
                  placeholder="匹配值，如 1 / true / 文本"
                  :disabled="disabled"
                  @change="emit('change')"
                />
                <a-button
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
                @change="emit('change')"
                @edit="emit('edit', $event)"
                @request-insert="emit('request-insert', $event)"
              />
            </div>
            <a-button
              type="dashed"
              size="small"
              class="switch-add-case"
              :disabled="disabled"
              @click="addSwitchCase(element)"
            >+ 添加分支</a-button>
            <CommandList
              :commands="ensureBlock(element, 'defaultCommands')"
              title="默认分支（都不匹配时执行）"
              :available-variables="variablesBefore(index)"
              :disabled="disabled"
              :depth="depth + 1"
              @change="emit('change')"
              @edit="emit('edit', $event)"
              @request-insert="emit('request-insert', $event)"
            />
          </div>
        </div>
      </template>
    </draggable>

    <button
      type="button"
      class="insert-line bottom"
      :disabled="disabled"
      @click="requestInsert($event, commands.length)"
    >
      <span>点击在末尾插入命令</span>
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

.command-summary .summary-value {
  color: #1677ff;
  font-weight: 500;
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
  background: #fafafa;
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
