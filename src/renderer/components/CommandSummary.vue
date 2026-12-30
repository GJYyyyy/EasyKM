<script setup>
// 命令摘要：普通文本悬停显示命令提示；图片对象（蓝色值）悬停显示对应图片预览。
// 多字段命令只有在单行放不下时才按键值对换行，换行时键名始终位于行首。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  segments: { type: Array, default: () => [] },
  hint: { type: String, default: '' },
  scriptId: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})

const open = ref(false)
const hoverPreview = ref('')
const preview = ref({ name: '', loading: false, src: '', error: '' })

const summaryEl = ref(null)
const measureEl = ref(null)
const wrapLines = ref(false)
const flatText = computed(() => props.segments.map((seg) => seg.text).join(''))
const hasBreaks = computed(() => props.segments.some((seg) => seg.kind === 'break'))
let resizeObserver = null
let measureRaf = 0
let lastWidth = -1

function measureWrap() {
  const box = summaryEl.value
  const probe = measureEl.value
  if (!box || !probe) return
  const available = box.clientWidth
  lastWidth = available
  const needed = probe.getBoundingClientRect().width
  wrapLines.value = hasBreaks.value && needed > available + 1
}

function scheduleMeasure() {
  nextTick(() => {
    if (measureRaf) cancelAnimationFrame(measureRaf)
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0
      measureWrap()
    })
  })
}

watch(() => [flatText.value, hasBreaks.value], scheduleMeasure, { flush: 'post' })
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      const width = summaryEl.value?.clientWidth ?? -1
      if (width !== lastWidth) scheduleMeasure()
    })
    if (summaryEl.value) resizeObserver.observe(summaryEl.value)
  }
  scheduleMeasure()
})
onBeforeUnmount(() => {
  if (measureRaf) cancelAnimationFrame(measureRaf)
  resizeObserver?.disconnect()
})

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
      ref="summaryEl"
      class="command-summary"
      :class="{ 'is-disabled': disabled }"
      :data-wrap-capable="hasBreaks ? 'true' : 'false'"
      @mouseenter="onEnterSummary"
      @mouseleave="onLeaveSummary"
    >
      <span ref="measureEl" class="summary-measure" aria-hidden="true">{{ flatText }}</span>
      <template v-for="(seg, i) in segments" :key="i">
        <template v-if="seg.kind === 'break'">
          <br v-if="wrapLines" />
          <span v-else>{{ seg.text }}</span>
        </template>
        <span
          v-else
          :class="{ 'summary-value': seg.kind === 'value', 'has-image-preview': !!seg.previewImage }"
          @mouseenter="onSegmentEnter(seg)"
        >{{ seg.text }}</span>
      </template>
    </div>
  </a-tooltip>
</template>

<style scoped>
.command-summary {
  position: relative;
  flex: 1;
  min-width: 0;
  line-height: 1.5;
  /* 长 JSON / 路径值允许在行内逐字符折行，保证键名与键值开头同行，不会只把键名留在行尾 */
  word-break: break-all;
  overflow-wrap: anywhere;
}
/* 隐藏探针：以相同字体测量整条摘要单行宽度，决定是否按键值对分行 */
.command-summary .summary-measure {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-block;
  white-space: nowrap;
  overflow-wrap: normal;
  word-break: normal;
  visibility: hidden;
  pointer-events: none;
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
