<script setup>
import { ref, watch, nextTick } from 'vue'
import AppIcon from './AppIcon.vue'
import { SCRIPT_NAME_HINT } from '../functions/scriptName'

const props = defineProps({
  open: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'created'])

const name = ref('')
const submitting = ref(false)
const inputRef = ref()

function localScriptName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
  ].join('')
}

watch(() => props.open, async (open) => {
  if (!open) return
  name.value = localScriptName()
  submitting.value = false
  await nextTick()
  inputRef.value?.focus()
  inputRef.value?.select()
})

async function submit() {
  const value = name.value.trim()
  if (!value || submitting.value) return
  submitting.value = true
  try {
    emit('created', value)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <a-modal
    :open="open"
    title="新增自定义脚本"
    ok-text="创建"
    cancel-text="取消"
    :confirm-loading="submitting"
    @ok="submit"
    @cancel="emit('close')"
  >
    <a-form layout="vertical">
      <a-form-item label="脚本名称" required>
        <a-input
          ref="inputRef"
          v-model:value="name"
          :maxlength="32"
          show-count
          placeholder="请输入脚本名称"
          @press-enter="submit"
        />
      </a-form-item>
      <a-alert
        type="info"
        :message="SCRIPT_NAME_HINT"
        show-icon
      />
    </a-form>
    <template #footer>
      <a-space>
        <a-button @click="emit('close')"><AppIcon name="cancel" />取消</a-button>
        <a-button type="primary" :loading="submitting" @click="submit"><AppIcon name="plus" />创建</a-button>
      </a-space>
    </template>
  </a-modal>
</template>
