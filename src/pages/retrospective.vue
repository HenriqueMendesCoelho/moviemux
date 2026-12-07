<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import api from '~/core/http';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseCardImage from '~/core/components/BaseCardImage.vue';
import { useRuntimeConfig } from '#imports';
import { collectionPoster } from '~/modules/ranking/utils/collectionPoster';
import rankingService, { type RankingSummary } from '~/modules/ranking/services/RankingService';
import { readRetrospective, type Retrospective } from '~/modules/retrospective/contract';
import { useUserStore } from '~/core/stores/UserStore';
definePageMeta({ name: 'retrospective', layout: 'default', roles: ['ADM', 'USER'] });
const { t, n, locale } = useI18n();
useHead(() => ({ title: `MovieMux - ${t('retrospective.title')}` }));
const user = useUserStore();
const imageBase = String(useRuntimeConfig().public.tmdbImageBase || '');
const currentYear = new Date().getUTCFullYear();
const year = ref(String(currentYear)),
  scope = ref('me'),
  result = ref<Retrospective>(),
  error = ref(false),
  loading = ref(false),
  listError = ref(false);
const collections = ref<RankingSummary[]>([]);
const yearOptions = Array.from({ length: 10 }, (_, i) => ({
  value: String(currentYear - i),
  label: String(currentYear - i),
}));
const scopes = computed(() => [
  { value: 'me', label: t('retrospective.personal') },
  ...collections.value.map((c) => ({
    value: c.ranking_id,
    label: c.name || t('retrospective.collection'),
  })),
]);
let current: AbortController | undefined, listRequest: AbortController | undefined;
let generation = 0;
let mounted = false;
let resetting = false;
async function loadCollections() {
  listRequest?.abort();
  const req = new AbortController();
  listRequest = req;
  listError.value = false;
  collections.value = [];
  try {
    let after: string | undefined;
    const seen = new Set<string>();
    const rows: RankingSummary[] = [];
    for (let page = 0; page < 6; page++) {
      const res = await rankingService.list(after, req.signal, 100);
      if (req.signal.aborted) return;
      rows.push(
        ...res.items.filter((c) => !c.archived && (c.owned || c.capabilities.includes('READ'))),
      );
      if (!res.next_cursor) break;
      if (seen.has(res.next_cursor)) throw new Error('Invalid cursor');
      seen.add(res.next_cursor);
      after = res.next_cursor;
    }
    collections.value = rows;
  } catch {
    if (!req.signal.aborted) listError.value = true;
  }
}
async function read() {
  current?.abort();
  const req = new AbortController();
  current = req;
  const g = ++generation;
  result.value = undefined;
  error.value = false;
  loading.value = true;
  const s = scope.value,
    y = Number(year.value);
  try {
    const path = s === 'me' ? '/retrospectives/me' : `/retrospectives/collections/${s}`;
    const { data } = await api.get(path, { params: { year: y }, signal: req.signal });
    const parsed = readRetrospective(data, y, s === 'me' ? null : s);
    if (!parsed) throw new Error('Invalid retrospective');
    if (g === generation && !req.signal.aborted) result.value = parsed;
  } catch {
    if (g === generation && !req.signal.aborted) error.value = true;
  } finally {
    if (g === generation && !req.signal.aborted) loading.value = false;
  }
}
const peak = computed(() => Math.max(1, ...(result.value?.months.map((m) => m.count) || [])));
function monthName(month: number) {
  return new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2020, month - 1, 1)),
  );
}
function filmTitle(f: Retrospective['top_films'][number]) {
  return (
    (locale.value.startsWith('pt')
      ? f.portuguese_title || f.english_title
      : f.english_title || f.portuguese_title) || t('retrospective.untitled')
  );
}
watch(
  [scope, year],
  () => {
    if (mounted && !resetting && user.user.isLoged) void read();
  },
  { flush: 'sync' },
);
function resetAccount() {
  current?.abort();
  listRequest?.abort();
  generation++;
  result.value = undefined;
  collections.value = [];
  error.value = false;
  listError.value = false;
  loading.value = false;
  resetting = true;
  scope.value = 'me';
  resetting = false;
  if (mounted && user.user.isLoged) {
    void loadCollections();
    void read();
  }
}
watch([() => user.user.generation, () => user.user.isLoged], resetAccount, { flush: 'sync' });
onMounted(() => {
  mounted = true;
  resetAccount();
});
onBeforeUnmount(() => {
  mounted = false;
  current?.abort();
  listRequest?.abort();
  generation++;
});
</script>
<template>
  <main class="retro tw:mx-auto tw:max-w-6xl tw:space-y-5 tw:px-4 tw:py-6">
    <header class="mm-glass-panel tw:rounded-3xl tw:p-6 tw:sm:p-9">
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        <BaseIcon name="grid" /><span class="tw:text-sm tw:uppercase tw:tracking-widest">{{
          t('retrospective.eyebrow')
        }}</span>
      </div>
      <h1 class="tw:mt-3 tw:text-3xl tw:font-bold tw:sm:text-5xl">
        {{ t('retrospective.title') }} {{ year }}
      </h1>
      <p class="tw:mt-2 tw:opacity-75">{{ t('retrospective.subtitle') }}</p>
      <div class="tw:mt-6 tw:grid tw:gap-3 tw:sm:grid-cols-2">
        <BaseSelect
          v-model="scope"
          :label="t('retrospective.scope')"
          :options="scopes"
        /><BaseSelect v-model="year" :label="t('retrospective.year')" :options="yearOptions" />
      </div>
      <p v-if="listError" role="alert" class="tw:mt-3">
        {{ t('retrospective.collectionError') }}
        <button class="mm-button" @click="loadCollections">{{ t('retrospective.retry') }}</button>
      </p>
    </header>
    <p v-if="loading" role="status" class="mm-glass-panel tw:rounded-2xl tw:p-6">
      {{ t('retrospective.loading') }}
    </p>
    <p v-else-if="error" role="alert" class="mm-glass-panel tw:rounded-2xl tw:p-6">
      {{ t('retrospective.error') }}
      <button class="mm-button" @click="read">{{ t('retrospective.retry') }}</button>
    </p>
    <template v-else-if="result">
      <p v-if="result.partial" class="tw:rounded-xl tw:p-3 mm-glass-panel">
        {{ t('retrospective.partial') }}
      </p>
      <p v-if="!result.rating_count" class="mm-glass-panel tw:rounded-2xl tw:p-6">
        {{ t('retrospective.empty') }}
      </p>
      <section class="tw:grid tw:grid-cols-2 tw:gap-3 tw:lg:grid-cols-4">
        <div
          v-for="[label, value] in [
            [t('retrospective.films'), n(result.film_count)],
            [t('retrospective.ratings'), n(result.rating_count)],
            [
              t('retrospective.hours'),
              n(result.estimated_minutes / 60, { maximumFractionDigits: 1 }),
            ],
            [
              t('retrospective.average'),
              result.average_rating === null
                ? '–'
                : n(result.average_rating, { maximumFractionDigits: 2 }),
            ],
          ]"
          :key="label"
          class="mm-glass-panel tw:rounded-2xl tw:p-4"
        >
          <p class="tw:text-sm tw:opacity-80">{{ label }}</p>
          <p class="tw:mt-2 tw:break-words tw:text-2xl tw:font-bold">{{ value }}</p>
        </div>
      </section>
      <section class="mm-glass-panel tw:rounded-2xl tw:p-5">
        <h2 class="tw:text-xl tw:font-bold">{{ t('retrospective.monthly') }}</h2>
        <ul class="tw:mt-4 tw:space-y-3">
          <li
            v-for="m in result.months"
            :key="m.month"
            class="tw:grid tw:grid-cols-[3rem_minmax(0,1fr)_minmax(3rem,auto)] tw:items-center tw:gap-2 tw:text-sm"
          >
            <span>{{ monthName(m.month) }}</span>
            <div class="tw:rounded-full tw:bg-current/10 tw:h-3">
              <div
                class="retro-bar tw:rounded-full tw:h-3"
                :style="{ width: (m.count / peak) * 100 + '%' }"
              />
            </div>
            <span class="tw:text-end">{{ n(m.count) }}</span>
          </li>
        </ul>
      </section>
      <section v-if="result.top_films.length" class="mm-glass-panel tw:rounded-2xl tw:p-5">
        <h2 class="tw:text-xl tw:font-bold">{{ t('retrospective.topFilms') }}</h2>
        <ol class="tw:mt-3 tw:space-y-2">
          <li
            v-for="(film, i) in result.top_films"
            :key="film.movie_id"
            class="tw:flex tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:p-3"
            style="border-color: var(--mm-border)"
          >
            <span class="retro-rank">{{ i + 1 }}</span>
            <BaseCardImage
              :src="collectionPoster(film.poster_path, imageBase, 'w92')"
              :alt="filmTitle(film)"
              :animate="false"
              width="3.25rem"
              height="4.875rem"
              sizes="52px"
              class="tw:shrink-0"
            />
            <div class="tw:min-w-0 tw:flex-1">
              <p class="tw:break-words tw:font-semibold">{{ filmTitle(film) }}</p>
              <p class="tw:text-sm tw:opacity-75">
                {{ n(film.rating_count) }} {{ t('retrospective.ratings') }}
              </p>
            </div>
            <span class="tw:font-bold">{{
              n(film.average_rating, { maximumFractionDigits: 2 })
            }}</span>
          </li>
        </ol>
      </section>
      <p class="tw:text-sm tw:opacity-75">{{ t('retrospective.estimate') }}</p>
    </template>
  </main>
</template>
<style scoped>
.retro-bar {
  background: var(--mm-link);
}
.retro-rank {
  color: var(--mm-link);
  font-size: 1.25rem;
  font-weight: 700;
  min-width: 1.5rem;
}
</style>
