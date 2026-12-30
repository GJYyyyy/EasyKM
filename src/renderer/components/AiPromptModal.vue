<script setup>
// 「使用AI」提示词弹窗：展示本应用状态与 Skill 文档位置，可一键复制后发给 AI。
import { nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  prompt: { type: String, default: '' },
})
const emit = defineEmits(['close'])

const textareaRef = ref(null)
const copied = ref(false)

watch(() => props.open, (open) => {
  copied.value = false
  if (!open) return
  nextTick(() => {
    textareaRef.value?.focus()
    textareaRef.value?.select?.()
  })
})

async function copyPrompt() {
  const text = props.prompt || ''
  if (!text) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    } else {
      throw new Error('clipboard unavailable')
    }
  } catch (_) {
    const el = textareaRef.value
    if (!el) {
      message.error('复制失败，请手动选中文本复制')
      return
    }
    el.focus()
    el.select()
    try { document.execCommand('copy') } catch (__) { /* ignore */ }
  }
  copied.value = true
  message.success('已复制提示词，粘贴给 AI 即可')
}
</script>

<template>
  <a-modal
    :open="props.open"
    title="使用 AI 编写脚本"
    :width="640"
    :footer="null"
    @cancel="emit('close')"
  >
    <div class="ai-prompt-intro">
      复制下面这段提示词发给 AI，并按要求把 Skill 文档一起提供给它，即可让 AI 协助编写或修改脚本：
    </div>
    <textarea
      ref="textareaRef"
      class="ai-prompt-text"
      readonly
      :value="props.prompt"
      spellcheck="false"
    ></textarea>
    <div class="ai-prompt-footer">
      <span class="ai-prompt-tip">Agent 使用入口 SKILL.md；纯对话 AI 使用单文件 SKILL-standalone.md。</span>
      <a-space>
        <a-button @click="emit('close')">关闭</a-button>
        <a-button type="primary" @click="copyPrompt">{{ copied ? '已复制' : '复制提示词' }}</a-button>
      </a-space>
    </div>
  </a-modal>
</template>

<style scoped>
.ai-prompt-intro {
  margin-bottom: 10px;
  color: #595959;
  font-size: 13px;
  line-height: 1.6;
}

.ai-prompt-text {
  box-sizing: border-box;
  width: 100%;
  height: 300px;
  padding: 10px 12px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  background: #fafafa;
  color: #262626;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.65;
  resize: vertical;
}

.ai-prompt-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
}

.ai-prompt-tip {
  color: #8c8c8c;
  font-size: 12px;
}
</style>
