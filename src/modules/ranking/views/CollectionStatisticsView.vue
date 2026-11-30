<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import { useCollectionRealtime } from '../composables/useCollectionRealtime';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
import BaseLoadingState from '~/core/components/BaseLoadingState.vue';
import StatisticsLoadingState from '~/modules/movie-charts/components/StatisticsLoadingState.vue';
import MovieSixMonthsAgoChart from '~/modules/movie-charts/components/MovieSixMonthsAgoChart.vue';
import MovieByGenderChart from '~/modules/movie-charts/components/MovieByGenderChart.vue';
import { formatRating, formatDuration } from '~/modules/movie-charts/utils/statisticsComparison';
import statistics from '../services/CollectionStatisticsService';
import catalog from '../services/RankingCatalogService';
import type { CollectionStatistics } from '../utils/collectionStatisticsContract';
const props = defineProps<{ rankingId: string }>();
const { t, locale, te } = useI18n();
const user = useUserStore();
const name = ref('');
const data = ref<CollectionStatistics>();
const loading = ref(false);
const error = ref(false);
const href = computed(() => '/movies/collections/' + props.rankingId);
let request: AbortController | undefined;
let generation = 0;
let mounted = false;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let lastRefreshAt = 0;
const cards = computed(() =>
  data.value
    ? [
        {
          label: 'collectionStatistics.movies',
          value: data.value.totalMovies.toLocaleString(locale.value),
          icon: 'film',
        },
        {
          label: 'collectionStatistics.runtime',
          value: formatDuration(data.value.totalRuntime, locale.value),
          icon: 'clock',
        },
        {
          label: 'collectionStatistics.rating',
          value: formatRating(data.value.averageRating, locale.value),
          icon: 'star',
        },
      ]
    : [],
);
const charts = computed(() =>
  data.value
    ? {
        total_number_of_movies: data.value.totalMovies,
        average_rate: data.value.averageRating ?? 0,
        average_runtime: data.value.averageRuntime ?? 0,
        movies_six_months_ago: Object.fromEntries(
          data.value.moviesByMonth.map((row) => [row.month, row.count]),
        ),
        movies_by_gender: Object.fromEntries(
          data.value.moviesByGenre.map((row) => {
            const key = 'catalog.genre.' + row.tmdbId;
            return [row.tmdbId && te(key) ? t(key) : row.name, row.count];
          }),
        ),
      }
    : undefined,
);
const personal = computed(() => data.value?.personal);
async function refresh(background = false, realtime = false) {
  if (
    !user.user.isLoged ||
    loading.value ||
    (background && !realtime && Date.now() - lastRefreshAt < 1_000)
  )
    return false;
  lastRefreshAt = Date.now();
  const scope = generation;
  request?.abort();
  const req = new AbortController();
  request = req;
  loading.value = true;
  if (!background) error.value = false;
  try {
    const [summary, result] = await Promise.all([
      catalog.summary(props.rankingId, req.signal),
      statistics.read(props.rankingId, req.signal),
    ]);
    if (scope !== generation || req.signal.aborted) return;
    if (!summary.capabilities.includes('READ')) {
      data.value = undefined;
      name.value = '';
      throw new Error('No access');
    }
    name.value = summary.name ?? '';
    data.value = result;
    error.value = false;
  } catch (err) {
    if (scope === generation && !req.signal.aborted) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403 || status === 404) {
        data.value = undefined;
        name.value = '';
      }
      if (!background || !data.value) error.value = true;
    }
  } finally {
    if (scope === generation && !req.signal.aborted) {
      loading.value = false;
      lastRefreshAt = Date.now();
    }
  }
}
function clear() {
  generation++;
  lastRefreshAt = 0;
  request?.abort();
  data.value = undefined;
  name.value = '';
  error.value = false;
  loading.value = false;
}
watch(
  [() => props.rankingId, () => user.user.id, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    if (mounted) void refresh();
  },
  { flush: 'sync' },
);
function pollVisible() {
  if (mounted && document.visibilityState === 'visible') return refresh(true);
}
useCollectionRealtime(
  computed(() => (data.value ? props.rankingId : null)),
  () => refresh(true, true),
);
onMounted(() => {
  mounted = true;
  void refresh();
  pollTimer = setInterval(pollVisible, 30_000);
  window.addEventListener('focus', pollVisible);
  document.addEventListener('visibilitychange', pollVisible);
});
onBeforeUnmount(() => {
  mounted = false;
  clearInterval(pollTimer);
  window.removeEventListener('focus', pollVisible);
  document.removeEventListener('visibilitychange', pollVisible);
  clear();
});
</script>
<template>
  <BaseContainerMain>
    <NuxtLink :to="href" class="mm-contextual-back mm-stats-back"
      ><BaseIcon name="chevron-left" /> {{ name || t('catalog.collection') }}</NuxtLink
    >
    <header class="mm-stats-heading">
      <div>
        <p class="mm-stats-eyebrow">{{ t('collectionStatistics.eyebrow') }}</p>
        <h1>{{ t('library.statistics') }}</h1>
        <p class="mm-muted">{{ t('collectionStatistics.caption') }}</p>
      </div>
      <button class="mm-button" :disabled="loading" @click="refresh()">
        {{ loading ? t('library.refreshing') : t('library.refresh') }}
      </button>
    </header>
    <p v-if="error" role="alert">{{ t('collectionStatistics.loadFailed') }}</p>
    <StatisticsLoadingState v-if="loading && !data" part="summary" />
    <template v-if="data">
      <div class="mm-stats-grid">
        <article v-for="card in cards" :key="card.label" class="mm-stat-card mm-glass-panel">
          <span class="mm-stat-label">{{ t(card.label) }}</span>
          <strong
            >{{ card.value
            }}<small v-if="card.icon === 'star' && data.averageRating !== null">
              / 10</small
            ></strong
          >
          <small v-if="card.icon === 'star'">{{
            t('collectionStatistics.ratingCount', { count: data.ratingCount })
          }}</small>
        </article>
      </div>
      <div class="mm-stats-charts">
        <div class="mm-stats-column">
          <section class="mm-stat-card mm-glass-panel">
            <ClientOnly>
              <MovieSixMonthsAgoChart :charts-data="charts" />
              <template #fallback
                ><BaseLoadingState :label="t('library.loadingChart')"
                  ><BaseSkeleton shape="block" height="18rem" /></BaseLoadingState
              ></template>
            </ClientOnly>
          </section>
          <section v-if="personal" class="mm-stat-card mm-glass-panel mm-personal">
            <h2>{{ t('collectionStatistics.personalTitle') }}</h2>
            <p class="mm-muted">{{ t('collectionStatistics.personalCaption') }}</p>
            <h3>{{ t('library.averageRating') }}</h3>
            <div class="mm-stats-compare">
              <div>
                <span>{{ t('library.you') }}</span
                ><strong>{{ formatRating(personal.averageRating, locale) }}</strong>
              </div>
              <div>
                <span>{{ t('catalog.collection') }}</span
                ><strong>{{ formatRating(data.averageRating, locale) }}</strong>
              </div>
            </div>
            <h3>{{ t('library.averageDuration') }}</h3>
            <div class="mm-stats-compare">
              <div>
                <span>{{ t('library.you') }}</span
                ><strong>{{ formatDuration(personal.averageRuntime, locale) }}</strong>
              </div>
              <div>
                <span>{{ t('catalog.collection') }}</span
                ><strong>{{ formatDuration(data.averageRuntime, locale) }}</strong>
              </div>
            </div>
            <dl class="mm-stats-totals">
              <div>
                <dt>{{ t('library.yourRatings') }}</dt>
                <dd>{{ personal.ratingCount.toLocaleString(locale) }}</dd>
              </div>
              <div>
                <dt>{{ t('library.yourMovies') }}</dt>
                <dd>{{ personal.moviesAdded.toLocaleString(locale) }}</dd>
              </div>
              <div>
                <dt>{{ t('library.yourRuntime') }}</dt>
                <dd>{{ formatDuration(personal.totalRuntime, locale) }}</dd>
              </div>
            </dl>
          </section>
        </div>
        <section class="mm-stat-card mm-glass-panel">
          <MovieByGenderChart :charts-data="charts" />
        </section>
      </div>
    </template>
    <div v-else-if="loading" class="mm-stats-charts">
      <div class="mm-stats-column">
        <StatisticsLoadingState part="monthly" />
        <section
          class="mm-stat-card mm-glass-panel mm-personal-skeleton"
          :aria-label="t('library.loadingPersonal')"
        >
          <BaseSkeleton width="50%" height="1.2rem" />
          <BaseSkeleton shape="block" height="5rem" />
          <BaseSkeleton shape="block" height="5rem" />
          <BaseSkeleton shape="block" height="4rem" />
        </section>
      </div>
      <StatisticsLoadingState part="genres" />
    </div>
  </BaseContainerMain>
</template>
<style scoped>
.mm-stats-back {
  margin-bottom: 18px;
}
.mm-stats-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.mm-stats-heading h1 {
  font-size: clamp(1.7rem, 3vw, 2.3rem);
  margin: 0;
}
.mm-stats-eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--mm-muted);
  margin: 0 0 8px;
}
.mm-stats-heading p:last-child,
.mm-personal p {
  margin: 8px 0 0;
  line-height: 1.5;
}
.mm-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin: 24px 0;
}
.mm-stat-card {
  min-width: 0;
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  padding: 20px;
}
.mm-stat-label,
.mm-stat-card small,
.mm-stats-compare span,
dt {
  color: var(--mm-muted);
  font-size: 0.85rem;
}
.mm-stats-grid strong,
.mm-stats-compare strong {
  display: block;
  font-size: clamp(1.3rem, 2.7vw, 2rem);
  margin-top: 8px;
  overflow-wrap: anywhere;
}
.mm-stats-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
  align-items: start;
}
.mm-personal-skeleton {
  display: grid;
  gap: 16px;
}
.mm-stats-column {
  display: grid;
  gap: 24px;
  min-width: 0;
}
.mm-personal h2 {
  margin: 0;
  font-size: 1.1rem;
}
.mm-personal h3 {
  margin: 24px 0 12px;
  font-size: 0.9rem;
}
.mm-stats-compare {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.mm-stats-compare > div {
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  padding: 14px;
  min-width: 0;
}
.mm-stats-totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 24px 0 0;
  border-top: 1px solid var(--mm-border);
  padding-top: 20px;
}
dd {
  font-weight: 700;
  margin: 8px 0 0;
  overflow-wrap: anywhere;
}
@media (max-width: 850px) {
  .mm-stats-charts {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 500px) {
  .mm-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .mm-stats-grid > :last-child {
    grid-column: 1/-1;
  }
  .mm-stat-card {
    padding: 14px;
  }
}
</style>
