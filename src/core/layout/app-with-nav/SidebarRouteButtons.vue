<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { computed } from 'vue';
import { isTvEnabled } from '~/core/tv-availability';
import { useRecommendationUnread } from '~/modules/recommendations/unread';
import { rankingIdPattern } from '~/modules/ranking/services/RankingService';
const { t } = useI18n();
import { useUserStore } from '~/core/stores/UserStore';
import { isLegacyBoardPage } from '~/core/legacy-board-retirement';
import { useLegacyBoardAvailable } from '~/core/useLegacyBoardAvailable';
defineProps<{ showTextsSideBar?: boolean }>();
const user = useUserStore();
const { count: recommendationCount } = useRecommendationUnread();
const route = useRoute();
const legacyBoardAvailable = useLegacyBoardAvailable();
const tvEnabled = isTvEnabled(useRuntimeConfig().public.tvEnabled);
const statisticsDestination = computed(() => {
  const collection = route.path?.split('/')[3] || '';
  if (rankingIdPattern.test(collection) && route.path?.startsWith('/movies/collections/'))
    return { name: 'collection-statistics', params: { rankingId: collection } };
  return { name: 'collection-statistics-start' };
});
const contextualCollectionActive = computed(
  () =>
    (route.path === '/movies/collections' || route.path?.startsWith('/movies/collections/')) &&
    !route.path?.endsWith('/statistics'),
);
const links = [
  { name: 'tv-collections', label: 'tv.title', path: 'M3 5h18v14H3z M9 22h6 M12 19v3' },
  {
    name: 'collection-start',
    label: 'rankings.title',
    path: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  },
  {
    name: 'home',
    label: 'shell.home',
    path: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  },
  {
    name: 'movie-discover',
    label: 'shell.discover',
    path: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  },
  {
    name: 'movie-watchlist-list',
    label: 'shell.watchlists',
    path: 'M8 5h13 M8 12h13 M8 19h13 M3 5h.01 M3 12h.01 M3 19h.01',
  },
  { name: 'retrospective', label: 'retrospective.title', path: 'M4 20V10 M10 20V4 M16 20v-7 M22 20V7' },
  { name: 'recommendations', label: 'recommendations.title', path: 'M3 5h18v13H3z M3 6l9 7 9-7' },
  {
    name: 'friends',
    label: 'friendships.title',
    path: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M17 11a4 4 0 0 1 0-8 M22 21v-2a4 4 0 0 0-3-3.9',
  },
  { name: 'movie-charts', label: 'shell.statistics', path: 'M4 20V10 M10 20V4 M16 20v-7 M22 20V7' },
  {
    name: 'collection-statistics-start',
    label: 'shell.statistics',
    path: 'M4 20V10 M10 20V4 M16 20v-7 M22 20V7',
  },
  { name: 'add', label: 'shell.addMovie', path: 'M12 5v14 M5 12h14' },
  {
    name: 'adm',
    label: 'shell.admin',
    path: 'M12 3l9 4v6c0 5-9 9-9 9S3 18 3 13V7z M9 12l2 2 4-4',
    admin: true,
  },
].filter(
  (link) =>
    (tvEnabled || link.name !== 'tv-collections') &&
    (legacyBoardAvailable || !isLegacyBoardPage(link.name)) &&
    (!legacyBoardAvailable || link.name !== 'collection-statistics-start'),
);
</script>
<template>
  <nav :aria-label="t('shell.navigation')">
    <template v-for="link in links" :key="link.name"
      ><NuxtLink
        v-if="
          (!link.admin || user.isAdmin) &&
          (!['recommendations', 'friends', 'retrospective'].includes(link.name) || user.user.isLoged)
        "
        :to="
          link.name === 'collection-statistics-start' ? statisticsDestination : { name: link.name }
        "
        class="mm-nav-link"
        :aria-label="
          link.name === 'recommendations' && recommendationCount
            ? t('recommendations.unreadLabel', { count: recommendationCount })
            : undefined
        "
        :class="{
          'mm-nav-context-active': link.name === 'collection-start' && contextualCollectionActive,
        }"
        :aria-current="
          link.name === 'collection-start' && contextualCollectionActive ? 'location' : undefined
        "
        ><svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path :d="link.path" /></svg
        >{{ t(link.label)
        }}<small
          v-if="link.name === 'recommendations' && recommendationCount"
          class="mm-recommendation-nav-count"
          aria-hidden="true"
          >{{ recommendationCount > 99 ? '99+' : recommendationCount }}</small
        ></NuxtLink
      ></template
    >
  </nav>
</template>

<style scoped>
.mm-recommendation-nav-count {
  margin-inline-start: auto;
  min-width: 1.5rem;
  padding: 0.12rem 0.4rem;
  border: 1px solid var(--mm-tint-border);
  border-radius: 999px;
  background: var(--mm-tint);
  color: var(--mm-link);
  text-align: center;
  font-size: 0.72rem;
  font-weight: 700;
}
</style>
