<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, Teleport, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'
import AppIcon from '../components/AppIcon.vue'
import HotkeyHint from '../components/HotkeyHint.vue'
import CreateScriptModal from '../components/CreateScriptModal.vue'
import CommandParamsModal from '../components/CommandParamsModal.vue'
import CommandList from '../components/CommandList.vue'
import ScriptSettingsModal from '../components/ScriptSettingsModal.vue'
import RecordScriptModal from '../components/RecordScriptModal.vue'
import RecordingChoiceModal from '../components/RecordingChoiceModal.vue'
import AiPromptModal from '../components/AiPromptModal.vue'
import { defaultParams, getCommandDefinition, setScriptNameLookup } from '../functions/commandCatalog'
import { cloneCommandTreeWithNewIds, commandId, ensureNestedBlock, ensureSwitchBranches, replaceCommandInList } from '../functions/commandTree'
import {
  collectAllCommandIds,
  countCommandsTree,
  removeCommandsByIds,
  setCommandsDisabled,
  topMostSelectedCommands,
  visibleCommandIds,
} from '../functions/commandSelection'
import { buildCommandCascaderOptions } from '../functions/commandOptions'
import { recordKey, sortRecords, upsertRecord } from '../functions/scriptRecord'
import { cssNumber, outerHeight, verticalBoxSize } from '../functions/layout'
import {
  clearError,
  fitWindowToContent,
  hotkeys,
  scriptRunning,
  settingsInfo,
  selectScript,
  startScript,
  stopScript,
} from '../store'

const records = ref([])
const selectedKey = ref('')
const loading = ref(false)
const newCommandTarget = ref(null)
const editContext = ref(null)
const modalAvailableVariables = ref([])
const insertContext = ref(null)
// 命令剪贴板：单条复制存 1 项，多选复制按选择顺序存多项，粘贴时依次插入。
const copiedCommands = ref([])
const selectedCommandIds = ref(new Set())
const collapsedBlocks = ref(new Set())
let selectionAnchorId = ''
const insertCascaderOpen = ref(false)
const insertCascaderValue = ref([])
const insertAnchorStyle = reactive({ top: '0px', left: '0px', width: '200px' })
const cascaderRef = ref(null)
const createOpen = ref(false)
const commandOpen = ref(false)
const settingsOpen = ref(false)
const recordOpen = ref(false)
const recordModalRef = ref(null)
const importConflict = reactive({
  visible: false,
  importId: '',
  conflicts: [],
  busy: '',
})
const exportDialog = reactive({
  visible: false,
  selectedIds: [],
  busy: false,
})
const ioBusy = ref(false)
const dragOver = ref(false)
let dragDepth = 0
let unsubRecordingHotkey = null
let unsubRecordingStarted = null
let unsubRecordingFinished = null
let unsubScriptsDirChanged = null
let unsubScriptsChanged = null
let unsubScriptsExternalChanged = null
let unsubSelectionChanged = null
// 已提示过损坏的脚本（id -> 损坏版本签名），避免列表重复加载时反复弹错。
const brokenNoticeKeys = new Map()
const editingCommand = ref(null)
const editingExisting = ref(false)
const saveStatus = ref('')
const savingKeys = reactive(new Set())
const saveQueues = new Map()

// 撤回/重做历史：按命令树 JSON 快照记录，仅响应命令内容变化；设置/重命名不进入历史。
const HISTORY_LIMIT = 50
const undoStack = ref([])
const redoStack = ref([])
const lastCommandsSnapshot = ref('')
let restoringHistory = false
let historyApplying = false

function snapshotCommands(record) {
  return JSON.stringify(record?.commands || [])
}

function resetHistory() {
  undoStack.value = []
  redoStack.value = []
  lastCommandsSnapshot.value = selected.value ? snapshotCommands(selected.value) : ''
}

function recordHistoryIfChanged(record) {
  if (restoringHistory) return
  const snapshot = snapshotCommands(record)
  if (!lastCommandsSnapshot.value) {
    lastCommandsSnapshot.value = snapshot
    return
  }
  if (snapshot === lastCommandsSnapshot.value) return
  undoStack.value.push(lastCommandsSnapshot.value)
  if (undoStack.value.length > HISTORY_LIMIT) undoStack.value.shift()
  redoStack.value = []
  lastCommandsSnapshot.value = snapshot
}

const rootRef = ref(null)
const breadcrumbRef = ref(null)
const emptyAlertRef = ref(null)
const editorPanelRef = ref(null)
const headingRef = ref(null)
const toolbarRef = ref(null)
const commandScrollMaxHeight = ref(180)

const COMMAND_CASCADER_OPTIONS = buildCommandCascaderOptions()

const selected = computed(() => records.value.find((record) => recordKey(record) === selectedKey.value) || null)
const selectedIsFunction = computed(() => isFunctionScript(selected.value))
const selectedBroken = computed(() => !!selected.value?.broken)
const exportableRecords = computed(() => records.value.filter((record) => !record.broken))

function isFunctionScript(record) {
  return record?.settings?.scriptType === 'function'
}

// 列表与摘要中区分普通脚本 / 函数脚本：函数脚本名称显示为灰色。
function scriptTooltip(record) {
  if (record.broken) {
    return `脚本文件已损坏${record.brokenError ? `（${record.brokenError}）` : ''}，请修复或删除该 JSON 文件`
  }
  if (isFunctionScript(record)) {
    return `函数脚本 · ${record.commands.length} 条命令 · 可被其它脚本调用或直接启动测试`
  }
  return `${record.commands.length} 条命令 · 循环 ${record.settings.loopCount === 0 ? '无限' : record.settings.loopCount} 次`
}

function brokenNoticeKey(record) {
  return `${record.updatedAt || 0}:${record.brokenError || ''}`
}

function notifyBrokenRecord(record, force = false) {
  if (!record || !record.broken) return
  const key = brokenNoticeKey(record)
  if (!force && brokenNoticeKeys.get(record.id) === key) return
  brokenNoticeKeys.set(record.id, key)
  message.error({
    content: `脚本文件已损坏：${record.name || record.id}`,
    key: `script-file-broken-${record.id}`,
    duration: 5,
  })
}

function clearBrokenNotice(id) {
  brokenNoticeKeys.delete(id)
}

// 统计其它脚本中对该脚本的引用（调用函数脚本、查询脚本是否存在等 ScriptId 参数）。
function countScriptReferences(targetId) {
  if (!targetId) return 0
  let count = 0
  const visitParams = (params) => {
    if (!params || typeof params !== 'object') return
    for (const [key, value] of Object.entries(params)) {
      if (key.endsWith('ScriptId') && value === targetId) count += 1
    }
  }
  const visitCommands = (list) => {
    if (!Array.isArray(list)) return
    for (const command of list) {
      if (!command || typeof command !== 'object') continue
      visitParams(command.params)
      for (const field of ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']) {
        visitCommands(command[field])
      }
      if (Array.isArray(command.cases)) {
        for (const branch of command.cases) visitCommands(branch?.commands)
      }
    }
  }
  for (const record of records.value) {
    if (record.id === targetId) continue
    visitCommands(record.commands)
  }
  return count
}
const running = computed(() => !!scriptRunning.value)
const selectedSaving = computed(() => !!selectedKey.value && savingKeys.has(selectedKey.value))
const editingDisabled = computed(() => running.value || selectedSaving.value || selectedBroken.value)
const commandViewMode = computed(() => settingsInfo.settings?.commandViewMode || 'normal')
const canStart = computed(() => !!selected.value?.commands.length && !selectedBroken.value && !running.value)
const importDisabled = computed(() => running.value || selectedSaving.value || ioBusy.value)
const exportDisabled = computed(() => !exportableRecords.value.length || ioBusy.value)
const exportAllChecked = computed(
  () => exportableRecords.value.length > 0 && exportDialog.selectedIds.length === exportableRecords.value.length
)
const exportIndeterminate = computed(
  () => exportDialog.selectedIds.length > 0 && exportDialog.selectedIds.length < exportableRecords.value.length
)
const canUndo = computed(() => !!selected.value && !editingDisabled.value && undoStack.value.length > 0)
const canRedo = computed(() => !!selected.value && !editingDisabled.value && redoStack.value.length > 0)

// ── 命令多选与批量操作 ──────────────────────────────────────
const activeSelectedCommandIds = computed(() => {
  const all = new Set(collectAllCommandIds(selected.value?.commands || []))
  const active = new Set()
  for (const id of selectedCommandIds.value) {
    if (all.has(id)) active.add(id)
  }
  return active
})
const selectedCommandCount = computed(() => activeSelectedCommandIds.value.size)
const topSelectedCommands = computed(() => topMostSelectedCommands(
  selected.value?.commands || [],
  activeSelectedCommandIds.value
))
const canOperateCommands = computed(() => !!selected.value && !editingDisabled.value && selectedCommandCount.value > 0)
const canDisableSelectedCommands = computed(() => canOperateCommands.value
  && topSelectedCommands.value.some((command) => command.disabled !== true))
const canEnableSelectedCommands = computed(() => canOperateCommands.value
  && topSelectedCommands.value.some((command) => command.disabled === true))

function clearCommandSelection() {
  selectedCommandIds.value = new Set()
  selectionAnchorId = ''
}

function onCommandSelect(payload) {
  if (!selected.value) return
  const id = payload?.id
  if (!id) return
  // Shift 连选以当前可见（未折叠）命令顺序为准，跨嵌套块连续选择。
  const order = visibleCommandIds(selected.value.commands || [], collapsedBlocks.value)
  const index = order.indexOf(id)
  if (index < 0) return
  const next = new Set(activeSelectedCommandIds.value)
  if (payload.shiftKey && selectionAnchorId && order.includes(selectionAnchorId)) {
    const anchorIndex = order.indexOf(selectionAnchorId)
    const start = Math.min(anchorIndex, index)
    const end = Math.max(anchorIndex, index)
    if (!payload.toggleKey) next.clear()
    for (let i = start; i <= end; i++) next.add(order[i])
  } else if (payload.toggleKey) {
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selectionAnchorId = id
  } else if (next.has(id)) {
    // 无修饰键时再次点击已选中的命令：取消它的选中状态（其余已选中命令保留）。
    next.delete(id)
    selectionAnchorId = ''
  } else {
    next.clear()
    next.add(id)
    selectionAnchorId = id
  }
  if (payload.shiftKey && !selectionAnchorId) selectionAnchorId = id
  selectedCommandIds.value = next
}

function onToggleCollapse(key) {
  if (!key) return
  const next = new Set(collapsedBlocks.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedBlocks.value = next
  // 折叠后不可见的命令不再保留选中，避免对隐藏命令执行操作。
  const visible = new Set(visibleCommandIds(selected.value?.commands || [], next))
  const nextSelected = new Set([...selectedCommandIds.value].filter((id) => visible.has(id)))
  if (nextSelected.size !== selectedCommandIds.value.size) selectedCommandIds.value = nextSelected
  if (selectionAnchorId && !visible.has(selectionAnchorId)) selectionAnchorId = ''
}

function copySelectedCommands() {
  if (!canOperateCommands.value) return
  const clones = topSelectedCommands.value.map((command) => cloneCommandTreeWithNewIds(command))
  if (!clones.length) return
  copiedCommands.value = clones
  message.success({
    content: clones.length === 1
      ? '已复制 1 条命令，可在插入菜单中粘贴'
      : `已复制 ${clones.length} 条命令，可在插入菜单中粘贴`,
    key: 'command-copied',
    duration: 2,
  })
}

function onCommandOpsMenuClick({ key }) {
  if (key === 'copy') copySelectedCommands()
  else if (key === 'disable') setSelectedCommandsDisabled(true)
  else if (key === 'enable') setSelectedCommandsDisabled(false)
  else if (key === 'delete') deleteSelectedCommands()
}

async function setSelectedCommandsDisabled(disabled) {
  if (!canOperateCommands.value) return
  const ids = new Set(activeSelectedCommandIds.value)
  const count = ids.size
  if (disabled && !canDisableSelectedCommands.value) return
  if (!disabled && !canEnableSelectedCommands.value) return
  await mutateSelected((record) => {
    setCommandsDisabled(record.commands, ids, disabled)
  })
  message.success(disabled ? `已禁用 ${count} 条命令` : `已启用 ${count} 条命令`)
}

async function deleteSelectedCommands() {
  if (!canOperateCommands.value) return
  const ids = new Set(activeSelectedCommandIds.value)
  let removedCount = 0
  await mutateSelected((record) => {
    const removed = removeCommandsByIds(record.commands, ids)
    for (const command of removed) removedCount += countCommandsTree([command])
  })
  clearCommandSelection()
  if (removedCount) message.success(`已删除 ${removedCount} 条命令，可撤回（Ctrl+Z）`)
}
const existingNamesForSelected = computed(() => {
  if (!selected.value) return []
  return records.value
    .filter((record) => record.id !== selected.value.id)
    .map((record) => record.name)
})
function cascaderPopupContainer() {
  return document.body
}

async function openInsertCascader(payload) {
  if (editingDisabled.value || !payload?.anchor) return
  insertContext.value = {
    commands: payload.commands,
    index: payload.index,
    availableVariables: payload.availableVariables || [],
  }
  const rect = payload.anchor.getBoundingClientRect()
  insertAnchorStyle.top = `${Math.max(0, rect.top - 5)}px`
  insertAnchorStyle.left = `${rect.left}px`
  insertAnchorStyle.width = `${Math.max(200, rect.width)}px`
  insertCascaderValue.value = []
  insertCascaderOpen.value = true
  await nextTick()
  cascaderRef.value?.focus()
}

function onInsertCascaderVisibleChange(open) {
  if (!open) closeInsertCascader()
}

function closeInsertCascader() {
  if (!insertCascaderOpen.value && !insertContext.value) return
  insertCascaderOpen.value = false
  insertCascaderValue.value = []
  insertContext.value = null
}

function onCommandCopy(command) {
  copiedCommands.value = [cloneCommandTreeWithNewIds(command)]
  message.success({
    content: '已复制命令，可在插入菜单中粘贴',
    key: 'command-copied',
    duration: 2,
  })
}

async function pasteCopiedCommand() {
  const context = insertContext.value
  if (!context || !copiedCommands.value.length || !selected.value || editingDisabled.value) return
  const commands = Array.isArray(context.commands) ? context.commands : selected.value.commands
  const index = Math.max(0, Math.min(context.index, commands.length))
  const clones = copiedCommands.value.map((command) => cloneCommandTreeWithNewIds(command))
  closeInsertCascader()
  await mutateSelected(() => {
    commands.splice(index, 0, ...clones)
  })
  message.success({
    content: clones.length > 1 ? `已粘贴 ${clones.length} 条命令` : '已粘贴命令',
    key: 'command-pasted',
    duration: 2,
  })
}

// 视图切换只改渲染形态，不触碰脚本数据；脚本运行中同样允许切换。
async function onCommandViewModeChange(mode) {
  if (mode !== 'compact' && mode !== 'normal') return
  closeInsertCascader()
  try {
    const result = await window.easykm.setCommandViewMode(mode)
    if (!result?.ok) throw new Error(result?.error || '切换视图失败')
    fitWindowToContent()
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function loadRecords() {
  loading.value = true
  try {
    const result = await window.easykm.listCustomScripts()
    if (!result?.ok) throw new Error(result?.error || '读取脚本失败')
    records.value = result.scripts || []
    sortRecords(records.value)
    if (selectedKey.value && !records.value.some((record) => recordKey(record) === selectedKey.value)) {
      selectedKey.value = ''
    }
    for (const record of records.value) {
      if (record.broken) notifyBrokenRecord(record)
      else clearBrokenNotice(record.id)
    }
    resetHistory()
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    loading.value = false
  }
}

// 主进程检测到脚本目录 JSON 被外部修改/删除/损坏后推送变更，局部刷新列表与当前脚本。
function applyExternalChanges(payload) {
  const changes = Array.isArray(payload?.changes) ? payload.changes : []
  if (!changes.length) return
  let selectedTouched = false
  for (const change of changes) {
    const id = typeof change?.id === 'string' ? change.id : ''
    if (!id) continue
    if (change.type === 'removed') {
      clearBrokenNotice(id)
      if (records.value.some((record) => record.id === id)) {
        records.value = records.value.filter((record) => record.id !== id)
      }
      if (selectedKey.value === id) {
        selectedKey.value = ''
        clearCommandSelection()
        resetHistory()
        saveStatus.value = ''
        selectScript(null)
      }
      continue
    }
    const record = change.record
    if (!record || record.id !== id) continue
    const index = records.value.findIndex((item) => item.id === id)
    const existing = index >= 0 ? records.value[index] : null
    const nextRecord = { ...record }
    // 文件被改坏后无法再从 JSON 读到原脚本名，保存界面已显示的名称避免列表退化成 ID。
    if (nextRecord.broken && existing && !existing.broken && existing.name && existing.name !== existing.id) {
      nextRecord.name = existing.name
    }
    if (index < 0) records.value.push(nextRecord)
    else records.value.splice(index, 1, nextRecord)
    sortRecords(records.value)
    if (nextRecord.broken) {
      notifyBrokenRecord(nextRecord)
    } else {
      clearBrokenNotice(id)
    }
    if (selectedKey.value === id) selectedTouched = true
  }
  if (selectedTouched) {
    // 磁盘内容已变化：清空命令选中与撤销历史，界面直接显示最新命令。
    clearCommandSelection()
    resetHistory()
    saveStatus.value = ''
  }
  if (selectedKey.value && !records.value.some((record) => recordKey(record) === selectedKey.value)) {
    selectedKey.value = ''
    selectScript(null)
  }
}

async function chooseRecord(record) {
  if (running.value) return
  if (record?.broken) {
    notifyBrokenRecord(record, true)
    return
  }
  const key = recordKey(record)
  if (selectedKey.value === key) {
    await clearSelection()
    return
  }
  try {
    const result = await selectScript({ type: 'custom', id: record.id })
    if (!result || result.ok === false) throw new Error(result?.error || '选择脚本失败')
    selectedKey.value = key
    saveStatus.value = ''
    clearError()
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function clearSelection() {
  selectedKey.value = ''
  saveStatus.value = ''
  await selectScript(null)
}

// ── 脚本导入 / 导出 ────────────────────────────────
function canImportNow() {
  if (running.value) {
    message.warning('脚本运行中，暂不能导入脚本')
    return false
  }
  if (recordOpen.value) {
    message.warning('录制设置期间，暂不能导入脚本')
    return false
  }
  return true
}

async function waitForPendingSaves() {
  const pending = [...saveQueues.values()]
  if (pending.length) await Promise.allSettled(pending)
}

function importDoneMessage(result) {
  let text = `已导入 ${Number(result?.imported) || 0} 个脚本`
  if (result?.overwritten) text += `，覆盖 ${result.overwritten} 个`
  if (result?.renamed) text += `，重命名 ${result.renamed} 个`
  return text
}

function conflictReasonText(item) {
  if (item?.sameId && item?.sameName) {
    return `本地已有同 ID 脚本「${item.existingName}」，且存在同名脚本`
  }
  if (item?.sameId) {
    return item.existingName && item.existingName !== item.name
      ? `本地已有同 ID 脚本（当前名「${item.existingName}」）`
      : '本地已有同 ID 脚本'
  }
  return '本地已有同名脚本'
}

async function processImportResult(result) {
  if (!result || result.canceled) return
  if (!result.ok) {
    message.error(result.error || '导入失败')
    return
  }
  if (result.pending) {
    importConflict.visible = true
    importConflict.importId = result.importId
    importConflict.conflicts = Array.isArray(result.conflicts) ? result.conflicts : []
    importConflict.busy = ''
    return
  }
  message.success(importDoneMessage(result))
  await loadRecords()
}

async function pickImportScripts() {
  if (!canImportNow() || ioBusy.value || importConflict.visible) return
  ioBusy.value = true
  try {
    await waitForPendingSaves()
    const result = await window.easykm.pickImportScripts()
    await processImportResult(result)
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    ioBusy.value = false
  }
}

async function importScriptPaths(paths) {
  if (!Array.isArray(paths) || !paths.length) return
  if (!canImportNow() || ioBusy.value || importConflict.visible) return
  ioBusy.value = true
  try {
    await waitForPendingSaves()
    const result = await window.easykm.importScriptPaths(paths)
    await processImportResult(result)
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    ioBusy.value = false
  }
}

function openExportDialog() {
  if (!exportableRecords.value.length || ioBusy.value) return
  const current = selected.value
  exportDialog.selectedIds = current && !current.broken ? [current.id] : []
  exportDialog.busy = false
  exportDialog.visible = true
}

function closeExportDialog() {
  if (exportDialog.busy) return
  exportDialog.visible = false
}

function toggleExportItem(id, checked) {
  if (exportDialog.busy) return
  const target = records.value.find((record) => record.id === id)
  if (!target || target.broken) return
  const ids = exportDialog.selectedIds
  const exists = ids.includes(id)
  if (checked && !exists) exportDialog.selectedIds = [...ids, id]
  else if (!checked && exists) exportDialog.selectedIds = ids.filter((item) => item !== id)
}

function toggleExportAll(checked) {
  if (exportDialog.busy) return
  exportDialog.selectedIds = checked ? exportableRecords.value.map((record) => record.id) : []
}

async function confirmExportSelection() {
  if (exportDialog.busy || ioBusy.value) return
  const ids = exportableRecords.value
    .filter((record) => exportDialog.selectedIds.includes(record.id))
    .map((record) => record.id)
  if (!ids.length) {
    message.warning('请选择要导出的脚本')
    return
  }
  exportDialog.busy = true
  ioBusy.value = true
  try {
    await waitForPendingSaves()
    const result = await window.easykm.exportScripts(ids)
    if (!result?.ok) throw new Error(result?.error || '导出脚本失败')
    if (!result.canceled) {
      message.success(ids.length === 1
        ? `已导出脚本「${result.name}」`
        : `已导出 ${Number(result.count) || ids.length} 个脚本`)
      exportDialog.visible = false
    }
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    exportDialog.busy = false
    ioBusy.value = false
  }
}

async function resolveImportConflict(decision) {
  if (importConflict.busy) return
  if (decision === 'cancel') {
    // 保留冲突列表内容到下次打开，避免关闭动画期间弹窗突然缩成空内容。
    importConflict.visible = false
    return
  }
  importConflict.busy = decision
  try {
    const result = await window.easykm.commitScriptImport(importConflict.importId, decision)
    if (!result?.ok) {
      message.error(result?.error || '导入失败')
    } else if (!result.canceled) {
      message.success(importDoneMessage(result))
      await loadRecords()
    }
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    importConflict.busy = ''
    importConflict.visible = false
  }
}

function hasDraggedFiles(event) {
  const types = event.dataTransfer?.types
  return !!types && Array.from(types).includes('Files')
}

function resetScriptDrag() {
  dragDepth = 0
  dragOver.value = false
}

function onScriptDragEnter(event) {
  if (!hasDraggedFiles(event)) return
  event.preventDefault()
  dragDepth += 1
  dragOver.value = true
}

function onScriptDragOver(event) {
  if (!hasDraggedFiles(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onScriptDragLeave(event) {
  if (!hasDraggedFiles(event)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragOver.value = false
}

function onWindowFileDragOver(event) {
  if (hasDraggedFiles(event)) event.preventDefault()
}

function onWindowFileDrop(event) {
  if (!hasDraggedFiles(event)) return
  event.preventDefault()
  resetScriptDrag()
}

async function onScriptDrop(event) {
  const files = Array.from(event.dataTransfer?.files || [])
  if (!hasDraggedFiles(event) && !files.length) return
  event.preventDefault()
  resetScriptDrag()
  if (!files.length) return
  if (!canImportNow() || ioBusy.value || importConflict.visible) return
  const paths = []
  for (const file of files) {
    try {
      const filePath = window.easykm.getPathForFile(file)
      if (filePath) paths.push(filePath)
    } catch (_) {
      // 无法解析路径的文件直接忽略，最终统一提示。
    }
  }
  if (!paths.length) {
    message.error('无法读取拖入的文件路径')
    return
  }
  const accepted = paths.filter((filePath) => /\.(json|zip)$/i.test(filePath))
  if (!accepted.length) {
    message.warning('仅支持导入 .json 脚本文件或 .zip 备份文件')
    return
  }
  if (accepted.length < paths.length) {
    message.warning('已忽略不支持的文件，仅导入 .json 与 .zip')
  }
  await importScriptPaths(accepted)
}

function markChanged(record) {
  record.updatedAt = Math.max(Date.now(), Number(record.updatedAt || 0) + 1)
  sortRecords(records.value)
}

async function persistRecord(record) {
  const key = recordKey(record)
  const snapshot = JSON.parse(JSON.stringify(record))
  const previous = saveQueues.get(key) || Promise.resolve()
  const task = previous.catch(() => {}).then(async () => {
    savingKeys.add(key)
    try {
      const result = await window.easykm.updateCustomScript(snapshot.id, {
        name: snapshot.name,
        settings: snapshot.settings,
        commands: snapshot.commands,
      })
      if (!result?.ok) throw new Error(result?.error || '保存失败')
      upsertRecord(records.value, result.script)
      if (selectedKey.value === key) saveStatus.value = '已自动保存'
      return result.script
    } catch (err) {
      if (selectedKey.value === key) saveStatus.value = '保存失败，请重试'
      throw err
    } finally {
      savingKeys.delete(key)
    }
  })
  saveQueues.set(key, task)
  return task
}

async function mutateSelected(mutator) {
  if (!selected.value || editingDisabled.value) return
  mutator(selected.value)
  recordHistoryIfChanged(selected.value)
  markChanged(selected.value)
  if (selectedKey.value) saveStatus.value = '保存中…'
  try {
    await persistRecord(selected.value)
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function applyHistorySnapshot(target) {
  restoringHistory = true
  clearCommandSelection()
  try {
    await mutateSelected((record) => {
      record.commands = JSON.parse(target)
    })
  } finally {
    restoringHistory = false
  }
}

async function undo() {
  if (historyApplying || !selected.value || editingDisabled.value || !undoStack.value.length) return
  historyApplying = true
  try {
    const current = snapshotCommands(selected.value)
    const target = undoStack.value[undoStack.value.length - 1]
    undoStack.value.pop()
    redoStack.value.push(current)
    lastCommandsSnapshot.value = target
    await applyHistorySnapshot(target)
  } finally {
    historyApplying = false
  }
}

async function redo() {
  if (historyApplying || !selected.value || editingDisabled.value || !redoStack.value.length) return
  historyApplying = true
  try {
    const current = snapshotCommands(selected.value)
    const target = redoStack.value[redoStack.value.length - 1]
    redoStack.value.pop()
    undoStack.value.push(current)
    lastCommandsSnapshot.value = target
    await applyHistorySnapshot(target)
  } finally {
    historyApplying = false
  }
}

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

function onHistoryKeydown(event) {
  if (!selected.value || editingDisabled.value) return
  if (commandOpen.value || settingsOpen.value || createOpen.value || recordOpen.value || insertCascaderOpen.value) return
  if (isEditableTarget(event.target)) return
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  if (String(event.key || '').toLowerCase() !== 'z') return
  event.preventDefault()
  if (event.shiftKey) redo()
  else undo()
}

async function createScript(name) {
  try {
    const result = await window.easykm.createCustomScript(name)
    if (!result?.ok) throw new Error(result?.error || '创建脚本失败')
    upsertRecord(records.value, result.script)
    createOpen.value = false
    await chooseRecord(result.script)
    message.success('脚本已创建')
  } catch (err) {
    // 重名或校验失败时保留弹窗，便于直接修改。
    message.error(err.message || String(err))
  }
}

function openRecordModal() {
  recordOpen.value = true
}

function openColorPicker() {
  window.easykm.openColorPicker()
}

async function handleRecordStart(payload) {
  const name = typeof payload === 'string' ? payload : payload?.name
  const mode = typeof payload === 'string' ? 'all' : payload?.mode
  const delayMs = typeof payload === 'string' ? 3000 : payload?.delayMs
  try {
    const result = await window.easykm.prepareRecording(name, mode, delayMs)
    if (!result || result.ok === false) throw new Error(result?.error || '开始录制失败')
    if (result.started) recordOpen.value = false
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function stopRecording() {
  try {
    const result = await window.easykm.stopRecording()
    if (!result || result.ok === false) throw new Error(result?.error || '停止录制失败')
  } catch (err) {
    message.error(err.message || String(err))
  }
}

const recordingChoice = ref({ open: false, name: '', commands: [], clipboardCommands: [] })

async function handleRecordingFinished(payload) {
  recordOpen.value = false
  if (!payload) return
  if (payload.needsChoice) {
    recordingChoice.value = {
      open: true,
      name: payload.name || '',
      commands: Array.isArray(payload.commands) ? payload.commands : [],
      clipboardCommands: Array.isArray(payload.clipboardCommands) ? payload.clipboardCommands : [],
    }
    return
  }
  if (payload.created && payload.script) {
    await loadRecords()
    selectedKey.value = recordKey(payload.script)
    saveStatus.value = '已自动保存'
    message.success('录制完成，脚本已生成')
    return
  }
  if (payload.reason === 'empty') {
    message.warning('未录制到操作，未生成脚本')
    return
  }
  if (payload.reason === 'cancelled') {
    message.info('已取消录制')
    return
  }
  if (payload.error) message.error(payload.error)
}

async function handleRecordingCreate() {
  const choice = recordingChoice.value
  recordingChoice.value = { open: false, name: '', commands: [], clipboardCommands: [] }
  if (!choice.commands.length) return
  try {
    // 录制命令保存在响应式 ref 中，直接经 IPC 传递会因 Vue Proxy 无法结构化克隆而报错，必须转为普通对象。
    const commands = JSON.parse(JSON.stringify(choice.commands))
    const ret = await window.easykm.createRecordedScript({ name: choice.name, commands })
    if (ret?.ok) return
    message.error(ret?.error || '生成录制脚本失败')
  } catch (err) {
    message.error(err.message || String(err))
  }
}

function handleRecordingClipboard() {
  const choice = recordingChoice.value
  recordingChoice.value = { open: false, name: '', commands: [], clipboardCommands: [] }
  const clones = choice.clipboardCommands.map((command) => cloneCommandTreeWithNewIds(command))
  if (!clones.length) {
    message.warning('没有可粘贴的鼠键操作命令')
    return
  }
  copiedCommands.value = clones
  message.success({
    content: `已保存 ${clones.length} 条录制命令到命令剪贴板，可在任意脚本插入点粘贴（只含实际鼠键操作，不含全局设置）`,
    key: 'recording-copied',
    duration: 4,
  })
}

// 「使用AI」提示词弹窗：由主进程生成当前应用状态与 Skill 路径说明。
const aiPromptOpen = ref(false)
const aiPromptText = ref('')

async function openAiPrompt() {
  try {
    const ret = await window.easykm.getAiPrompt()
    if (!ret?.ok) throw new Error(ret?.error || '获取提示词失败')
    aiPromptText.value = ret.prompt || ''
    aiPromptOpen.value = true
  } catch (err) {
    message.error(err.message || String(err))
  }
}

// 删除确认弹框同一时间只保留一个：重复触发时先销毁旧弹框再打开新的。
let deleteConfirmModal = null

async function removeSelected() {
  const record = selected.value
  // 损坏的脚本也允许删除（不能编辑但可移除坏文件）。
  if (!record || running.value || selectedSaving.value) return
  if (deleteConfirmModal) {
    const previous = deleteConfirmModal
    deleteConfirmModal = null
    try { previous.destroy() } catch (_) { /* 已关闭的实例忽略 */ }
  }
  const modal = Modal.confirm({
    title: `删除脚本“${record.name}”？`,
    content: (() => {
      const references = countScriptReferences(record.id)
      if (!references) return '删除后无法恢复。'
      return `删除后无法恢复。当前有 ${references} 处调用或查询引用了该脚本，删除后这些命令会报错（脚本不存在）或返回不存在。`
    })(),
    okText: '删除',
    okButtonProps: { danger: true },
    cancelText: '取消',
    afterClose: () => {
      if (deleteConfirmModal === modal) deleteConfirmModal = null
    },
    onOk: async () => {
      try {
        const key = recordKey(record)
        const queued = saveQueues.get(key)
        if (queued) await queued.catch(() => {})
        const result = await window.easykm.removeCustomScript(record.id)
        if (!result?.ok) throw new Error(result?.error || '删除失败')
        records.value = records.value.filter((item) => recordKey(item) !== key)
        if (selectedKey.value === key) await clearSelection()
        message.success('脚本已删除')
      } catch (err) {
        message.error(err.message || String(err))
        throw err
      }
    },
  })
  deleteConfirmModal = modal
}

function notifyDirectInsert(definition, type) {
  const label = definition?.label || type
  if (definition?.hint) {
    message.info({
      content: `已插入「${label}」：${definition.hint}`,
      key: 'command-inserted',
      duration: 5,
    })
  } else {
    message.success({
      content: `已插入「${label}」`,
      key: 'command-inserted',
      duration: 2,
    })
  }
}

async function insertCommand(path) {
  if (!Array.isArray(path) || path.length !== 2) return
  const context = insertContext.value
  if (!context || !selected.value || editingDisabled.value) return
  const type = path[1]
  const definition = getCommandDefinition(type)
  const command = { id: commandId(), type, params: defaultParams(type) }
  if (type === 'if') ensureNestedBlock(command, 'thenCommands')
  if (type === 'ifElse') {
    ensureNestedBlock(command, 'thenCommands')
    ensureNestedBlock(command, 'elseCommands')
  }
  if (type === 'while' || type === 'for') ensureNestedBlock(command, 'bodyCommands')
  if (type === 'switch') ensureSwitchBranches(command)
  const commands = Array.isArray(context.commands) ? context.commands : selected.value.commands
  const index = Math.max(0, Math.min(context.index, commands.length))
  // 无参数命令直接插入，不再弹参数弹窗；命令自带的 hint 用轻提示展示，
  // 同时命令列表的摘要 hover 仍可随时查看。
  const hasInputFields = (definition?.fields || []).some((field) => field.type !== 'warning')
  if (!hasInputFields) {
    closeInsertCascader()
    await mutateSelected(() => {
      commands.splice(index, 0, command)
    })
    notifyDirectInsert(definition, type)
    return
  }
  newCommandTarget.value = { commands, index }
  modalAvailableVariables.value = context.availableVariables || []
  closeInsertCascader()
  editingCommand.value = command
  editingExisting.value = false
  commandOpen.value = true
}

function closeCommandModal() {
  commandOpen.value = false
}

async function saveNewCommand(command) {
  closeCommandModal()
  const record = selected.value
  if (!record || editingDisabled.value) return
  const target = newCommandTarget.value
  const commands = target?.commands && Array.isArray(target.commands) ? target.commands : record.commands
  const index = Math.max(0, Math.min(target?.index ?? commands.length, commands.length))
  await mutateSelected(() => {
    commands.splice(index, 0, command)
  })
  newCommandTarget.value = null
}

function editCommandFromList(payload) {
  if (editingDisabled.value) return
  editingCommand.value = JSON.parse(JSON.stringify(payload.command))
  if (payload.command.type === 'if') ensureNestedBlock(editingCommand.value, 'thenCommands')
  if (payload.command.type === 'ifElse') {
    ensureNestedBlock(editingCommand.value, 'thenCommands')
    ensureNestedBlock(editingCommand.value, 'elseCommands')
  }
  if (payload.command.type === 'while' || payload.command.type === 'for') ensureNestedBlock(editingCommand.value, 'bodyCommands')
  if (payload.command.type === 'switch') ensureSwitchBranches(editingCommand.value)
  editContext.value = { commands: payload.commands, index: payload.index }
  modalAvailableVariables.value = payload.availableVariables || []
  editingExisting.value = true
  commandOpen.value = true
}

async function saveExistingCommand(command) {
  closeCommandModal()
  const context = editContext.value
  await mutateSelected((record) => {
    if (context?.commands && Array.isArray(context.commands)) {
      const index = context.commands.findIndex((item) => item.id === command.id)
      if (index >= 0) context.commands.splice(index, 1, command)
      else if (context.index >= 0 && context.index < context.commands.length) {
        context.commands.splice(context.index, 1, command)
      } else context.commands.push(command)
    } else {
      replaceCommandInList(record.commands, command)
    }
  })
  editContext.value = null
}

function persistStructure() {
  mutateSelected(() => {})
}

function openSettings() {
  if (!selected.value || editingDisabled.value) return
  settingsOpen.value = true
}

async function saveSettings(patch) {
  settingsOpen.value = false
  await mutateSelected((record) => {
    record.name = patch.name
    record.settings = patch.settings
  })
}

// 命令区可用高度 = Electron 视口高度 - 页面上下面包屑/间隙 - 编辑区其它元素。
// 各元素高度从实际 DOM 读取，窗口最大化或内容高度变化后重新计算。
async function updateCommandScrollMaxHeight() {
  await nextTick()
  const panel = editorPanelRef.value
  if (!panel) return

  const root = rootRef.value
  const rootGap = root ? cssNumber(getComputedStyle(root).rowGap) : 0
  let occupied = window.innerHeight

  if (root) {
    occupied -= verticalBoxSize(root)
    occupied -= outerHeight(breadcrumbRef.value)
    occupied -= rootGap
  }

  occupied -= verticalBoxSize(panel)
  occupied -= outerHeight(emptyAlertRef.value)
  occupied -= outerHeight(headingRef.value)
  occupied -= outerHeight(toolbarRef.value)

  commandScrollMaxHeight.value = Math.max(180, Math.floor(occupied))
}

watch(selectedKey, () => {
  closeInsertCascader()
  clearCommandSelection()
  collapsedBlocks.value = new Set()
})

watch(
  () => records.value.map((record) => record.id),
  (ids) => {
    const valid = new Set(exportableRecords.value.map((record) => record.id))
    exportDialog.selectedIds = exportDialog.selectedIds.filter((id) => valid.has(id))
  }
)

watch(editingDisabled, (disabled) => {
  if (disabled) closeInsertCascader()
})

// 运行中的限制提示用常驻 Message，不占页面布局；运行结束后立即移除。
const RUNNING_MESSAGE_KEY = 'custom-script-running'
watch(running, (value) => {
  if (value) {
    message.loading({
      content: '脚本运行中，暂不能新增、删除、编辑或调整脚本。',
      key: RUNNING_MESSAGE_KEY,
      duration: 0,
    })
  } else {
    message.destroy(RUNNING_MESSAGE_KEY)
  }
}, { immediate: true })

watch([running, () => selected.value?.commands.length, () => !!selected.value], () => {
  updateCommandScrollMaxHeight()
})

function onWindowResize() {
  closeInsertCascader()
  updateCommandScrollMaxHeight()
}

watch(recordOpen, async (open) => {
  try {
    await window.easykm.setRecordingModalActive(open)
  } catch (err) {
    message.error(err.message || String(err))
  }
})

// 在组件 setup 阶段就监听，避免托盘跳转后 onMounted 仍在异步加载脚本列表时丢事件。
window.addEventListener('easykm:open-record-modal', openRecordModal)

watch(selectedKey, () => resetHistory(), { flush: 'sync' })

onMounted(async () => {
  clearError()
  // 命令摘要按当前脚本列表把 scriptId 显示为最新脚本名（重命名后无需刷新已保存的缓存名）。
  setScriptNameLookup((id) => records.value.find((record) => record.id === id)?.name || '')
  await loadRecords()
  window.addEventListener('keydown', onHistoryKeydown)
  // 自定义脚本页采用固定视口布局，不再按内容高度调整窗口。
  try {
    const result = await window.easykm.resizeWindow(1040, 620)
    if (!result?.ok) throw new Error(result?.error || '调整窗口尺寸失败')
  } catch (err) {
    message.error(err.message || String(err))
  }
  unsubRecordingHotkey = window.easykm.onRecordingStartHotkey(() => {
    if (recordOpen.value) recordModalRef.value?.beginCountdown()
  })
  unsubRecordingStarted = window.easykm.onRecordingStarted(() => {
    recordOpen.value = false
  })
  unsubRecordingFinished = window.easykm.onRecordingFinished(handleRecordingFinished)
  // 设置窗口更改脚本存放目录后脚本文件已迁移，重新读取当前目录列表。
  unsubScriptsDirChanged = window.easykm.onScriptsDirChanged(() => {
    loadRecords()
  })
  // 本地 CLI / 控制接口新增、修改、删除脚本或切换选中项后同步到界面。
  unsubScriptsChanged = window.easykm.onScriptsChanged(() => {
    loadRecords()
  })
  // 脚本目录 JSON 被外部手动修改/删除/改坏后实时刷新当前界面。
  unsubScriptsExternalChanged = window.easykm.onScriptsExternalChanged((payload) => {
    applyExternalChanges(payload)
  })
  unsubSelectionChanged = window.easykm.onSelectionChanged((payload) => {
    const next = payload && payload.selected
    const nextKey = next && typeof next === 'object' && next.type === 'custom' ? next.id : ''
    if (nextKey) loadRecords().finally(() => { selectedKey.value = nextKey })
    else selectedKey.value = ''
  })
  window.addEventListener('resize', onWindowResize)
  window.addEventListener('dragover', onWindowFileDragOver)
  window.addEventListener('drop', onWindowFileDrop)
  window.addEventListener('dragend', resetScriptDrag)
  await updateCommandScrollMaxHeight()
})

onUnmounted(() => {
  setScriptNameLookup(null)
  if (unsubRecordingHotkey) unsubRecordingHotkey()
  if (unsubRecordingStarted) unsubRecordingStarted()
  if (unsubRecordingFinished) unsubRecordingFinished()
  if (unsubScriptsDirChanged) unsubScriptsDirChanged()
  if (unsubScriptsChanged) unsubScriptsChanged()
  if (unsubScriptsExternalChanged) unsubScriptsExternalChanged()
  if (unsubSelectionChanged) unsubSelectionChanged()
  window.easykm.setRecordingModalActive(false).catch(() => {})
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('dragover', onWindowFileDragOver)
  window.removeEventListener('drop', onWindowFileDrop)
  window.removeEventListener('dragend', resetScriptDrag)
  window.removeEventListener('keydown', onHistoryKeydown)
  window.removeEventListener('easykm:open-record-modal', openRecordModal)
  message.destroy(RUNNING_MESSAGE_KEY)
  // 与连点页一致：离开时只清空选中，不停止后台脚本。
  selectScript(null)
})
</script>

<template>
  <div
    ref="rootRef"
    class="custom-page"
    :style="{ '--command-scroll-max-height': `${commandScrollMaxHeight}px` }"
  >
    <div ref="breadcrumbRef">
      <a-breadcrumb>
        <a-breadcrumb-item><router-link to="/" @click="clearError">EasyKM</router-link></a-breadcrumb-item>
        <a-breadcrumb-item>自定义脚本</a-breadcrumb-item>
      </a-breadcrumb>
    </div>

    <div class="workspace">
      <aside
        class="script-sidebar"
        :class="{ 'drag-over': dragOver }"
        @dragenter="onScriptDragEnter"
        @dragover="onScriptDragOver"
        @dragleave="onScriptDragLeave"
        @drop="onScriptDrop"
      >
        <div class="sidebar-heading">
          <span>脚本列表</span>
          <a-button-group>
            <a-button type="primary" size="small" :disabled="running" @click="createOpen = true"><AppIcon name="plus" />新增</a-button>
            <a-button size="small" :disabled="running" @click="openRecordModal"><AppIcon name="record" />录制</a-button>
          </a-button-group>
        </div>
        <div class="script-scroll">
          <a-spin :spinning="loading">
            <a-list size="small" :data-source="records" :locale="{ emptyText: '暂无脚本' }">
            <template #renderItem="{ item }">
              <a-list-item
                class="script-list-item"
                :class="{ active: recordKey(item) === selectedKey, broken: item.broken }"
                :disabled="running"
                @click="chooseRecord(item)"
              >
                <a-tooltip
                  :title="scriptTooltip(item)"
                  placement="right"
                >
                  <div class="script-name">
                    <span class="name-text" :class="{ 'is-function': isFunctionScript(item), 'is-broken': item.broken }">{{ item.name }}</span>
                    <span v-if="item.broken" class="broken-badge">已损坏</span>
                  </div>
                </a-tooltip>
              </a-list-item>
              </template>
            </a-list>
          </a-spin>
        </div>
        <div v-if="dragOver" class="script-drop-overlay">
          <div class="script-drop-text">
            释放以导入脚本<br>
            <span>支持 .json 脚本与 .zip 备份</span>
          </div>
        </div>
      </aside>

      <section ref="editorPanelRef" class="editor-panel">
        <template v-if="selected">
          <div ref="headingRef" class="editor-heading">
            <div>
              <div class="editor-title">
                <span>{{ selected.name }}</span>
                <span v-if="selectedBroken" class="broken-badge">已损坏</span>
              </div>
              <div class="editor-subtitle">
                <template v-if="selectedBroken">脚本文件已损坏 · {{ selected.brokenError || 'JSON 格式错误' }}</template>
                <template v-else>
                  <template v-if="selectedIsFunction">函数脚本 · </template>
                  延迟 {{ selected.settings.delayMs }}ms ·
                  间隔 {{ selected.settings.intervalMs }}ms · {{ saveStatus }}
                </template>
              </div>
            </div>
            <a-space>
              <a-tooltip title="撤回（Ctrl+Z）">
                <a-button :disabled="!canUndo" aria-label="撤回" @click="undo">
                  <AppIcon name="undo" />
                </a-button>
              </a-tooltip>
              <a-tooltip title="重做（Ctrl+Shift+Z）">
                <a-button :disabled="!canRedo" aria-label="重做" @click="redo">
                  <AppIcon name="redo" />
                </a-button>
              </a-tooltip>
              <a-button :disabled="editingDisabled" @click="openSettings"><AppIcon name="settings" />脚本设置</a-button>
            </a-space>
          </div>

          <div v-if="selectedBroken" ref="emptyAlertRef" class="empty-alert-wrap">
            <a-alert
              type="error"
              message="脚本文件已损坏"
              :description="`脚本「${selected.name}」（${selected.id}.json）当前 JSON 格式不正确，无法编辑或启动。修复该文件后会自动恢复，或直接删除此脚本。（${selected.brokenError || 'JSON 格式错误'}）`"
              show-icon
            />
          </div>
          <div v-else-if="!selected.commands.length" ref="emptyAlertRef" class="empty-alert-wrap">
            <a-alert
              type="info"
              message="脚本为空，请从下方选择命令插入。空脚本不能启动。"
              show-icon
            />
          </div>

          <div v-if="!selectedBroken" ref="toolbarRef" class="command-toolbar">
            <span class="cursor-tip">{{
              commandViewMode === 'compact'
                ? '点击序号选中/取消选中命令（Ctrl 多选 / Shift 连选）；点击块间竖线插入，右键块可编辑、复制或删除；分支块标题可折叠'
                : '点击序号选中/取消选中命令（Ctrl 多选 / Shift 连选）；点击行间虚线插入，分支块标题可折叠'
            }}</span>
            <div class="command-toolbar-actions">
              <a-dropdown :trigger="['click']" :disabled="!canOperateCommands" placement="bottomRight">
                <a-button size="small" :disabled="!canOperateCommands" class="command-ops-button" title="对选中的命令执行批量操作">
                  <AppIcon name="batch" />
                  <span>操作{{ selectedCommandCount ? `（已选 ${selectedCommandCount}）` : '' }}</span>
                  <span class="ops-caret" aria-hidden="true"></span>
                </a-button>
                <template #overlay>
                  <a-menu class="command-ops-menu" @click="onCommandOpsMenuClick">
                    <a-menu-item key="copy"><AppIcon name="copy" />复制</a-menu-item>
                    <a-menu-item key="disable" :disabled="!canDisableSelectedCommands"><AppIcon name="disable" />禁用</a-menu-item>
                    <a-menu-item key="enable" :disabled="!canEnableSelectedCommands"><AppIcon name="enable" />启用</a-menu-item>
                    <a-menu-divider />
                    <a-menu-item key="delete" danger><AppIcon name="delete" />删除</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
              <a-segmented
                size="small"
                :value="commandViewMode"
                :options="[
                  { label: '简洁', value: 'compact' },
                  { label: '常规', value: 'normal' },
                ]"
                @change="onCommandViewModeChange"
              />
            </div>
          </div>

          <div v-if="!selectedBroken" class="command-scroll" @scroll="closeInsertCascader">
            <CommandList
              :commands="selected.commands"
              :script-id="selected.id"
              :disabled="editingDisabled"
              :view-mode="commandViewMode"
              :selected-ids="activeSelectedCommandIds"
              :collapsed-blocks="collapsedBlocks"
              @change="persistStructure"
              @edit="editCommandFromList"
              @copy="onCommandCopy"
              @request-insert="openInsertCascader"
              @select="onCommandSelect"
              @toggle-collapse="onToggleCollapse"
            />
          </div>

        </template>
        <a-empty v-else description="请选择左侧脚本，或新增一个脚本" />
      </section>

      <aside class="action-panel">
        <div class="action-title">工具</div>
        <div class="action-tools">
          <a-button block @click="openColorPicker"><AppIcon name="capture" />取点取色</a-button>
          <div class="ai-tool-row">
            <a-button block @click="openAiPrompt"><AppIcon name="code" />使用AI</a-button>
            <a-tooltip
              title="可以借助 AI 帮你编写或修改脚本：点击后会给出包含本应用状态与 Skill 文档位置的提示词，复制后连同 Skill 文档一起发给 AI 即可。"
              placement="left"
            >
              <span class="ai-tool-help" tabindex="0" aria-label="使用AI说明"><AppIcon name="help" /></span>
            </a-tooltip>
          </div>
          <a-button-group class="script-io-group">
            <a-button
              title="导入脚本（.json 脚本或 .zip 备份）"
              :disabled="importDisabled"
              @click="pickImportScripts"
            ><AppIcon name="import" />导入</a-button>
            <a-button
              title="导出脚本（可多选）"
              :disabled="exportDisabled"
              @click="openExportDialog"
            ><AppIcon name="export" />导出</a-button>
          </a-button-group>
        </div>
        <div class="action-spacer"></div>
        <div class="action-delete">
          <a-button danger block :disabled="running || selectedSaving || !selected" @click="removeSelected"><AppIcon name="delete" />删除脚本</a-button>
        </div>
        <div class="action-buttons">
          <a-button type="primary" block class="hotkey-action-btn" :disabled="!canStart" @click="startScript"><AppIcon name="play" />启动(<HotkeyHint :hotkey="hotkeys.start" />)</a-button>
          <a-button block class="hotkey-action-btn" :disabled="!running" @click="stopScript"><AppIcon name="stop" />停止(<HotkeyHint :hotkey="hotkeys.stop" />)</a-button>
        </div>
      </aside>
    </div>

    <CreateScriptModal :open="createOpen" @close="createOpen = false" @created="createScript" />
    <RecordScriptModal
      ref="recordModalRef"
      :open="recordOpen"
      :start-hotkey="hotkeys.recordStart"
      :stop-hotkey="hotkeys.recordStop"
      :is-admin="settingsInfo.isAdmin"
      :existing-names="records.map((item) => item.name)"
      @close="recordOpen = false"
      @start="handleRecordStart"
      @stop="stopRecording"
    />
    <RecordingChoiceModal
      :open="recordingChoice.open"
      :name="recordingChoice.name"
      :command-count="recordingChoice.commands.length"
      :clipboard-count="recordingChoice.clipboardCommands.length"
      @close="recordingChoice.open = false"
      @create="handleRecordingCreate"
      @clipboard="handleRecordingClipboard"
    />
    <AiPromptModal
      :open="aiPromptOpen"
      :prompt="aiPromptText"
      @close="aiPromptOpen = false"
    />
    <CommandParamsModal
      :open="commandOpen"
      :command="editingCommand"
      :editing="editingExisting"
      :available-variables="modalAvailableVariables"
      :script-id="selected?.id || ''"
      @close="closeCommandModal"
      @save="editingExisting ? saveExistingCommand($event) : saveNewCommand($event)"
    />
    <ScriptSettingsModal
      :open="settingsOpen"
      :script-name="selected?.name || ''"
      :existing-names="existingNamesForSelected"
      :settings="selected?.settings"
      @close="settingsOpen = false"
      @save="saveSettings"
    />
    <a-modal
      :open="exportDialog.visible"
      title="导出脚本"
      width="460px"
      @cancel="closeExportDialog"
    >
      <p class="export-intro">选择要导出的脚本（可单选或多选）：</p>
      <div class="export-toolbar">
        <a-checkbox
          :checked="exportAllChecked"
          :indeterminate="exportIndeterminate"
          :disabled="exportDialog.busy"
          @change="toggleExportAll($event.target.checked)"
        >全选</a-checkbox>
        <span class="export-count">已选 {{ exportDialog.selectedIds.length }} / {{ exportableRecords.length }} 个</span>
      </div>
      <div class="export-list">
        <div
          v-for="item in records"
          :key="item.id"
          class="export-row"
          :class="{ checked: exportDialog.selectedIds.includes(item.id), disabled: exportDialog.busy || item.broken }"
          @click="toggleExportItem(item.id, !exportDialog.selectedIds.includes(item.id))"
        >
          <a-checkbox
            :checked="exportDialog.selectedIds.includes(item.id)"
            :disabled="exportDialog.busy || item.broken"
            @click.stop
            @change="toggleExportItem(item.id, $event.target.checked)"
          />
          <span class="export-name" :title="item.name">{{ item.name }}</span>
          <span class="export-meta">{{ item.broken ? '已损坏' : item.commands.length + ' 条命令' }}</span>
        </div>
      </div>
      <div class="export-note">选择 1 个脚本导出为 .json 文件；选择多个脚本导出为 .zip 备份。</div>
      <template #footer>
        <a-button :disabled="exportDialog.busy" @click="closeExportDialog">取消</a-button>
        <a-button
          type="primary"
          :loading="exportDialog.busy"
          :disabled="!exportDialog.selectedIds.length || exportDialog.busy"
          @click="confirmExportSelection"
        >导出</a-button>
      </template>
    </a-modal>
    <a-modal
      :open="importConflict.visible"
      title="脚本冲突"
      width="460px"
      :footer="null"
      :closable="false"
      :mask-closable="false"
      :keyboard="false"
    >
      <p class="conflict-intro">以下导入的脚本与本地已有脚本冲突（共 {{ importConflict.conflicts.length }} 个）：</p>
      <ul class="conflict-list">
        <li v-for="(item, index) in importConflict.conflicts" :key="`${item.name}-${index}`">
          <span class="conflict-name">{{ item.name }}</span>
          <span class="conflict-reason">{{ conflictReasonText(item) }}</span>
        </li>
      </ul>
      <div class="conflict-note">
        <div><strong>覆盖</strong>：用导入内容替换本地冲突脚本（同 ID 覆盖，同名替换）。</div>
        <div><strong>保留两者</strong>：保留本地脚本，导入的脚本自动加后缀（如「名称-2」）。</div>
        <div>以上选择将应用于本次导入的全部冲突脚本。</div>
      </div>
      <div class="conflict-actions">
        <a-button :disabled="!!importConflict.busy" @click="resolveImportConflict('cancel')">取消</a-button>
        <a-button
          type="primary"
          :loading="importConflict.busy === 'keep-both'"
          :disabled="!!importConflict.busy && importConflict.busy !== 'keep-both'"
          @click="resolveImportConflict('keep-both')"
        >保留两者</a-button>
        <a-button
          danger
          :loading="importConflict.busy === 'overwrite'"
          :disabled="!!importConflict.busy && importConflict.busy !== 'overwrite'"
          @click="resolveImportConflict('overwrite')"
        >覆盖</a-button>
      </div>
    </a-modal>
    <Teleport to="body">
      <div v-show="insertCascaderOpen" class="floating-cascader-host" :style="insertAnchorStyle">
        <a-button
          v-if="copiedCommands.length"
          class="paste-copied-command"
          type="primary"
          size="small"
          block
          :disabled="editingDisabled"
          @mousedown.prevent="pasteCopiedCommand"
        >{{ copiedCommands.length > 1 ? `粘贴已复制的 ${copiedCommands.length} 条命令` : '粘贴已复制命令' }}</a-button>
        <a-cascader
          ref="cascaderRef"
          v-model:value="insertCascaderValue"
          :options="COMMAND_CASCADER_OPTIONS"
          :open="insertCascaderOpen"
          :get-popup-container="cascaderPopupContainer"
          placeholder="选择命令"
          expand-trigger="hover"
          size="small"
          @change="insertCommand"
          @dropdown-visible-change="onInsertCascaderVisibleChange"
        />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.custom-page {
  display: flex !important;
  flex-direction: column !important;
  box-sizing: border-box;
  width: 100vw;
  min-width: 760px;
  height: 100vh;
  max-height: 100vh;
  padding: 1rem;
  gap: 16px;
  overflow: hidden;
}

.workspace {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) 180px;
  gap: 12px;
  flex: 1;
  min-height: 0;
}

.script-sidebar,
.editor-panel,
.action-panel {
  display: flex;
  flex-direction: column;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  background: #fff;
  min-height: 0;
  overflow: hidden;
}

.script-sidebar {
  position: relative;
  padding: 12px;
}

.action-panel {
  padding: 12px;
}

.action-title {
  flex-shrink: 0;
  margin-bottom: 10px;
  font-weight: 600;
}

.action-tools {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.ai-tool-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.ai-tool-row > .ant-btn {
  flex: 1;
  min-width: 0;
}

.ai-tool-help {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: #8c8c8c;
  font-size: 15px;
  cursor: help;
}

.ai-tool-help:hover,
.ai-tool-help:focus-visible {
  color: #1677ff;
}

.script-io-group {
  display: flex;
  width: 100%;
}

.script-io-group :deep(.ant-btn) {
  flex: 1;
  min-width: 0;
  padding: 0 4px;
}

.script-drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 12px;
  border: 1px dashed #1677ff;
  border-radius: 8px;
  background: #e6f4ff;
  color: #1677ff;
  font-weight: 600;
  text-align: center;
  pointer-events: none;
}

.script-drop-text {
  font-size: 13px;
  line-height: 1.8;
}

.script-drop-text span {
  color: #69b1ff;
  font-size: 12px;
  font-weight: 400;
}

.export-intro {
  margin: 0 0 10px;
}

.export-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid #f0f0f0;
}

.export-count {
  color: #8c8c8c;
  font-size: 12px;
}

.export-list {
  max-height: 280px;
  margin: 8px 0 12px;
  overflow-y: auto;
}

.export-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}

.export-row:hover {
  background: #f5f5f5;
}

.export-row.checked {
  background: #e6f4ff;
}

.export-row.disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.export-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-meta {
  flex: none;
  color: #8c8c8c;
  font-size: 12px;
}

.export-note {
  padding: 8px 10px;
  border-radius: 6px;
  background: #fafafa;
  color: #595959;
  font-size: 12px;
  line-height: 1.7;
}

.conflict-intro {
  margin: 0 0 8px;
}

.conflict-list {
  max-height: 180px;
  margin: 0 0 12px;
  padding-left: 18px;
  overflow-y: auto;
}

.conflict-list li {
  margin-bottom: 4px;
}

.conflict-reason {
  margin-left: 8px;
  color: #8c8c8c;
  font-size: 12px;
}

.conflict-note {
  padding: 10px 12px;
  border-radius: 6px;
  background: #fafafa;
  color: #595959;
  font-size: 12px;
  line-height: 1.8;
}

.conflict-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}

.action-spacer {
  flex: 1;
  min-height: 0;
}

.action-delete {
  flex-shrink: 0;
  margin-bottom: 8px;
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
  padding-top: 12px;
  border-top: 1px solid #f0f0f0;
}

/* 窄侧栏按钮保持原有宽度，不因组合快捷键变长而撑宽或溢出 */
.action-buttons :deep(.ant-btn.hotkey-action-btn) {
  min-width: 0;
  padding-inline: 8px;
  overflow: hidden;
}

.script-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.sidebar-heading,
.editor-heading,
.command-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sidebar-heading {
  flex-shrink: 0;
  gap: 8px;
  margin-bottom: 12px;
  font-weight: 600;
}

.sidebar-heading > span {
  flex: none;
  white-space: nowrap;
}

.sidebar-heading :deep(.ant-btn-group) {
  flex: none;
}

.script-list-item {
  cursor: pointer;
  border-radius: 6px;
  padding: 8px 10px;
}

.script-list-item:hover,
.script-list-item.active {
  background: #e6f4ff;
}

.script-list-item[disabled='true'] {
  cursor: not-allowed;
}

.script-name,
.editor-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}

.name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 函数脚本名称用灰色与普通脚本区分 */
.name-text.is-function {
  color: #8c8c8c;
}

/* 脚本文件损坏（JSON 解析失败/结构非法）：红色提示并禁用编辑、启动。 */
.name-text.is-broken {
  color: #cf1322;
}

.broken-badge {
  flex-shrink: 0;
  padding: 0 4px;
  border-radius: 3px;
  background: #fff1f0;
  border: 1px solid #ffa39e;
  color: #cf1322;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
}

.script-meta,
.editor-subtitle,
.cursor-tip {
  color: #8c8c8c;
  font-size: 12px;
}

.editor-panel {
  padding: 16px;
}

.editor-heading {
  flex-shrink: 0;
  align-items: flex-start;
  margin-bottom: 16px;
}

.empty-alert-wrap {
  flex-shrink: 0;
  margin-bottom: 12px;
}

.editor-subtitle {
  margin-top: 6px;
}

.command-toolbar {
  flex-shrink: 0;
  justify-content: space-between;
  margin-bottom: 8px;
}

.command-toolbar .cursor-tip {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-toolbar-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.command-toolbar-actions :deep(.ant-segmented) {
  flex: none;
}

.command-ops-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ops-caret {
  display: inline-block;
  width: 0;
  height: 0;
  margin-left: 2px;
  border-top: 5px solid currentColor;
  border-right: 4px solid transparent;
  border-left: 4px solid transparent;
  opacity: 0.65;
}

.command-scroll {
  flex: 1;
  min-height: 180px;
  max-height: var(--command-scroll-max-height, 500px);
  overflow-y: auto;
  padding-right: 4px;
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
  background: #fafafa;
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

.floating-cascader-host {
  position: fixed;
  z-index: 1050;
}

.floating-cascader-host :deep(.ant-cascader) {
  width: 100%;
}

.paste-copied-command {
  margin-bottom: 4px;
}
</style>
