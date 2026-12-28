<script setup>
// 命令摘要：普通文本悬停显示命令提示；图片对象（蓝色值）悬停显示对应图片预览。
import { computed, ref } from 'vue'

const props = defineProps({
  segments: { type: Array, default: () => [] },
  hint: { type: String, default: '' },
  scriptId: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})

const open = ref(false)
const hoverPreview = ref('')
const preview = ref({ name: '', loading: false, src: '', error: '' })

const overlayStyle = computed(() => (hoverPreview.value ? { maxWidth: 'none' } : undefined))
const tooltipHint = computed(() => {
  if (props.disabled) {
    return props.hint ? `已禁用（运行时会跳过）｜${props.hint}` : '已禁用（运行时会跳过）'
  }
  return props.hint
})

function onEnterSummary() {
  open.value = !!tooltipHint.value && !hoverPreview.value
}

function onLeaveSummary() {
  hoverPreview.value = ''
  open.value = false
}

async function loadPreview(name) {
  if (preview.value.name === name && (preview.value.loading || preview.value.src || preview.value.error)) return
  preview.value = { name, loading: true, src: '', error: '' }
  if (!props.scriptId) {
    preview.value = { name, loading: false, src: '', error: '缺少脚本信息' }
    return
  }
  try {
    const ret = await window.easykm.readScriptImage(props.scriptId, name)
    if (preview.value.name !== name) return
    if (ret && ret.ok && ret.dataUrl) {
      preview.value = { name, loading: false, src: ret.dataUrl, error: '' }
    } else {
      preview.value = { name, loading: false, src: '', error: ret?.error || '图片不可用' }
    }
  } catch (err) {
    if (preview.value.name === name) {
      preview.value = { name, loading: false, src: '', error: err?.message || '图片加载失败' }
    }
  }
}

function onSegmentEnter(seg) {
  if (!seg || !seg.previewImage) {
    hoverPreview.value = ''
    open.value = !!tooltipHint.value
    return
  }
  hoverPreview.value = seg.previewImage
  open.value = true
  loadPreview(seg.previewImage)
}
</script>

<template>
  <a-tooltip :open="open" placement="topLeft" :overlay-style="overlayStyle">
    <template #title>
      <div v-if="hoverPreview" class="summary-image-preview">
        <img
          v-if="preview.name === hoverPreview && preview.src"
          :src="preview.src"
          alt=""
          draggable="false"
        />
        <span v-else-if="preview.name === hoverPreview && preview.loading">图片加载中…</span>
        <span v-else>{{ (preview.name === hoverPreview && preview.error) || '图片加载中…' }}</span>
        <div class="summary-image-preview-name">{{ hoverPreview }}</div>
      </div>
      <template v-else>{{ tooltipHint }}</template>
    </template>
    <div
      class="command-summary"
      :class="{ 'is-disabled': disabled }"
      @mouseenter="onEnterSummary"
      @mouseleave="onLeaveSummary"
    >
      <span
        v-for="(seg, i) in segments"
        :key="i"
        :class="{ 'summary-value': seg.kind === 'value', 'has-image-preview': !!seg.previewImage }"
        @mouseenter="onSegmentEnter(seg)"
      >{{ seg.text }}</span>
    </div>
  </a-tooltip>
</template>

<style scoped>
.command-summary {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.command-summary .summary-value {
  color: #1677ff;
  font-weight: 500;
}
.command-summary .has-image-preview {
  cursor: help;
  text-decoration: underline dotted rgba(22, 119, 255, 0.55);
  text-underline-offset: 2px;
}
.command-summary.is-disabled {
  color: #bfbfbf;
  text-decoration: line-through;
}
.command-summary.is-disabled .summary-value {
  color: #bfbfbf;
}
.summary-image-preview {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  max-width: 280px;
}
.summary-image-preview img {
  display: block;
  max-width: 280px;
  max-height: 200px;
  width: auto;
  height: auto;
  border-radius: 4px;
  background: #fff;
}
.summary-image-preview-name {
  font-size: 11px;
  opacity: 0.8;
  word-break: break-all;
}
</style>
