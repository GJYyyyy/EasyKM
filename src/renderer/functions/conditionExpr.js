// 组合条件表达式树（AND/OR 分组 + 嵌套）的纯函数工具。
// 节点形态：
//   - 条件组：{ logic: 'and' | 'or', items: [条件组或条件叶子, ...] }
//   - 条件叶子：与旧版扁平条件相同的字段（leftSource/operator/right* 等）
// 旧脚本没有 params.condition 时仍按顶层扁平字段执行/展示。

import { defaultFieldValue } from './commandCatalog'

export const MAX_CONDITION_DEPTH = 32

// 新增条件叶子只使用字段默认值（左右值来源默认固定值、比较方式默认 ==），左右值留空由用户填写。
export const DEFAULT_NEW_LEAF = Object.freeze({})

// 根据条件字段定义生成一个带默认值的条件叶子（新增条件/条件组时使用）。
export function makeConditionLeaf(fields, overrides = {}) {
  const leaf = {}
  for (const field of fields || []) {
    if (!field || field.type === 'warning') continue
    leaf[field.key] = defaultFieldValue(field)
  }
  return Object.assign(leaf, overrides)
}

export function makeConditionGroup(fields, overrides = {}) {
  return {
    logic: 'and',
    items: [makeConditionLeaf(fields, { ...DEFAULT_NEW_LEAF, ...overrides })],
  }
}

export function isConditionGroup(node) {
  return !!node && typeof node === 'object' && !Array.isArray(node)
    && (Object.prototype.hasOwnProperty.call(node, 'items') || Object.prototype.hasOwnProperty.call(node, 'logic'))
}

// 把旧版顶层扁平条件字段（definition.fields 中带 column 的字段）提取为一个条件叶子。
export function pickConditionLeaf(params, fields) {
  const leaf = {}
  const source = params && typeof params === 'object' ? params : {}
  for (const field of fields || []) {
    if (!field || !field.column) continue
    if (Object.prototype.hasOwnProperty.call(source, field.key) && source[field.key] !== undefined) {
      const value = source[field.key]
      leaf[field.key] = value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value
    }
  }
  return leaf
}

function cloneConditionValue(value) {
  if (Array.isArray(value)) return value.map(cloneConditionValue)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = cloneConditionValue(item)
    return out
  }
  return value
}

// 为每个条件叶子补默认颜色容差（旧脚本/默认值缺失时与执行器默认 10 保持一致）。
export function applyConditionDefaults(node) {
  if (!node || typeof node !== 'object') return
  if (isConditionGroup(node)) {
    if (!Array.isArray(node.items)) node.items = []
    if (node.logic !== 'and' && node.logic !== 'or') node.logic = 'and'
    for (const item of node.items) applyConditionDefaults(item)
    return
  }
  if ((node.operator === 'colorSimilar' || node.operator === 'colorNotSimilar')
    && (node.tolerance === undefined || node.tolerance === null || node.tolerance === '')) {
    node.tolerance = 10
  }
  if (['imageEquals', 'imageNotEquals', 'imageSimilar', 'imageNotSimilar'].includes(node.operator)) {
    if (node.imageThreshold === undefined || node.imageThreshold === null || node.imageThreshold === '') {
      node.imageThreshold = 85
    }
  }
  // 随机数作为即时查询时补齐默认范围 0~10、整数（0 位小数），兼容未保存这些字段的旧条件。
  for (const side of ['left', 'right', 'expression']) {
    if (node[`${side}Command`] !== 'randomNumber') continue
    const defaults = { MinValue: 0, MaxValue: 10, Decimals: 0 }
    for (const [suffix, value] of Object.entries(defaults)) {
      const key = `${side}${suffix}`
      if (node[key] === undefined || node[key] === null || node[key] === '') node[key] = value
    }
  }
}

// 将脚本参数转换为可编辑的条件树（兼容旧版扁平字段）；返回新对象，不修改原始参数。
export function editableConditionTree(params, fields) {
  const source = params && typeof params === 'object' ? params : {}
  let tree
  const raw = source.condition
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const copy = cloneConditionValue(raw)
    if (isConditionGroup(copy)) {
      if (!Array.isArray(copy.items)) copy.items = []
      tree = copy
    } else {
      tree = { logic: 'and', items: [copy] }
    }
  } else {
    tree = { logic: 'and', items: [pickConditionLeaf(source, fields)] }
  }
  applyConditionDefaults(tree)
  return tree
}

// 递归裁剪条件叶子：只保留当前可见字段，避免把隐藏字段/默认空值写入脚本 JSON。
export function pruneConditionTree(node, visibleFieldsOf) {
  if (!node || typeof node !== 'object') return node
  if (isConditionGroup(node)) {
    return {
      logic: node.logic === 'or' ? 'or' : 'and',
      items: (Array.isArray(node.items) ? node.items : []).map((item) => pruneConditionTree(item, visibleFieldsOf)),
    }
  }
  const visible = typeof visibleFieldsOf === 'function' ? visibleFieldsOf(node) : (visibleFieldsOf || [])
  const out = {}
  for (const field of visible) {
    if (Object.prototype.hasOwnProperty.call(node, field.key) && node[field.key] !== undefined) {
      out[field.key] = cloneConditionValue(node[field.key])
    }
  }
  return out
}

export function conditionTreeHasLastResult(node) {
  if (!node || typeof node !== 'object') return false
  if (isConditionGroup(node)) {
    return Array.isArray(node.items) && node.items.some(conditionTreeHasLastResult)
  }
  return node.leftSource === 'lastResult' || node.rightSource === 'lastResult'
}

// 统计条件树中的叶子数量（用于校验/提示，不做严格校验）。
export function countConditionLeaves(node) {
  if (!node || typeof node !== 'object') return 0
  if (isConditionGroup(node)) {
    return (Array.isArray(node.items) ? node.items : [])
      .reduce((sum, item) => sum + countConditionLeaves(item), 0)
  }
  return 1
}
