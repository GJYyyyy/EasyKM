<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { selectScript, clearError, fitWindowToContent } from '../store'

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
  // 进入首页清空选中脚本，F7/F8 此时不生效
  clearError()
  selectScript(null)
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
