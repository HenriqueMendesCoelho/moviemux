<script setup lang="ts">
const props = defineProps<{
  modelValue: number | null;
  label: string;
  disabled?: boolean;
  allowDeselect?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [score: number | null] }>();
function choose(score: number) {
  if (props.disabled) return;
  emit('update:modelValue', props.allowDeselect && props.modelValue === score ? null : score);
}
</script>
<template>
  <div class="mm-score-options" role="group" :aria-label="label">
    <button
      v-for="score in 11"
      :key="score"
      type="button"
      class="mm-score-option"
      :aria-pressed="modelValue === score - 1"
      :disabled="disabled"
      @click="choose(score - 1)"
    >
      {{ score - 1 }}
    </button>
  </div>
</template>
<style scoped>
.mm-score-options {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}
.mm-score-option {
  min-width: 0;
  min-height: 44px;
  padding: 4px;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  background: var(--mm-raised);
  color: var(--mm-text);
  font-weight: 700;
  cursor: pointer;
}
.mm-score-option[aria-pressed='true'] {
  color: var(--mm-link);
  border-color: var(--mm-link);
  background: var(--mm-surface);
}
.mm-score-option:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
.mm-score-option:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
@media (max-width: 420px) {
  .mm-score-options {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
