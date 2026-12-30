<script setup>
import { reactive, ref, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'

const props = defineProps({
  open: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])

const form = reactive({
  type: 'experience',
  content: '',
  contact: '',
  includeDiagnostics: true,
})
const diagnosticsText = ref('')
const loading = ref(false)
const submitting = ref(false)
const copying = ref(false)

function formPayload() {
  return {
    type: form.type,
    content: form.content,
    contact: form.contact,
    includeDiagnostics: form.includeDiagnostics,
  }
}

async function loadContext() {
  loading.value = true
  try {
    const r = await window.easykm.getFeedbackContext()
    if (r?.ok) diagnosticsText.value = r.diagnosticsText || ''
  } catch (_) {
    diagnosticsText.value = ''
  } finally {
    loading.value = false
  }
}

watch(() => props.open, (open) => {
  if (!open) return
  form.type = 'experience'
  form.content = ''
  form.contact = ''
  form.includeDiagnostics = true
  submitting.value = false
  copying.value = false
  loadContext()
})

function handleCancel() {
  if (submitting.value) return
  emit('close')
}

async function copyFeedback() {
  if (copying.value || submitting.value) return
  if (!form.content.trim()) {
    message.warning('请先填写反馈内容')
    return
  }
  copying.value = true
  try {
    const r = await window.easykm.copyFeedback(formPayload())
    if (!r?.ok) {
      message.error(r?.error || '复制反馈内容失败')
      return
    }
    message.success('已复制反馈内容到剪贴板')
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    copying.value = false
  }
}

async function submitFeedback() {
  if (submitting.value || copying.value) return
  if (!form.content.trim()) {
    message.warning('请先填写反馈内容')
    return
  }
  submitting.value = true
  try {
    const r = await window.easykm.submitFeedback(formPayload())
    if (r?.ok) {
      if (r.tooLong) {
        Modal.info({
          title: '反馈内容已复制',
          content: '反馈内容较长，已复制到剪贴板，并在系统默认浏览器中打开 GitHub 新建 Issue 页面。请把剪贴板内容粘贴到正文后提交。',
          okText: '知道了',
        })
      } else {
        message.success('已在系统默认浏览器中打开 GitHub 新建 Issue 页面，请确认内容后提交')
      }
      emit('close')
      return
    }
    if (r?.copied) {
      Modal.warning({
        title: '无法自动打开浏览器',
        content: `反馈内容已复制到剪贴板。请手动访问 ${r.repoUrl || 'https://github.com/GJYyyyy/EasyKM/issues'} 新建 Issue 并粘贴提交。`,
        okText: '知道了',
      })
      emit('close')
      return
    }
    message.error(r?.error || '打开 GitHub 提交页面失败')
  } catch (err) {
    message.error(err?.message || String(err))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <a-modal
    :open="open"
    title="反馈与建议"
    width="540px"
    centered
    :footer="null"
    :closable="!submitting"
    :mask-closable="!submitting"
    @cancel="handleCancel"
  >
    <div class="feedback-modal">
      <a-alert
        type="info"
        show-icon
        message="反馈会通过系统默认浏览器打开 GitHub 新建 Issue 页面，需要登录 GitHub 账号；Issue 为公开页面，请勿填写密码、账号等敏感信息。"
      />
      <a-form layout="vertical" class="feedback-form">
        <a-form-item label="反馈类型" required>
          <a-radio-group v-model:value="form.type" button-style="solid">
            <a-radio-button value="experience">使用体验</a-radio-button>
            <a-radio-button value="problem">问题反馈</a-radio-button>
            <a-radio-button value="suggestion">功能建议</a-radio-button>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="反馈内容" required>
          <a-textarea
            v-model:value="form.content"
            :rows="6"
            :maxlength="4000"
            show-count
            placeholder="请描述你的使用体验、遇到的问题或希望改进的地方（例如操作步骤、预期效果与实际结果）。"
          />
        </a-form-item>
        <a-form-item label="联系方式（可选）">
          <a-input
            v-model:value="form.contact"
            :maxlength="200"
            placeholder="GitHub 用户名 / 邮箱 / QQ（会显示在公开 Issue 中）"
          />
        </a-form-item>
        <div class="feedback-diagnostics-toggle">
          <a-checkbox v-model:checked="form.includeDiagnostics">附带诊断信息（仅应用版本、系统、运行后端与识别引擎，不含脚本、路径与日志）</a-checkbox>
        </div>
        <details v-if="form.includeDiagnostics" class="feedback-diagnostics">
          <summary>查看将要附带的诊断信息</summary>
          <pre>{{ loading ? '正在读取…' : (diagnosticsText || '暂无可用的诊断信息') }}</pre>
        </details>
        <div class="feedback-actions">
          <a-button :disabled="submitting" @click="handleCancel">取消</a-button>
          <a-button :loading="copying" :disabled="submitting" @click="copyFeedback">复制反馈内容</a-button>
          <a-button type="primary" :loading="submitting" :disabled="copying" @click="submitFeedback">
            在 GitHub 提交
          </a-button>
        </div>
      </a-form>
    </div>
  </a-modal>
</template>

<style scoped>
.feedback-modal {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.feedback-form :deep(.ant-form-item) {
  margin-bottom: 12px;
}
.feedback-diagnostics-toggle {
  margin-bottom: 8px;
}
.feedback-diagnostics {
  margin-bottom: 12px;
  font-size: 12px;
  color: rgba(0, 0, 0, 0.65);
}
.feedback-diagnostics summary {
  cursor: pointer;
  user-select: none;
}
.feedback-diagnostics pre {
  margin: 6px 0 0;
  padding: 8px 10px;
  max-height: 128px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  background: rgba(0, 0, 0, 0.04);
  border-radius: 6px;
  font-family: inherit;
  line-height: 1.6;
}
.feedback-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
