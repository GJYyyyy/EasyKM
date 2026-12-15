<script setup>
defineProps({
  modelValue: { type: [Number, String], default: 0 },
  min: { type: Number, default: 0 },
  max: { type: Number, default: undefined },
  disabled: { type: Boolean, default: false },
})
defineEmits(['update:modelValue'])
</script>

<template>
  <a-input-number
    :value="modelValue"
    :min="min"
    :max="max"
    :precision="0"
    :disabled="disabled"
    addon-after="毫秒"
    style="width: 100%"
    @update:value="$emit('update:modelValue', $event)"
  />
</template>
