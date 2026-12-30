<script setup>
// 录制结束后的去向选择：生成新脚本（原逻辑）或写入应用内命令剪贴板供任意脚本粘贴。
import AppIcon from './AppIcon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, default: '' },
  commandCount: { type: Number, default: 0 },
  clipboardCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'create', 'clipboard'])
</script>

<template>
  <a-modal
    :open="props.open"
    title="录制完成，如何使用这些命令？"
    :width="480"
    :footer="null"
    :mask-closable="false"
    @cancel="emit('close')"
  >
    <div class="recording-choice-intro">
      共录制到 <strong>{{ props.commandCount }}</strong> 条命令<span v-if="props.name">（{{ props.name }}）</span>，请选择处理方式：
    </div>

    <div class="recording-choice-list">
      <button type="button" class="recording-choice-option" @click="emit('create')">
        <span class="recording-choice-icon"><AppIcon name="add" /></span>
        <span class="recording-choice-body">
          <span class="recording-choice-title">生成新的脚本文件</span>
          <span class="recording-choice-desc">和原本逻辑一致：自动创建并选中一个新脚本，包含录制得到的完整命令（含头部移动参数）。</span>
        </span>
      </button>

      <button type="button" class="recording-choice-option" @click="emit('clipboard')">
        <span class="recording-choice-icon"><AppIcon name="copy" /></span>
        <span class="recording-choice-body">
          <span class="recording-choice-title">保存到命令剪贴板（{{ props.clipboardCount }} 条）</span>
          <span class="recording-choice-desc">可直接粘贴到任意脚本的插入点（包括 if / 循环子块），命令会重新生成 ID；只粘贴实际的鼠键操作与必要等待，不会在头部添加全局设置。</span>
        </span>
      </button>
    </div>

    <div class="recording-choice-footer">
      <a-button @click="emit('close')">放弃本次录制</a-button>
    </div>
  </a-modal>
</template>

<style scoped>
.recording-choice-intro {
  margin-bottom: 14px;
  color: #595959;
  font-size: 13px;
}

.recording-choice-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.recording-choice-option {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border: 1px solid #d9d9d9;
  border-radius: 8px;
  background: #fff;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.recording-choice-option:hover {
  border-color: #1677ff;
  background: #f6fbff;
}

.recording-choice-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  background: #e6f4ff;
  color: #1677ff;
}

.recording-choice-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.recording-choice-title {
  color: #262626;
  font-size: 14px;
  font-weight: 600;
}

.recording-choice-desc {
  color: #8c8c8c;
  font-size: 12px;
  line-height: 1.6;
}

.recording-choice-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
