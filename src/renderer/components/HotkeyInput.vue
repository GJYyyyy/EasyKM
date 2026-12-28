<script setup>
import { computed } from 'vue'
import { message } from 'ant-design-vue'

// 全局快捷键编辑控件：修饰键（Ctrl/Alt/Shift 可叠加）+ 主键下拉。
// 继续兼容单 F 键（无修饰键只允许 F1–F12）；字母/数字主键必须至少选一个修饰键。
const props = defineProps({
  value: { type: String, default: '' },
  modifiers: { type: Array, default: () => ['Ctrl', 'Alt', 'Shift'] },
  keys: {
    type: Array,
    default: () => [
      ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
      ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
      ...'0123456789'.split(''),
    ],
  },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['change'])

const ORDERED_MODIFIERS = ['Ctrl', 'Alt', 'Shift']
const FUNCTION_KEY_RE = /^F(?:[1-9]|1[0-2])$/

function parseValue(text) {
  const raw = String(text || '').trim()
  const parts = raw.split('+').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) return { modifiers: [], key: 'F5' }
  const keyToken = parts.pop().toUpperCase()
  const keysUpper = new Set(props.keys.map((key) => String(key).toUpperCase()))
  const key = keysUpper.has(keyToken) ? keyToken : 'F5'
  const modifierSet = new Set()
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'ctrl' || lower === 'control' || lower === 'ctl') modifierSet.add('Ctrl')
    else if (lower === 'alt' || lower === 'option') modifierSet.add('Alt')
    else if (lower === 'shift') modifierSet.add('Shift')
  }
  return {
    modifiers: ORDERED_MODIFIERS.filter((modifier) => modifierSet.has(modifier)),
    key,
  }
}

const parsed = computed(() => parseValue(props.value))
const selectedModifiers = computed(() => new Set(parsed.value.modifiers))
const hasModifiers = computed(() => selectedModifiers.value.size > 0)

function isFunctionKey(key) {
  return FUNCTION_KEY_RE.test(String(key || '').toUpperCase())
}

function buildText(modifierSet, key) {
  const ordered = ORDERED_MODIFIERS.filter((modifier) => modifierSet.has(modifier))
  if (!ordered.length && !isFunctionKey(key)) return null
  return [...ordered, String(key).toUpperCase()].join('+')
}

function toggleModifier(modifier) {
  if (props.disabled) return
  const next = new Set(selectedModifiers.value)
  if (next.has(modifier)) next.delete(modifier)
  else next.add(modifier)
  const text = buildText(next, parsed.value.key)
  if (!text) {
    message.warning('字母/数字主键至少需要一个修饰键（Ctrl、Alt 或 Shift）')
    return
  }
  if (text !== props.value) emit('change', text)
}

function onKeyChange(key) {
  if (props.disabled) return
  const text = buildText(selectedModifiers.value, key)
  if (!text) {
    message.warning('字母/数字主键至少需要一个修饰键（Ctrl、Alt 或 Shift）')
    return
  }
  if (text !== props.value) emit('change', text)
}
</script>

<template>
  <div class="hotkey-input">
    <a-button
      v-for="modifier in modifiers"
      :key="modifier"
      size="small"
      :type="selectedModifiers.has(modifier) ? 'primary' : 'default'"
      :disabled="disabled"
      @click="toggleModifier(modifier)"
    >
      {{ modifier }}
    </a-button>
    <a-select
      :value="parsed.key"
      size="small"
      class="hotkey-key-select"
      :disabled="disabled"
      :dropdown-match-select-width="false"
      @change="onKeyChange"
    >
      <a-select-option
        v-for="key in keys"
        :key="key"
        :value="key"
        :disabled="!hasModifiers && !isFunctionKey(key)"
      >
        {{ key }}
      </a-select-option>
    </a-select>
  </div>
</template>

<style scoped>
.hotkey-input {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.hotkey-key-select {
  width: 92px;
}
</style>
