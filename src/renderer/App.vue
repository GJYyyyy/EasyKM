<script setup>
import { onMounted } from 'vue'
import { lastError, initConfigs } from './store'

onMounted(() => {
  // 应用启动时把初始参数写入主进程
  initConfigs()
})
</script>

<template>
  <a-config-provider>
    <router-view />
    <a-alert
      v-if="lastError"
      type="error"
      :message="lastError"
      show-icon
    />
  </a-config-provider>
</template>
