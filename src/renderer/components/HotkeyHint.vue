<script setup>
import { computed } from 'vue'

// 按钮/文案中的快捷键提示：组合键过长（如 Ctrl+Alt+Shift+F7）时，
// 只缩小快捷键这段文字，让它不超过基准字符数时的宽度，从而适配固定宽度的按钮，
// 而不是把按钮/面板撑宽。
const props = defineProps({
  hotkey: { type: String, default: '' },
  // 该位置在正常字号下能容纳的快捷键字符数（默认按 Ctrl+Alt+F7 的 11 字符估算）
  fitChars: { type: Number, default: 11 },
  // 字号缩放下限，避免极端长文本缩到无法辨认
  minEm: { type: Number, default: 0.55 },
})

const style = computed(() => {
  const text = String(props.hotkey || '')
  const len = text.length
  if (!len || len <= props.fitChars) return {}
  const em = Math.max(props.minEm, props.fitChars / len)
  return { fontSize: `${Math.round(em * 1000) / 10}%` }
})
</script>

<template>
  <span class="hotkey-hint" :title="hotkey" :style="style">{{ hotkey }}</span>
</template>

<style scoped>
.hotkey-hint {
  display: inline-block;
  white-space: nowrap;
  line-height: 1;
  letter-spacing: -0.01em;
}
</style>
