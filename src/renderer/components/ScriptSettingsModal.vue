<script setup>
import { computed, reactive, watch } from 'vue'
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

const SCRIPT_TYPE_HINT = '函数脚本用于被其它脚本通过「调用其它脚本」命令在运行期调用：可用「设置参数」声明参数，用「返回」命令把结果交给调用方；每次调用拥有独立变量，窗口基点、落点偏移、长等待等脚本级设置与调用方共享。函数脚本也可以直接点击启动进行手动测试，但固定只执行一次、无启动延迟与循环间隔，因此循环次数、启动延迟与循环间隔不可编辑。'

const form = reactive({
  name: '',
  scriptType: 'normal',
  loopCount: 1,
  delayMs: 3000,
  intervalMs: 3000,
})
const isFunction = computed(() => form.scriptType === 'function')

watch(() => props.open, (open) => {
  if (!open) return
  Object.assign(form, {
    name: props.scriptName,
    scriptType: 'normal',
    loopCount: 1,
    delayMs: 3000,
    intervalMs: 3000,
    ...(props.settings || {}),
  })
  if (form.scriptType !== 'function') form.scriptType = 'normal'
})

// 选择函数脚本时循环/延迟/间隔固定为 1/0/0；切回普通脚本后保持当前值，可再自由编辑。
watch(isFunction, (fn) => {
  if (!fn) return
  form.loopCount = 1
  form.delayMs = 0
  form.intervalMs = 0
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
  const scriptType = form.scriptType === 'function' ? 'function' : 'normal'
  if (scriptType === 'function') {
    emit('save', { name, settings: { scriptType, loopCount: 1, delayMs: 0, intervalMs: 0 } })
    return
  }
  const values = {
    scriptType,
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
      <a-form-item label="脚本类型" required>
        <div class="script-type-field">
          <a-radio-group v-model:value="form.scriptType">
            <a-radio value="normal">普通脚本</a-radio>
            <a-radio value="function">函数脚本</a-radio>
          </a-radio-group>
          <a-tooltip :title="SCRIPT_TYPE_HINT" placement="topLeft" :overlay-style="{ maxWidth: '400px' }">
            <span class="script-type-help" role="img" tabindex="0" aria-label="脚本类型说明">
              <AppIcon name="help" />
            </span>
          </a-tooltip>
        </div>
      </a-form-item>
      <a-form-item label="脚本名" required>
        <a-input v-model:value="form.name" :maxlength="32" show-count placeholder="请输入脚本名称" />
      </a-form-item>
      <a-form-item
        label="循环次数"
        :tooltip="isFunction ? '函数脚本固定只执行一次，不可修改' : '设置为 0 表示无限循环'"
      >
        <a-input-number
          v-model:value="form.loopCount"
          :min="0"
          :precision="0"
          :disabled="isFunction"
          style="width: 100%"
          addon-after="次"
        />
      </a-form-item>
      <a-form-item label="启动延迟" :tooltip="isFunction ? '函数脚本固定无启动延迟，不可修改' : undefined">
        <DurationField v-model="form.delayMs" :disabled="isFunction" />
      </a-form-item>
      <a-form-item
        label="循环间隔"
        :tooltip="isFunction ? '函数脚本固定无循环间隔，不可修改' : '仅在循环次数大于 1 或无限循环时生效'"
      >
        <DurationField v-model="form.intervalMs" :disabled="isFunction" />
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

<style scoped>
.script-type-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.script-type-help {
  display: inline-flex;
  align-items: center;
  color: var(--ant-color-text-tertiary);
  cursor: help;
}

.script-type-help:hover,
.script-type-help:focus-visible {
  color: var(--ant-color-primary);
  outline: none;
}
</style>
