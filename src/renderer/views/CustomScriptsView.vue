<script setup>
import { computed, h, nextTick, onMounted, onUnmounted, reactive, ref, Teleport, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'
import AppIcon from '../components/AppIcon.vue'
import CreateScriptModal from '../components/CreateScriptModal.vue'
import CommandParamsModal from '../components/CommandParamsModal.vue'
import CommandList from '../components/CommandList.vue'
import ScriptSettingsModal from '../components/ScriptSettingsModal.vue'
import RecordScriptModal from '../components/RecordScriptModal.vue'
import { COMMAND_GROUPS, defaultParams } from '../commandCatalog'
import { commandGroupIconName, commandIconName } from '../iconCatalog'
import {
  clearError,
  hotkeys,
  scriptRunning,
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
const insertCascaderOpen = ref(false)
const insertCascaderValue = ref([])
const insertAnchorStyle = reactive({ top: '0px', left: '0px', width: '200px' })
const cascaderRef = ref(null)
const createOpen = ref(false)
const commandOpen = ref(false)
const settingsOpen = ref(false)
const recordOpen = ref(false)
const recordModalRef = ref(null)
let unsubRecordingHotkey = null
let unsubRecordingFinished = null
const editingCommand = ref(null)
const editingExisting = ref(false)
const saveStatus = ref('')
const savingKeys = reactive(new Set())
const saveQueues = new Map()

const rootRef = ref(null)
const breadcrumbRef = ref(null)
const runningAlertRef = ref(null)
const emptyAlertRef = ref(null)
const editorPanelRef = ref(null)
const headingRef = ref(null)
const toolbarRef = ref(null)
const actionsRef = ref(null)
const commandScrollMaxHeight = ref(180)

function optionLabel(iconName, text) {
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
    [h(AppIcon, { name: iconName, size: 14 }), text]
  )
}

const COMMAND_CASCADER_OPTIONS = COMMAND_GROUPS.map((group) => ({
  value: group.key,
  label: optionLabel(commandGroupIconName(group.key), group.label),
  title: group.label,
  children: group.commands.map((command) => ({
    value: command.type,
    label: optionLabel(commandIconName(command.type), command.label),
    title: command.label,
  })),
}))

const selected = computed(() => records.value.find((record) => recordKey(record) === selectedKey.value) || null)
const running = computed(() => !!scriptRunning.value)
const selectedSaving = computed(() => !!selectedKey.value && savingKeys.has(selectedKey.value))
const editingDisabled = computed(() => running.value || selectedSaving.value)
const canStart = computed(() => !!selected.value?.commands.length && !running.value)
const existingNamesForSelected = computed(() => {
  if (!selected.value) return []
  return records.value
    .filter((record) => record.source === selected.value.source && record.id !== selected.value.id)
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

function ensureNestedBlock(command, key) {
  if (!Array.isArray(command[key])) command[key] = []
  return command[key]
}

const sourceLabel = (source) => source === 'installed' ? '安装版' : '免安装版'

function recordKey(record) {
  return record ? `${record.source}:${record.id}` : ''
}

function recalculateNameConflicts() {
  const counts = new Map()
  for (const record of records.value) {
    const key = record.name.trim().toLowerCase()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  for (const record of records.value) {
    record.nameConflict = (counts.get(record.name.trim().toLowerCase()) || 0) > 1
  }
}

function sortRecords() {
  records.value.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return b.createdAt - a.createdAt
  })
  recalculateNameConflicts()
}

function upsertRecord(record) {
  const key = recordKey(record)
  const index = records.value.findIndex((item) => recordKey(item) === key)
  if (index < 0) records.value.push({ ...record })
  else records.value.splice(index, 1, { ...records.value[index], ...record })
  sortRecords()
}

async function loadRecords() {
  loading.value = true
  try {
    const result = await window.easykm.listCustomScripts()
    if (!result?.ok) throw new Error(result?.error || '读取脚本失败')
    records.value = result.scripts || []
    sortRecords()
    if (selectedKey.value && !records.value.some((record) => recordKey(record) === selectedKey.value)) {
      selectedKey.value = ''
    }
  } catch (err) {
    message.error(err.message || String(err))
  } finally {
    loading.value = false
  }
}

async function chooseRecord(record) {
  if (running.value) return
  const key = recordKey(record)
  if (selectedKey.value === key) {
    await clearSelection()
    return
  }
  try {
    const result = await selectScript({ type: 'custom', source: record.source, id: record.id })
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

function markChanged(record) {
  record.updatedAt = Math.max(Date.now(), Number(record.updatedAt || 0) + 1)
  sortRecords()
}

async function persistRecord(record) {
  const key = recordKey(record)
  const snapshot = JSON.parse(JSON.stringify(record))
  const previous = saveQueues.get(key) || Promise.resolve()
  const task = previous.catch(() => {}).then(async () => {
    savingKeys.add(key)
    try {
      const result = await window.easykm.updateCustomScript(snapshot.source, snapshot.id, {
        name: snapshot.name,
        settings: snapshot.settings,
        commands: snapshot.commands,
      })
      if (!result?.ok) throw new Error(result?.error || '保存失败')
      upsertRecord(result.script)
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
  markChanged(selected.value)
  if (selectedKey.value) saveStatus.value = '保存中…'
  try {
    await persistRecord(selected.value)
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function createScript(name) {
  try {
    const result = await window.easykm.createCustomScript(name)
    if (!result?.ok) throw new Error(result?.error || '创建脚本失败')
    upsertRecord(result.script)
    createOpen.value = false
    await chooseRecord(result.script)
    message.success('脚本已创建')
  } catch (err) {
    // 重名或校验失败时保留弹窗，便于直接修改。
    message.error(err.message || String(err))
  }
}

async function handleRecordStart(name) {
  try {
    const result = await window.easykm.startRecording(name)
    if (!result || result.ok === false) throw new Error(result?.error || '开始录制失败')
    recordOpen.value = false
  } catch (err) {
    message.error(err.message || String(err))
  }
}

async function handleRecordingFinished(payload) {
  recordOpen.value = false
  if (!payload) return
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
  if (payload.error) message.error(payload.error)
}

async function removeSelected() {
  const record = selected.value
  if (!record || editingDisabled.value) return
  Modal.confirm({
    title: `删除脚本“${record.name}”？`,
    content: '删除后无法恢复。',
    okText: '删除',
    okButtonProps: { danger: true },
    cancelText: '取消',
    onOk: async () => {
      try {
        const key = recordKey(record)
        const queued = saveQueues.get(key)
        if (queued) await queued.catch(() => {})
        const result = await window.easykm.removeCustomScript(record.source, record.id)
        if (!result?.ok) throw new Error(result?.error || '删除失败')
        records.value = records.value.filter((item) => recordKey(item) !== key)
        if (selectedKey.value === key) await clearSelection()
        recalculateNameConflicts()
        message.success('脚本已删除')
      } catch (err) {
        message.error(err.message || String(err))
        throw err
      }
    },
  })
}

function commandId() {
  return `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function insertCommand(path) {
  if (!Array.isArray(path) || path.length !== 2) return
  const context = insertContext.value
  if (!context || !selected.value || editingDisabled.value) return
  const type = path[1]
  const command = { id: commandId(), type, params: defaultParams(type) }
  if (type === 'if') ensureNestedBlock(command, 'thenCommands')
  if (type === 'ifElse') {
    ensureNestedBlock(command, 'thenCommands')
    ensureNestedBlock(command, 'elseCommands')
  }
  if (type === 'while') ensureNestedBlock(command, 'bodyCommands')
  const commands = Array.isArray(context.commands) ? context.commands : selected.value.commands
  const index = Math.max(0, Math.min(context.index, commands.length))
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
  if (payload.command.type === 'while') ensureNestedBlock(editingCommand.value, 'bodyCommands')
  editContext.value = { commands: payload.commands, index: payload.index }
  modalAvailableVariables.value = payload.availableVariables || []
  editingExisting.value = true
  commandOpen.value = true
}

function replaceCommandInList(commands, command) {
  const index = commands.findIndex((item) => item.id === command.id)
  if (index >= 0) {
    commands.splice(index, 1, command)
    return true
  }
  for (const item of commands) {
    for (const key of ['thenCommands', 'elseCommands', 'bodyCommands', 'commands']) {
      if (Array.isArray(item?.[key]) && replaceCommandInList(item[key], command)) return true
    }
  }
  return false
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

function cssNumber(value) {
  const number = Number.parseFloat(value)
  return Number.isFinite(number) ? number : 0
}

function outerHeight(element) {
  if (!element) return 0
  const style = getComputedStyle(element)
  return element.getBoundingClientRect().height
    + cssNumber(style.marginTop)
    + cssNumber(style.marginBottom)
}

function verticalBoxSize(element) {
  if (!element) return 0
  const style = getComputedStyle(element)
  return cssNumber(style.paddingTop)
    + cssNumber(style.paddingBottom)
    + cssNumber(style.borderTopWidth)
    + cssNumber(style.borderBottomWidth)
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
    if (runningAlertRef.value) {
      occupied -= outerHeight(runningAlertRef.value)
      occupied -= rootGap
    }
  }

  occupied -= verticalBoxSize(panel)
  occupied -= outerHeight(emptyAlertRef.value)
  occupied -= outerHeight(headingRef.value)
  occupied -= outerHeight(toolbarRef.value)
  occupied -= outerHeight(actionsRef.value)

  commandScrollMaxHeight.value = Math.max(180, Math.floor(occupied))
}

watch(selectedKey, () => {
  closeInsertCascader()
})

watch(editingDisabled, (disabled) => {
  if (disabled) closeInsertCascader()
})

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

onMounted(async () => {
  clearError()
  await loadRecords()
  // 自定义脚本页采用固定视口布局，不再按内容高度调整窗口。
  try {
    const result = await window.easykm.resizeWindow(900, 620)
    if (!result?.ok) throw new Error(result?.error || '调整窗口尺寸失败')
  } catch (err) {
    message.error(err.message || String(err))
  }
  unsubRecordingHotkey = window.easykm.onRecordingStartHotkey(() => {
    if (recordOpen.value) recordModalRef.value?.beginCountdown()
  })
  unsubRecordingFinished = window.easykm.onRecordingFinished(handleRecordingFinished)
  window.addEventListener('resize', onWindowResize)
  await updateCommandScrollMaxHeight()
})

onUnmounted(() => {
  if (unsubRecordingHotkey) unsubRecordingHotkey()
  if (unsubRecordingFinished) unsubRecordingFinished()
  window.easykm.setRecordingModalActive(false).catch(() => {})
  window.removeEventListener('resize', onWindowResize)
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

    <div v-if="running" ref="runningAlertRef">
      <a-alert
        type="warning"
        message="脚本运行中，暂不能新增、删除、编辑或调整脚本。"
        show-icon
      />
    </div>

    <div class="workspace">
      <aside class="script-sidebar">
        <div class="sidebar-heading">
          <span>脚本列表</span>
          <a-button-group>
            <a-button type="primary" size="small" :disabled="running" @click="createOpen = true"><AppIcon name="plus" />新增</a-button>
            <a-button size="small" :disabled="running" @click="recordOpen = true"><AppIcon name="record" />录制</a-button>
          </a-button-group>
        </div>
        <div class="script-scroll">
          <a-spin :spinning="loading">
            <a-list size="small" :data-source="records" :locale="{ emptyText: '暂无脚本' }">
            <template #renderItem="{ item }">
              <a-list-item
                class="script-list-item"
                :class="{ active: recordKey(item) === selectedKey }"
                :disabled="running"
                @click="chooseRecord(item)"
              >
                <a-tooltip
                  :title="`${item.commands.length} 条命令 · 循环 ${item.settings.loopCount === 0 ? '无限' : item.settings.loopCount} 次`"
                  placement="right"
                >
                  <div class="script-name">
                    <a-tag v-if="item.nameConflict" color="blue">{{ sourceLabel(item.source) }}</a-tag>
                    <span class="name-text">{{ item.name }}</span>
                  </div>
                </a-tooltip>
              </a-list-item>
              </template>
            </a-list>
          </a-spin>
        </div>
      </aside>

      <section ref="editorPanelRef" class="editor-panel">
        <template v-if="selected">
          <div ref="headingRef" class="editor-heading">
            <div>
              <div class="editor-title">
                <a-tag v-if="selected.nameConflict" color="blue">{{ sourceLabel(selected.source) }}</a-tag>
                <span>{{ selected.name }}</span>
              </div>
              <div class="editor-subtitle">
                延迟 {{ selected.settings.delayMs }}ms ·
                间隔 {{ selected.settings.intervalMs }}ms · {{ saveStatus }}
              </div>
            </div>
            <a-space>
              <a-button :disabled="editingDisabled" @click="openSettings"><AppIcon name="settings" />脚本设置</a-button>
            </a-space>
          </div>

          <div v-if="!selected.commands.length" ref="emptyAlertRef" class="empty-alert-wrap">
            <a-alert
              type="info"
              message="脚本为空，请从下方选择命令插入。空脚本不能启动。"
              show-icon
            />
          </div>

          <div ref="toolbarRef" class="command-toolbar">
            <span class="cursor-tip">点击命令行之间的虚线，可在对应位置就地选择并插入命令</span>
          </div>

          <div class="command-scroll" @scroll="closeInsertCascader">
            <CommandList
              :commands="selected.commands"
              :disabled="editingDisabled"
              @change="persistStructure"
              @edit="editCommandFromList"
              @request-insert="openInsertCascader"
            />
          </div>

          <div ref="actionsRef" class="editor-actions">
            <a-space>
              <a-button type="primary" :disabled="!canStart" @click="startScript"><AppIcon name="play" />启动({{ hotkeys.start }})</a-button>
              <a-button :disabled="!running" @click="stopScript"><AppIcon name="stop" />停止({{ hotkeys.stop }})</a-button>
              <a-button danger :disabled="editingDisabled" @click="removeSelected"><AppIcon name="delete" />删除脚本</a-button>
            </a-space>
          </div>
        </template>
        <a-empty v-else description="请选择左侧脚本，或新增一个脚本" />
      </section>
    </div>

    <CreateScriptModal :open="createOpen" @close="createOpen = false" @created="createScript" />
    <RecordScriptModal
      ref="recordModalRef"
      :open="recordOpen"
      :start-hotkey="hotkeys.recordStart"
      :stop-hotkey="hotkeys.recordStop"
      :existing-names="records.map((item) => item.name)"
      @close="recordOpen = false"
      @start="handleRecordStart"
    />
    <CommandParamsModal
      :open="commandOpen"
      :command="editingCommand"
      :editing="editingExisting"
      :available-variables="modalAvailableVariables"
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
    <Teleport to="body">
      <div v-show="insertCascaderOpen" class="floating-cascader-host" :style="insertAnchorStyle">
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
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 16px;
  flex: 1;
  min-height: 0;
}

.script-sidebar,
.editor-panel {
  display: flex;
  flex-direction: column;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  background: #fff;
  min-height: 0;
  overflow: hidden;
}

.script-sidebar {
  padding: 12px;
}

.script-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.sidebar-heading,
.editor-heading,
.command-toolbar,
.editor-actions {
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
  justify-content: flex-start;
  margin-bottom: 8px;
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

.editor-actions {
  flex-shrink: 0;
  justify-content: flex-start;
  padding-top: 4px;
  border-top: 1px solid #f0f0f0;
}

.floating-cascader-host {
  position: fixed;
  z-index: 1050;
}

.floating-cascader-host :deep(.ant-cascader) {
  width: 100%;
}
</style>
