<script setup>
import { ref } from 'vue'

const status = ref(null)
const lastResult = ref('')
const lastError = ref('')
const testSpamMouseSum = ref(0)
const testSpamKeyInput = ref('')

function resetOutput() {
  lastError.value = ''
  lastResult.value = ''
}

function showError(err) {
  lastError.value = String(err && err.message ? err.message : err)
}

async function refreshStatus() {
  resetOutput()
  try {
    status.value = await window.easykm.status()
  } catch (err) {
    showError(err)
  }
}

async function callInvoke(method, params) {
  resetOutput()
  try {
    const r = await window.easykm.invoke(method, params)
    lastResult.value = JSON.stringify(r)
  } catch (err) {
    showError(err)
  }
}

async function testSpamMouse() {
  resetOutput()
  try {
    const r = await window.easykm.spamMouseClick(1, 100, 3000, 5000)
    lastResult.value = JSON.stringify(r)
  } catch (err) {
    showError(err)
  }
}

async function testSpamMouseIncrement() {
  resetOutput()
  testSpamMouseSum.value++
}

async function testSpamKey() {
  resetOutput()
  try {
    const r = await window.easykm.spamKeyPress('b', 100, 3000, 5000)
    lastResult.value = JSON.stringify(r)
  } catch (err) {
    showError(err)
  }
}
</script>

<template>
  <a-config-provider>
    <a-card title="EasyKM" style="width: 420px; margin: 24px;">
      <a-space direction="vertical" style="width: 100%;">
        <a-space wrap>
          <a-button type="primary" @click="refreshStatus">查询状态</a-button>
          <a-button @click="callInvoke('movemouseto', { x: 100, y: 100 })">鼠标移动到 100,100</a-button>
        </a-space>
        <a-space wrap>
          <a-button @click="testSpamMouse">鼠标连点测试</a-button>
          <a-button @click="testSpamMouseIncrement">{{ testSpamMouseSum }}</a-button>
          <a-button @click="testSpamKey">键盘连点测试</a-button>
          <a-input v-model="testSpamKeyInput" />
        </a-space>
        <a-tag v-if="status">后端就绪：{{ status.ready }}</a-tag>
        <pre v-if="lastResult" style="white-space: pre-wrap; word-break: break-all;">{{ lastResult }}</pre>
        <a-alert v-if="lastError" type="error" :message="lastError" show-icon />
      </a-space>
    </a-card>
  </a-config-provider>
</template>
