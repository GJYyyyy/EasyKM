<script setup>
import { reactive, watch } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  scriptName: { type: String, default: '' },
  existingNames: { type: Array, default: () => [] },
  settings: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['close', 'save'])

const form = reactive({ name: '', loopCount: 1, delayMs: 3000, intervalMs: 3000 })
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

watch(() => props.open, (open) => {
  if (!open) return
  Object.assign(form, {
    name: props.scriptName,
    loopCount: 1,
    delayMs: 3000,
    intervalMs: 3000,
    ...(props.settings || {}),
  })
})

function validateName() {
  const trimmed = String(form.name ?? '').trim()
  if (!trimmed) throw new Error('脚本名不能为空')
  if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符')
  if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
    throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线')
  }
  if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称')
  const duplicate = props.existingNames.some(
    (name) => String(name).trim().toLowerCase() === trimmed.toLowerCase()
  )
  if (duplicate) throw new Error('同一来源下已存在同名脚本')
  return trimmed
}

function submit() {
  let name
  try {
    name = validateName()
  } catch (err) {
    message.error(err.message || String(err))
    return
  }
  const values = {
    loopCount: Number(form.loopCount),
    delayMs: Number(form.delayMs),
    intervalMs: Number(form.intervalMs),
  }
  if (!Number.isInteger(values.loopCount) || values.loopCount < 0) {
    message.error('循环次数必须是大于或等于 0 的整数')
    return
  }
  if (![values.delayMs, values.intervalMs].every((value) => Number.isFinite(value) && value >= 0)) {
    message.error('启动延迟和循环间隔必须大于或等于 0')
    return
  }
  emit('save', { name, settings: values })
}
</script>

<template>
  <a-modal
    :open="open"
    title="脚本设置"
    ok-text="确定"
    cancel-text="取消"
    @ok="submit"
    @cancel="emit('close')"
  >
    <a-form layout="vertical">
      <a-form-item label="脚本名" required>
        <a-input v-model:value="form.name" :maxlength="32" show-count placeholder="请输入脚本名称" />
      </a-form-item>
      <a-form-item label="循环次数" tooltip="设置为 0 表示无限循环">
        <a-input-number v-model:value="form.loopCount" :min="0" :precision="0" style="width: 100%" addon-after="次" />
      </a-form-item>
      <a-form-item label="启动延迟">
        <a-input-number v-model:value="form.delayMs" :min="0" :precision="0" style="width: 100%" addon-after="毫秒" />
      </a-form-item>
      <a-form-item label="循环间隔" tooltip="仅在循环次数大于 1 或无限循环时生效">
        <a-input-number v-model:value="form.intervalMs" :min="0" :precision="0" style="width: 100%" addon-after="毫秒" />
      </a-form-item>
    </a-form>
    <template #footer>
      <a-space>
        <a-button @click="emit('close')"><AppIcon name="cancel" />取消</a-button>
        <a-button type="primary" @click="submit"><AppIcon name="confirm" />确定</a-button>
      </a-space>
    </template>
  </a-modal>
</template>
