<template>
  <button
    type="button"
    class="mm-button mm-density-toggle tw:flex tw:items-center tw:shrink-0 tw:justify-center tw:gap-1.5"
    :aria-label="t(action)"
    :title="t(action)"
    :aria-pressed="modelValue === 'compact'"
    @click="emit('update:modelValue', modelValue === 'compact' ? 'comfortable' : 'compact')"
  >
    <BaseIcon class="mm-density-icon" name="grid" aria-hidden="true" />
    <span class="mm-density-full">{{ t(action) }}</span
    ><span class="mm-density-short">{{ t(shortAction) }}</span>
  </button>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseIcon from './BaseIcon.vue';
import type { FilmCardDensity } from '~/core/composables/useFilmCardDensity';
const props = defineProps<{ modelValue: FilmCardDensity }>();
const emit = defineEmits<{ 'update:modelValue': [value: FilmCardDensity] }>();
const { t } = useI18n();
const action = computed(() =>
  props.modelValue === 'compact' ? 'catalog.comfortableView' : 'catalog.compactView',
);
const shortAction = computed(() =>
  props.modelValue === 'compact' ? 'catalog.comfortableViewShort' : 'catalog.compactViewShort',
);
</script>
<style scoped>
.mm-density-toggle {
  min-height: 44px;
  white-space: nowrap;
}
.mm-density-icon {
  width: 16px;
  height: 16px;
}
.mm-density-short {
  display: none;
}
@media (max-width: 700px) {
  .mm-density-toggle {
    padding: 6px 10px;
    font-size: 0.82rem;
  }
  .mm-density-full {
    display: none;
  }
  .mm-density-short {
    display: inline;
  }
}
@media (max-width: 360px) {
  .mm-density-toggle {
    width: 44px;
    padding: 0;
  }
  .mm-density-short {
    display: none;
  }
}
</style>
