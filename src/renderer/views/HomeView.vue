<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { clearError, fitWindowToContent } from '../store'

const router = useRouter()

function goMouse() {
  clearError()
  router.push('/mouse')
}

function goKeyboard() {
  clearError()
  router.push('/keyboard')
}

onMounted(() => {
  // 选中脚本的清空已由连点页 onUnmounted 处理，首页不再主动清空
  clearError()
  fitWindowToContent()
})
</script>

<template>
  <a-space direction="vertical" size="middle" style="padding: 1rem;">
    <a-breadcrumb>
      <a-breadcrumb-item>EasyKM</a-breadcrumb-item>
    </a-breadcrumb>
    <a-space>
      <a-button @click="goMouse">鼠标连点</a-button>
      <a-button @click="goKeyboard">键盘连点</a-button>
    </a-space>
  </a-space>
</template>
