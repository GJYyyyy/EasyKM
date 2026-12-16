<script setup>
import { computed } from 'vue'

const props = defineProps({
  remainingMs: { type: Number, default: 0 },
  action: { type: String, default: '开始' },
  stopHotkey: { type: String, default: '' },
  floating: { type: Boolean, default: false },
})

const seconds = computed(() => Math.max(1, Math.ceil(props.remainingMs / 1000)))
const message = computed(() => {
  const stop = props.stopHotkey ? `，可使用 ${props.stopHotkey} 停止` : ''
  return `${seconds.value} 秒后${props.action}${stop}。`
})
</script>

<template>
  <a-alert
    type="info"
    show-icon
    :message="message"
    :style="floating ? { position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)', zIndex: 1300, minWidth: '320px', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.15)' } : undefined"
  />
</template>
