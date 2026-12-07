<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseCardImage from '~/core/components/BaseCardImage.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import RecommendMediaButton from '~/modules/recommendations/components/RecommendMediaButton.vue';
import { tmdbImageUrl } from '~/modules/movie/utils/MovieStateUtils';
import type { Series } from './contract';

const props = defineProps<{ series: Series; to?: string; canAdd?: boolean; busy?: boolean }>();
const emit = defineEmits<{ add: [] }>();
const { t } = useI18n();
const imageBase = String(useRuntimeConfig().public.tmdbImageBase || '');
const poster = computed(() =>
  tmdbImageUrl(imageBase, props.series.poster_path ?? undefined, 'w342'),
);
const year = computed(() => props.series.first_air_date?.slice(0, 4));
</script>
<template>
  <article class="tw:min-w-0 tw:grid tw:content-start tw:gap-2">
    <NuxtLink v-if="to" :to="to" class="tw:block tw:min-w-0">
      <BaseCardImage :src="poster" :alt="series.name" />
      <h3 class="tw:mt-2 tw:break-words">{{ series.name }}</h3>
    </NuxtLink>
    <div v-else>
      <BaseCardImage :src="poster" :alt="series.name" :animate="false" />
      <h3 class="tw:mt-2 tw:break-words">{{ series.name }}</h3>
    </div>
    <small v-if="year" class="mm-muted">{{ year }}</small>
    <div class="tw:flex tw:flex-wrap tw:gap-1">
      <RecommendMediaButton
        media-type="TV"
        :tmdb-id="series.tmdb_id"
        :title="series.name"
        :poster="series.poster_path"
        icon-only
      />
      <button
        v-if="canAdd"
        type="button"
        class="mm-button mm-button-primary tw:!w-11 tw:!h-11 tw:!p-0"
        :disabled="busy"
        :aria-label="t('tv.add')"
        :title="t('tv.add')"
        @click="emit('add')"
      >
        <BaseIcon name="plus" aria-hidden="true" />
      </button>
    </div>
  </article>
</template>
