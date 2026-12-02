<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuntimeConfig } from '#imports';
import BaseCardImage from '~/core/components/BaseCardImage.vue';
import BaseContextMenu from '~/core/components/BaseContextMenu.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { showError, showSuccess } from '~/core/utils/NotificationUtils';
import DateUtils from '~/core/utils/DateUtils';
import { ratingTone } from '~/core/utils/RatingUtils';
import { entryTitle } from '../services/RankingCatalogService';
import { formatRatingMean } from '../utils/formatRatingMean';
import { collectionPoster } from '../utils/collectionPoster';
import type { LibraryCard } from '../utils/collectionLibraryContract';
const props = defineProps<{
  film: LibraryCard;
  rankingId: string;
  recent?: boolean;
  canRemove?: boolean;
}>();
const emit = defineEmits<{ remove: [film: LibraryCard] }>();
const { t, locale } = useI18n();
const badgeOpen = ref(false);
const badgeId = useId();
const title = computed(() => entryTitle(props.film, locale.value, t('rankingDetail.untitled')));
const poster = computed(() =>
  collectionPoster(props.film.url_image, String(useRuntimeConfig().public.tmdbImageBase || '')),
);
const href = computed(() => `/movies/collections/${props.rankingId}/films/${props.film.entry_id}`);
async function copyLink() {
  try {
    await navigator.clipboard.writeText(new URL(href.value, window.location.origin).href);
    showSuccess(() => t('catalog.linkCopied'));
  } catch {
    showError(() => t('catalog.copyFailed'));
  }
}
const revealedVotes = computed(() => BigInt(props.film.rating_votes));
const mean = computed(() =>
  formatRatingMean(BigInt(props.film.rating_total), revealedVotes.value, locale.value),
);
function partialLabel() {
  if (revealedVotes.value === 0n)
    return t(props.film.partial ? 'rankingDetail.unratedPartial' : 'rankingDetail.unrated');
  return props.film.partial ? t('rankingDetail.partialMean') : t('rankingDetail.mean');
}
const tone = computed(() =>
  ratingTone(
    revealedVotes.value ? Number(props.film.rating_total) / Number(props.film.rating_votes) : 0,
  ),
);
</script>
<template>
  <article class="mm-poster-card" :class="{ 'mm-recent-card': recent }">
    <div class="mm-card-poster-wrap">
      <NuxtLink :to="href" :prefetch="false" class="mm-poster-link">
        <BaseCardImage :src="poster" :alt="title" :animate="!recent" />
      </NuxtLink>
      <template v-if="!recent">
        <button
          class="mm-rating-info"
          type="button"
          :aria-label="t('rankingDetail.ratingBadgeHelp')"
          :aria-expanded="badgeOpen"
          :aria-describedby="badgeId"
          @click="badgeOpen = !badgeOpen"
          @blur="badgeOpen = false"
          @keydown.esc.stop="badgeOpen = false"
        >
          <span v-if="revealedVotes > 0n" class="mm-rating" :class="'mm-rating-' + tone">{{
            '★ ' + mean
          }}</span>
          <span v-else class="mm-badge">{{ t('catalog.unrated') }}</span>
          <span
            :id="badgeId"
            class="mm-rating-tooltip mm-popup-surface"
            :class="{ 'mm-rating-tooltip-open': badgeOpen }"
            role="tooltip"
          >
            {{ partialLabel() }}<template v-if="revealedVotes > 0n">: {{ mean }}</template> ·
            {{
              t('rankingDetail.revealedVoteCount', { count: revealedVotes.toLocaleString(locale) })
            }}
            ·
            {{ t('rankingDetail.roundCount', { count: film.round_count }) }}
          </span>
        </button>
        <span v-if="film.round_count > 1" class="mm-round-count">{{
          t('rankingDetail.roundCount', { count: film.round_count })
        }}</span>
      </template>
    </div>
    <div class="mm-card-footer">
      <NuxtLink :to="href" :prefetch="false" class="mm-poster-link">
        <h3 :title="title">{{ title }}</h3>
        <p v-if="!recent && film.release_date">
          {{ DateUtils.toLocaleDateStringLong(new Date(film.release_date + 'T12:00:00'), locale) }}
        </p>
      </NuxtLink>
      <BaseContextMenu :label="t('catalog.optionsOf', { title })" :title="title">
        <button type="button" @click.prevent="copyLink">
          <BaseIcon name="share" />{{ t('catalog.copyMovieLink') }}
        </button>
        <NuxtLink :to="href" :prefetch="false" target="_blank" rel="noopener noreferrer"
          ><BaseIcon name="arrow" />{{ t('catalog.openNewTab') }}</NuxtLink
        >
        <button
          v-if="canRemove"
          type="button"
          class="mm-danger-action mm-context-danger"
          @click="emit('remove', film)"
        >
          <BaseIcon name="trash" />{{ t('rankingEntryRecovery.removeConfirm') }}
        </button>
      </BaseContextMenu>
    </div>
  </article>
</template>
<style scoped>
.mm-poster-card {
  min-width: 0;
  position: relative;
}
.mm-poster-link {
  display: block;
  text-decoration: none;
  color: inherit;
}
.mm-poster-link h3 {
  font-size: 1rem;
  margin: 0 0 5px;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.mm-recent-card h3 {
  font-size: 0.9rem;
  margin: 0;
}
.mm-poster-link p {
  font-size: 0.8rem;
  opacity: 0.6;
}
.mm-card-footer {
  display: flex;
  align-items: start;
  gap: 4px;
  margin-top: 10px;
}
.mm-card-footer > a {
  flex: 1;
  min-width: 0;
}
.mm-card-footer :deep(details) {
  flex-shrink: 0;
  margin: 0;
}
.mm-card-footer :deep(summary) {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  padding-inline: 0;
  width: 44px;
}
.mm-card-poster-wrap {
  position: relative;
}
.mm-rating-info {
  position: absolute;
  top: 4px;
  left: 4px;
  min-width: 44px;
  min-height: 44px;
  padding: 6px;
  background: transparent;
  border: 0;
  display: grid;
  place-items: center;
  color: inherit;
  cursor: pointer;
  z-index: 2;
}
.mm-rating-info:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
  border-radius: 8px;
}
.mm-rating-tooltip {
  position: absolute;
  top: 100%;
  left: 6px;
  width: min(11rem, 48vw);
  max-width: calc(100vw - 32px);
  padding: 9px;
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  color: var(--mm-text);
  font-weight: 400;
  font-size: 0.76rem;
  text-align: start;
  line-height: 1.45;
  box-shadow: 0 4px 20px #0004;
  display: none;
}
.mm-rating-tooltip.mm-rating-tooltip-open,
.mm-rating-info:focus-visible .mm-rating-tooltip {
  display: block;
}
@media (hover: hover) and (pointer: fine) {
  .mm-rating-info:hover .mm-rating-tooltip {
    display: block;
  }
}
.mm-rating,
.mm-badge {
  white-space: nowrap;
  background: rgba(9, 16, 23, 0.84);
  color: #fff;
  padding: 6px 9px;
  border-radius: 9px;
  backdrop-filter: blur(8px);
  font-size: 0.7rem;
}
.mm-rating {
  color: #ffc66d;
  font-weight: 700;
  font-size: 0.85rem;
}
.mm-rating-perfect {
  color: #00f6ff;
}
.mm-rating-good {
  color: #86efac;
}
.mm-rating-low {
  color: #fca5a5;
}
.mm-round-count {
  pointer-events: none;
  position: absolute;
  right: 10px;
  bottom: 10px;
  font-size: 0.7rem;
  color: #fff;
  background: #111c;
  padding: 5px 8px;
  border-radius: 6px;
}
</style>
