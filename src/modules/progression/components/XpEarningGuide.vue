<script setup lang="ts">
import { useI18n } from 'vue-i18n';

// Only show the extra earning actions after the caller has confirmed that the backend supports them.
defineProps<{ extraEarningAvailable?: boolean }>();
const { t } = useI18n();
</script>

<template>
  <details class="mm-card tw:relative tw:mb-4 tw:rounded-xl tw:px-4 tw:py-3">
    <summary class="tw:cursor-pointer tw:font-semibold">{{ t('progression.guideTitle') }}</summary>
    <ul class="mm-muted tw:mb-0 tw:mt-2 tw:grid tw:gap-1 tw:ps-5 tw:text-sm">
      <li>{{ t('progression.guideDiscover') }}</li>
      <li>{{ t('progression.guideRate') }}</li>
      <li>{{ t('progression.guideCollection') }}</li>
      <template v-if="extraEarningAvailable">
        <li>{{ t('progression.guideComment') }}</li>
        <li>{{ t('progression.guideWatchlist') }}</li>
      </template>
    </ul>
  </details>
</template>
