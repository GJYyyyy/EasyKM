<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'

// 脚本弹窗命令的全局宿主：主进程请求时显示，确定/取消后回传结果。
const dialog = ref(null)
const inputValue = ref('')

let unsubShow = null
let unsubCancel = null

const title = computed(() => {
  if (dialog.value?.kind === 'confirm') return '确认'
  if (dialog.value?.kind === 'input') return '输入'
  return '提示'
})

function show(payload) {
  if (!payload?.id) return
  dialog.value = payload
  inputValue.value = String(payload.defaultValue ?? '')
}

function clear(payload) {
  if (!dialog.value) return
  if (!payload?.id || payload.id === dialog.value.id) dialog.value = null
}

async function respond(payload) {
  const current = dialog.value
  if (!current) return
  dialog.value = null
  try {
    await window.easykm.respondCommandDialog(current.id, payload)
  } catch (err) {
    console.error('[command-dialog] respond failed:', err)
  }
}

function handleOk() {
  if (!dialog.value) return
  if (dialog.value.kind === 'confirm') respond({ ok: true, value: true })
  else if (dialog.value.kind === 'input') respond({ ok: true, value: inputValue.value })
  else respond({ ok: true, value: null })
}

function handleCancel() {
  if (!dialog.value) return
  if (dialog.value.kind === 'confirm') respond({ ok: false, value: false, cancelled: true })
  else if (dialog.value.kind === 'input') respond({ ok: false, value: null, cancelled: true })
  else respond({ ok: true, value: null })
}

onMounted(() => {
  unsubShow = window.easykm.onCommandDialogShow(show)
  unsubCancel = window.easykm.onCommandDialogCancel(clear)
})

onUnmounted(() => {
  if (unsubShow) unsubShow()
  if (unsubCancel) unsubCancel()
})
</script>

<template>
  <a-modal
    :open="!!dialog"
    :title="title"
    :closable="false"
    :mask-closable="false"
    @cancel="handleCancel"
  >
    <div class="dialog-message">{{ dialog?.message }}</div>
    <a-input
      v-if="dialog?.kind === 'input'"
      v-model:value="inputValue"
      placeholder="请输入内容"
      @press-enter="handleOk"
    />
    <template #footer>
      <a-space>
        <a-button v-if="dialog?.kind !== 'info'" @click="handleCancel">取消</a-button>
        <a-button type="primary" @click="handleOk">确定</a-button>
      </a-space>
    </template>
  </a-modal>
</template>

<style scoped>
.dialog-message {
  margin-bottom: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
