<script setup>
// 组合条件编辑树：条件组（满足全部/任一）可包含多个条件叶子与嵌套子组。
// 直接修改传入的响应式条件树对象（父组件持有 conditionTree），保存时由父组件裁剪。
import { computed, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import CommandFieldControl from './CommandFieldControl.vue'
import { defaultFieldValue } from '../functions/commandCatalog'
import { getVisibleFields } from '../functions/formFields'
import {
  DEFAULT_NEW_LEAF,
  MAX_CONDITION_DEPTH,
  isConditionGroup,
  makeConditionGroup,
  makeConditionLeaf,
} from '../functions/conditionExpr'

defineOptions({ name: 'ConditionGroupEditor' })

const props = defineProps({
  group: { type: Object, required: true },
  // 条件叶子字段（定义中带 column 的字段）
  fields: { type: Array, required: true },
  availableVariables: { type: Array, default: () => [] },
  scriptId: { type: String, default: '' },
  depth: { type: Number, default: 0 },
  maxDepth: { type: Number, default: MAX_CONDITION_DEPTH },
  // 非根节点是否可从父组移除（父组只剩一个条目时不允许）
  removable: { type: Boolean, default: false },
})

const emit = defineEmits(['remove'])

const LOGIC_OPTIONS = [
  { label: '满足全部（且）', value: 'and' },
  { label: '满足任一（或）', value: 'or' },
]

const leafFieldDefs = computed(() => (props.fields || []).filter((field) => field && field.type !== 'warning' && field.column))

// 旧脚本条件叶子可能只保存了当时可见的字段；切换来源/比较方式/查询命令后新出现的可见字段
// 若还没有值，按字段默认值补齐（如搜索图片位置的相似度阈值补 85，文本字段补空）。
function fillMissingVisibleDefaults(node) {
  if (!node || typeof node !== 'object') return
  if (isConditionGroup(node)) {
    if (Array.isArray(node.items)) for (const item of node.items) fillMissingVisibleDefaults(item)
    return
  }
  for (const field of getVisibleFields(leafFieldDefs.value, node)) {
    if (field.type === 'warning') continue
    if (node[field.key] === undefined) node[field.key] = defaultFieldValue(field)
  }
}

watch(() => props.group, () => fillMissingVisibleDefaults(props.group), { deep: true, immediate: true })

const itemKeys = new WeakMap()
let itemKeySeq = 0
function itemKey(item) {
  if (!item || typeof item !== 'object') return 0
  if (!itemKeys.has(item)) itemKeys.set(item, ++itemKeySeq)
  return itemKeys.get(item)
}

function onLogicChange(value) {
  if (value === 'and' || value === 'or') props.group.logic = value
}

function addLeaf() {
  props.group.items.push(makeConditionLeaf(leafFieldDefs.value, DEFAULT_NEW_LEAF))
}

function addGroup() {
  if (props.depth >= props.maxDepth) return
  props.group.items.push(makeConditionGroup(leafFieldDefs.value))
}

function removeItem(index) {
  if (!Array.isArray(props.group.items) || props.group.items.length <= 1) return
  props.group.items.splice(index, 1)
}

function removeSelf() {
  if (props.depth === 0) return
  emit('remove')
}

function resolveFieldLabel(field, leaf) {
  const regionMatch = /^(?:(left|right|expression))?(?:Region|region)(X1|Y1|X2|Y2)$/.exec(field.key)
  if (regionMatch) {
    const prefix = regionMatch[1] || ''
    const commandKey = prefix ? `${prefix}Command` : 'command'
    const sourceKey = prefix ? `${prefix}Source` : 'source'
    const command = leaf?.[commandKey]
    if (leaf?.[sourceKey] === 'command'
      && ['getRegionImage', 'getRelativeRegionImage', 'ocrText', 'ocrRelativeText', 'findImageLocation', 'findRelativeImageLocation'].includes(command)) {
      const relative = ['getRelativeRegionImage', 'ocrRelativeText', 'findRelativeImageLocation'].includes(command)
      return `${relative ? '窗口内' : '屏幕'} ${regionMatch[2]} 坐标`
    }
  }
  const match = /^(?:(left|right|expression))?[Cc]oord([XY])$/.exec(field.key)
  if (!match) return field.label
  const prefix = match[1] || ''
  const commandKey = prefix ? `${prefix}Command` : 'command'
  const sourceKey = prefix ? `${prefix}Source` : 'source'
  const command = leaf?.[commandKey]
  if ((command === 'getPixelColor' || command === 'getRelativePixelColor') && leaf?.[sourceKey] === 'command') {
    const scope = command === 'getRelativePixelColor' ? '窗口内' : '屏幕'
    return `${scope} ${match[2]} 坐标`
  }
  return field.label
}

function leafSections(leaf) {
  const visible = getVisibleFields(leafFieldDefs.value, leaf).map((field) => {
    const label = resolveFieldLabel(field, leaf)
    return label === field.label ? field : { ...field, label }
  })
  return {
    left: visible.filter((field) => field.column === 'left'),
    operator: visible.filter((field) => field.column === 'operator'),
    right: visible.filter((field) => field.column === 'right'),
  }
}
</script>

<template>
  <div class="condition-group" :class="{ nested: depth > 0 }">
    <div class="condition-group-header">
      <span class="condition-group-title">{{ depth === 0 ? '条件组合' : '条件组' }}</span>
      <a-segmented
        size="small"
        :value="group.logic === 'or' ? 'or' : 'and'"
        :options="LOGIC_OPTIONS"
        @change="onLogicChange"
      />
      <span class="condition-group-count">{{ group.items?.length || 0 }} 项</span>
      <span class="condition-group-spacer"></span>
      <a-button size="small" @click="addLeaf"><AppIcon name="plus" />条件</a-button>
      <a-button
        size="small"
        :disabled="depth >= maxDepth"
        title="添加嵌套条件组（组内可继续用且/或组合）"
        @click="addGroup"
      ><AppIcon name="plus" />条件组</a-button>
      <a-button
        v-if="depth > 0"
        size="small"
        type="text"
        danger
        :disabled="!removable"
        :title="removable ? '从父条件组移除该条件组' : '父条件组至少需要保留一个条件'"
        @click="removeSelf"
      ><AppIcon name="delete" />删除组</a-button>
    </div>

    <div v-if="!group.items || !group.items.length" class="condition-group-empty">
      该条件组还没有条件
    </div>
    <div v-else class="condition-items">
      <template v-for="(item, index) in group.items" :key="itemKey(item)">
        <!-- 嵌套条件组：递归渲染 -->
        <ConditionGroupEditor
          v-if="isConditionGroup(item)"
          :group="item"
          :fields="fields"
          :available-variables="availableVariables"
          :script-id="scriptId"
          :depth="depth + 1"
          :max-depth="maxDepth"
          :removable="group.items.length > 1"
          @remove="removeItem(index)"
        />

        <!-- 条件叶子：左值 / 比较方式 / 右值 三栏 -->
        <div v-else class="condition-leaf">
          <div class="condition-leaf-header">
            <span class="condition-leaf-title">条件 {{ index + 1 }}</span>
            <a-button
              size="small"
              type="text"
              danger
              :disabled="group.items.length <= 1"
              :title="group.items.length <= 1 ? '条件组至少需要保留一个条件' : '删除该条件'"
              @click="removeItem(index)"
            ><AppIcon name="delete" />删除</a-button>
          </div>
          <div class="condition-leaf-grid">
            <div class="condition-leaf-col">
              <div class="condition-col-title">左值</div>
              <a-form-item
                v-for="field in leafSections(item).left"
                :key="field.key"
                :label="field.label"
                :required="field.required"
              >
                <CommandFieldControl
                  :field="field"
                  :model="item"
                  :available-variables="availableVariables"
                  :script-id="scriptId"
                />
              </a-form-item>
            </div>
            <a-divider type="vertical" class="condition-leaf-divider" />
            <div class="condition-leaf-col condition-leaf-operator">
              <div class="condition-col-title">比较</div>
              <a-form-item
                v-for="field in leafSections(item).operator"
                :key="field.key"
                :label="field.label"
                :required="field.required"
              >
                <CommandFieldControl
                  :field="field"
                  :model="item"
                  :available-variables="availableVariables"
                  :script-id="scriptId"
                />
              </a-form-item>
            </div>
            <a-divider type="vertical" class="condition-leaf-divider" />
            <div class="condition-leaf-col">
              <div class="condition-col-title">右值</div>
              <a-form-item
                v-for="field in leafSections(item).right"
                :key="field.key"
                :label="field.label"
                :required="field.required"
              >
                <CommandFieldControl
                  :field="field"
                  :model="item"
                  :available-variables="availableVariables"
                  :script-id="scriptId"
                />
              </a-form-item>
              <div v-if="!leafSections(item).right.length" class="condition-empty">
                当前比较方式不需要右值
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.condition-group {
  padding: 10px 12px;
  border: 1px solid var(--ant-color-border, #d9d9d9);
  border-radius: 8px;
  background: var(--ant-color-fill-quaternary, #fafafa);
}

.condition-group.nested {
  margin-left: 12px;
  border-left: 3px solid #722ed1;
  background: var(--ant-color-bg-container, #fff);
}

.condition-group-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.condition-group-title {
  color: var(--ant-color-text-secondary, #595959);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.condition-group-count {
  color: var(--ant-color-text-tertiary, #8c8c8c);
  font-size: 12px;
  white-space: nowrap;
}

.condition-group-spacer {
  flex: 1;
  min-width: 0;
}

.condition-group-empty {
  margin-top: 10px;
  padding: 12px;
  border: 1px dashed var(--ant-color-border, #d9d9d9);
  border-radius: 6px;
  color: var(--ant-color-text-tertiary, #8c8c8c);
  font-size: 12px;
  text-align: center;
}

.condition-items {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.condition-leaf {
  padding: 8px 10px 10px;
  border: 1px solid var(--ant-color-border-secondary, #f0f0f0);
  border-radius: 6px;
  background: var(--ant-color-bg-container, #fff);
}

.condition-leaf-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.condition-leaf-title {
  color: var(--ant-color-text-secondary, #595959);
  font-size: 12px;
  font-weight: 600;
}

.condition-leaf-grid {
  display: flex;
  align-items: stretch;
}

.condition-leaf-col {
  flex: 1 1 0;
  min-width: 0;
}

.condition-leaf-operator {
  flex: 0 0 168px;
}

.condition-leaf-divider {
  height: auto;
  align-self: stretch;
  margin: 0 10px;
}

.condition-col-title {
  margin-bottom: 8px;
  color: var(--ant-color-text-tertiary, #8c8c8c);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.condition-leaf-col :deep(.ant-form-item) {
  margin-bottom: 10px;
}

.condition-leaf-col :deep(.ant-form-item:last-child) {
  margin-bottom: 0;
}

.condition-empty {
  padding: 14px 8px;
  border: 1px dashed var(--ant-color-border, #d9d9d9);
  border-radius: 6px;
  color: var(--ant-color-text-tertiary, #8c8c8c);
  font-size: 12px;
  text-align: center;
}
</style>
