<script setup>
import { reactive, watch } from 'vue'
import { message } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import DurationField from './DurationField.vue'
import { validateScriptName } from '../functions/scriptName'

const props = defineProps({
  open: { type: Boolean, default: false },
  scriptName: { type: String, default: '' },
  existingNames: { type: Array, default: () => [] },
  settings: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['close', 'save'])

const form = reactive({ name: '', loopCount: 1, delayMs: 3000, intervalMs: 3000 })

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
  return validateScriptName(form.name, props.existingNames)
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
        <DurationField v-model="form.delayMs" />
      </a-form-item>
      <a-form-item label="循环间隔" tooltip="仅在循环次数大于 1 或无限循环时生效">
        <DurationField v-model="form.intervalMs" />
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
