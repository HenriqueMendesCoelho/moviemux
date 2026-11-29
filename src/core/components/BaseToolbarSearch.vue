<script setup lang="ts">
import BaseIcon from './BaseIcon.vue';
import { nextTick, ref } from 'vue';
import '~/core/ui/filter-toolbar.css';

defineProps<{
  id: string;
  label: string;
  hasValue?: boolean;
  clearLabel?: string;
  submitLabel?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ clear: [] }>();
const control = ref<HTMLElement>();
async function clear() {
  emit('clear');
  await nextTick();
  control.value?.querySelector('input')?.focus();
}
</script>

<template>
  <div class="mm-search-field mm-toolbar-search">
    <label class="mm-toolbar-label" :for="id">{{ label }}</label>
    <div ref="control" class="mm-toolbar-search-control">
      <slot />
      <button
        v-if="hasValue && clearLabel"
        type="button"
        class="mm-search-clear"
        :aria-label="clearLabel"
        :disabled="disabled"
        @click="clear"
      >
        <BaseIcon name="close" />
      </button>
      <button
        v-if="submitLabel"
        type="submit"
        class="mm-search-submit"
        :aria-label="submitLabel"
        :disabled="disabled"
      >
        <BaseIcon name="search" />
      </button>
      <span v-else class="mm-search-indicator" aria-hidden="true">
        <BaseIcon name="search" />
      </span>
    </div>
    <slot name="suggestions" />
  </div>
</template>
