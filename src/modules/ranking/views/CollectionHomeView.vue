<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave } from 'vue-router';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseMultiSelect from '~/core/components/BaseMultiSelect.vue';
import '~/core/ui/filter-toolbar.css';
import CollectionPosterCard from '../components/CollectionPosterCard.vue';
import CollectionSwitcher from '../components/CollectionSwitcher.vue';
import library from '../services/CollectionLibraryService';
import catalog, { entryTitle } from '../services/RankingCatalogService';
import type {
  CollectionOrder,
  LibraryCard,
  LibraryGenre,
} from '../utils/collectionLibraryContract';
const props = defineProps<{ rankingId: string }>();
const { t, n, te, locale } = useI18n();
const user = useUserStore();
const name = ref<string | null>(null),
  authorized = ref(false),
  canAdd = ref(false);
const cards = ref<LibraryCard[]>([]),
  recent = ref<LibraryCard[]>([]),
  genreOptions = ref<LibraryGenre[]>([]);
const total = ref(0),
  page = ref(1),
  loading = ref(false),
  recentLoading = ref(false),
  error = ref(false),
  recentError = ref(false);
const title = ref(''),
  selectedGenres = ref<number[]>([]),
  sort = ref<CollectionOrder>('TITLE_ASC');
const density = ref<'comfortable' | 'compact'>('comfortable');
function viewPreferenceKey() {
  return 'moviemux:collection-view:' + user.user.id + ':' + props.rankingId;
}
function restoreViewPreferences() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    const value = JSON.parse(localStorage.getItem(viewPreferenceKey()) || 'null');
    if (value && sortOptions.value.some((option) => option.value === value.sort))
      sort.value = value.sort;
    density.value = value?.density === 'compact' ? 'compact' : 'comfortable';
  } catch {
    /* optional local display preference */
  }
}
function saveViewPreferences() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    localStorage.setItem(
      viewPreferenceKey(),
      JSON.stringify({ sort: sort.value, density: density.value }),
    );
  } catch {
    /* optional */
  }
}
const showRecent = ref(true),
  showAllRecent = ref(false);
const loadTarget = ref<HTMLElement>();
const recentStrip = ref<HTMLElement>();
function scrollRecent(direction: number) {
  const strip = recentStrip.value;
  if (!strip) return;
  strip.scrollBy({
    left: direction * Math.max(100, strip.clientWidth * 0.8),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
const activeFilters = computed(() => appliedTitle.value !== '' || activeGenres.value.length > 0);
const appliedTitle = ref('');
const activeGenres = ref<number[]>([]);
function removeGenre(id: number) {
  selectedGenres.value = selectedGenres.value.filter((value) => value !== id);
  void search();
}
function genreName(id: number) {
  const genre = genreOptions.value.find((item) => item.id === id);
  return genre?.tmdb_id && te('catalog.genre.' + genre.tmdb_id)
    ? t('catalog.genre.' + genre.tmdb_id)
    : (genre?.name ?? String(id));
}
const suggestions = ref<LibraryCard[]>([]),
  suggestionsFocused = ref(false),
  selectedSuggestion = ref(-1);
const showSuggestions = computed(
  () => suggestionsFocused.value && title.value.trim() !== '' && suggestions.value.length > 0,
);
let suggestionRequest: AbortController | undefined,
  suggestionTimer: ReturnType<typeof setTimeout> | undefined;
function resetSuggestions() {
  clearTimeout(suggestionTimer);
  suggestionRequest?.abort();
  suggestions.value = [];
  selectedSuggestion.value = -1;
}
function chooseSuggestion(value: LibraryCard) {
  title.value = entryTitle(value, locale.value, t('rankingDetail.untitled'));
  suggestionsFocused.value = false;
  resetSuggestions();
  void search();
}
function moveSuggestion(offset: number) {
  if (!showSuggestions.value) return;
  selectedSuggestion.value =
    selectedSuggestion.value === -1
      ? offset > 0
        ? 0
        : suggestions.value.length - 1
      : (selectedSuggestion.value + offset + suggestions.value.length) % suggestions.value.length;
}
function submitSearch() {
  const item = showSuggestions.value ? suggestions.value[selectedSuggestion.value] : undefined;
  if (item) chooseSuggestion(item);
  else {
    suggestionsFocused.value = false;
    resetSuggestions();
    void search();
  }
}
watch(title, (value) => {
  resetSuggestions();
  if (!authorized.value || !active || !value.trim()) return;
  const scope = generation,
    id = props.rankingId;
  suggestionTimer = setTimeout(async () => {
    const req = new AbortController();
    suggestionRequest = req;
    try {
      const result = await library.browse(
        id,
        {
          title: value.trim(),
          genres: [...selectedGenres.value],
          sort: 'TITLE_ASC',
          size: 6,
          page: 1,
          language: locale.value,
        },
        req.signal,
      );
      if (scope === generation && !req.signal.aborted && active && title.value === value)
        suggestions.value = result.items;
    } catch (err) {
      if (scope === generation && !req.signal.aborted) accessLost(err);
    }
  }, 300);
});
let observer: IntersectionObserver | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let pollRequest: AbortController | undefined;
const updatedNotice = ref(false);
async function pollVisibleLibrary() {
  if (
    !active ||
    !authorized.value ||
    loading.value ||
    pollRequest ||
    !user.user.isLoged ||
    document.visibilityState !== 'visible'
  )
    return;
  const scope = generation,
    previousRequest = request;
  const req = new AbortController();
  pollRequest = req;
  try {
    const summary = await catalog.summary(props.rankingId, req.signal);
    if (scope !== generation || !active || req.signal.aborted || request !== previousRequest)
      return;
    if (!summary.capabilities.includes('READ')) {
      clear();
      error.value = true;
      return;
    }
    name.value = summary.name;
    canAdd.value = summary.capabilities.includes('ADD_ENTRY');
    void refreshRecent();
    const result = await library.browse(
      props.rankingId,
      { ...applied, page: 1, size: 30, language: locale.value },
      req.signal,
    );
    if (scope !== generation || !active || req.signal.aborted || request !== previousRequest)
      return;
    if (page.value === 1) {
      cards.value = result.items;
      total.value = result.total;
      genreOptions.value = result.genres;
    } else {
      const first = cards.value.slice(0, 30);
      const same =
        result.total === total.value &&
        result.items.every((item, i) => first[i]?.entry_id === item.entry_id);
      if (same) {
        const refreshed = new Map(result.items.map((item) => [item.entry_id, item]));
        cards.value = cards.value.map((item) => refreshed.get(item.entry_id) || item);
        genreOptions.value = result.genres;
      } else updatedNotice.value = true;
    }
  } catch (err) {
    if (scope === generation && !req.signal.aborted && active) accessLost(err);
  } finally {
    if (pollRequest === req) pollRequest = undefined;
  }
}

let generation = 0;
let request: AbortController | undefined;
let initial: AbortController | undefined;
let active = true;
let mounted = false;
let scrollY = 0;
let wasDeactivated = false;
let applied = { title: '', genres: [] as number[], sort: 'TITLE_ASC' as CollectionOrder };
const href = computed(() => `/movies/collections/${props.rankingId}`);
const sortOptions = computed(() =>
  [
    ['TITLE_ASC', 'titleAsc'],
    ['TITLE_DESC', 'titleDesc'],
    ['RELEASE_DESC', 'releaseDesc'],
    ['RELEASE_ASC', 'releaseAsc'],
    ['RATING_DESC', 'ratingDesc'],
    ['RATING_ASC', 'ratingAsc'],
    ['ADDED_DESC', 'addedDesc'],
    ['ADDED_ASC', 'addedAsc'],
    ['RUNTIME_DESC', 'runtimeDesc'],
    ['RUNTIME_ASC', 'runtimeAsc'],
  ].map(([value, label]) => ({ value: value!, label: t('catalog.' + label) })),
);
const hasMore = computed(() => cards.value.length < total.value);
function clear() {
  generation++;
  pollRequest?.abort();
  pollRequest = undefined;
  updatedNotice.value = false;
  resetSuggestions();
  request?.abort();
  initial?.abort();
  observer?.disconnect();
  authorized.value = false;
  canAdd.value = false;
  name.value = null;
  cards.value = [];
  recent.value = [];
  genreOptions.value = [];
  total.value = 0;
  page.value = 1;
  loading.value = false;
  recentLoading.value = false;
  error.value = false;
  recentError.value = false;
}
async function init() {
  if (!user.user.isLoged) return;
  const scope = generation;
  initial?.abort();
  const req = new AbortController();
  initial = req;
  try {
    const summary = await catalog.summary(props.rankingId, req.signal);
    if (scope !== generation || req.signal.aborted) return;
    authorized.value = summary.capabilities.includes('READ');
    canAdd.value = authorized.value && summary.capabilities.includes('ADD_ENTRY');
    name.value = summary.name;
    if (!authorized.value) {
      error.value = true;
      return;
    }
    await Promise.all([search(), refreshRecent()]);
  } catch {
    if (scope === generation && !req.signal.aborted) {
      clear();
      error.value = true;
    }
  }
}
function accessLost(err: unknown) {
  const code = (err as { response?: { status?: number } })?.response?.status;
  if (code === 401 || code === 403 || code === 404) {
    clear();
    error.value = true;
    return true;
  }
  return false;
}
async function refreshRecent() {
  const scope = generation;
  if (!authorized.value || recentLoading.value) return;
  recentLoading.value = true;
  recentError.value = false;
  try {
    const data = await library.browse(
      props.rankingId,
      { sort: 'ADDED_DESC', size: 10, page: 1, language: locale.value },
      initial?.signal,
    );
    if (scope === generation) recent.value = data.items;
  } catch (err) {
    if (scope === generation && !initial?.signal.aborted && !accessLost(err))
      recentError.value = true;
  } finally {
    if (scope === generation) recentLoading.value = false;
  }
}
async function load(more = false) {
  if (!authorized.value || !active || (more && (loading.value || !hasMore.value))) return;
  pollRequest?.abort();
  pollRequest = undefined;
  request?.abort();
  const req = new AbortController();
  request = req;
  const scope = generation;
  const next = more ? page.value + 1 : 1;
  loading.value = true;
  error.value = false;
  try {
    const result = await library.browse(
      props.rankingId,
      { ...applied, page: next, size: 30, language: locale.value },
      req.signal,
    );
    if (scope !== generation || req.signal.aborted) return;
    cards.value = [
      ...new Map(
        [...(more ? cards.value : []), ...result.items].map((x) => [x.entry_id, x]),
      ).values(),
    ];
    total.value = result.total;
    genreOptions.value = result.genres;
    page.value = next;
    if (more && result.items.length === 0) total.value = cards.value.length;
  } catch (err) {
    if (scope === generation && !req.signal.aborted && !accessLost(err)) error.value = true;
  } finally {
    if (scope === generation && !req.signal.aborted) loading.value = false;
  }
}
async function search() {
  applied = { title: title.value.trim(), genres: [...selectedGenres.value], sort: sort.value };
  updatedNotice.value = false;
  appliedTitle.value = applied.title;
  activeGenres.value = [...applied.genres];
  await load();
}
function clearFilters() {
  title.value = '';
  selectedGenres.value = [];
  sort.value = 'TITLE_ASC';
  void search();
}
function observe() {
  observer?.disconnect();
  if (!active || !loadTarget.value || typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting) && !error.value) void load(true);
    },
    { rootMargin: '200px' },
  );
  observer.observe(loadTarget.value);
}
onMounted(async () => {
  mounted = true;
  pollTimer = setInterval(pollVisibleLibrary, 30000);
  window.addEventListener('focus', pollVisibleLibrary);
  document.addEventListener('visibilitychange', pollVisibleLibrary);
  restoreViewPreferences();
  await init();
  await nextTick();
  observe();
});
onActivated(async () => {
  active = true;
  await nextTick();
  observe();
  if (scrollY) window.scrollTo(0, scrollY);
  if (wasDeactivated && user.user.isLoged) {
    wasDeactivated = false;
    const scope = generation;
    try {
      const summary = await catalog.summary(props.rankingId);
      if (scope !== generation || !active) return;
      if (!summary.capabilities.includes('READ')) {
        clear();
        error.value = true;
        return;
      }
      name.value = summary.name;
      canAdd.value = summary.capabilities.includes('ADD_ENTRY');
      void refreshRecent();
      // Keep retained pages visible while refreshing them in order.
      const nextCards: LibraryCard[] = [];
      const retained = page.value;
      const previousRequest = request;
      for (let i = 1; i <= retained; i++) {
        const result = await library.browse(props.rankingId, {
          ...applied,
          page: i,
          size: 30,
          language: locale.value,
        });
        if (scope !== generation || !active || request !== previousRequest) return;
        nextCards.push(...result.items);
        total.value = result.total;
        genreOptions.value = result.genres;
        if (nextCards.length >= total.value || result.items.length === 0) {
          page.value = i;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 220));
      }
      if (scope === generation && active && request === previousRequest)
        cards.value = [...new Map(nextCards.map((x) => [x.entry_id, x])).values()];
    } catch (err) {
      if (scope === generation && active && !accessLost(err)) error.value = true;
    }
  }
});
onBeforeRouteLeave(() => {
  if (typeof window !== 'undefined') scrollY = window.scrollY;
});
onDeactivated(() => {
  active = false;
  pollRequest?.abort();
  pollRequest = undefined;
  wasDeactivated = true;
  resetSuggestions();
  suggestionsFocused.value = false;
  observer?.disconnect();
});
onBeforeUnmount(() => {
  mounted = false;
  clearInterval(pollTimer);
  window.removeEventListener('focus', pollVisibleLibrary);
  document.removeEventListener('visibilitychange', pollVisibleLibrary);
  clear();
});
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    if (mounted && active) void init();
  },
  { flush: 'sync' },
);
watch([sort, density], saveViewPreferences);
watch(locale, () => {
  if (authorized.value && active) {
    void search();
    void refreshRecent();
  }
});
</script>
<template>
  <BaseContainerMain>
    <NuxtLink class="mm-collection-back" to="/movies/collections">{{
      t('rankingDetail.back')
    }}</NuxtLink>
    <header class="mm-collection-heading">
      <h1>
        <CollectionSwitcher
          v-if="authorized"
          :ranking-id="rankingId"
          :name="name || t('rankings.unnamed')"
        /><span v-else>{{ t('catalog.collection') }}</span>
      </h1>
      <div class="mm-collection-actions">
        <NuxtLink v-if="authorized" class="mm-button" :to="href + '/statistics'">
          {{ t('library.statistics') }}
        </NuxtLink>
        <NuxtLink v-if="authorized" class="mm-button" :to="href + '/settings'">{{
          t('rankingDetail.settings')
        }}</NuxtLink>
        <NuxtLink v-if="canAdd" class="mm-button mm-button-primary mm-home-add" :to="href + '/add'"
          ><BaseIcon name="plus" /><span>{{ t('catalog.addMovie') }}</span></NuxtLink
        >
      </div>
    </header>
    <div v-if="!authorized && error" role="alert" class="mm-empty">
      {{ t('rankingDetail.unavailable') }}
      <button class="mm-button" @click="init">{{ t('catalog.retry') }}</button>
    </div>
    <template v-if="authorized">
      <section v-if="recent.length || recentLoading || recentError" class="mm-section">
        <header class="mm-recent-heading">
          <h2>{{ t('catalog.recent') }}</h2>
          <div class="mm-recent-actions">
            <template v-if="showRecent && !showAllRecent && recent.length > 4">
              <button
                class="mm-recent-control mm-recent-arrow"
                :aria-label="t('catalog.previousRecent')"
                @click="scrollRecent(-1)"
              >
                <BaseIcon name="chevron-left" />
              </button>
              <button
                class="mm-recent-control mm-recent-arrow"
                :aria-label="t('catalog.nextRecent')"
                @click="scrollRecent(1)"
              >
                <BaseIcon name="chevron-right" />
              </button>
            </template>
            <button
              class="mm-recent-control"
              :aria-expanded="showRecent"
              :aria-label="t(showRecent ? 'catalog.collapseRecent' : 'catalog.expandRecent')"
              @click="showRecent = !showRecent"
            >
              <BaseIcon :name="showRecent ? 'chevron-up' : 'chevron-down'" />
            </button>
            <button
              class="mm-recent-control"
              :aria-label="t('catalog.refreshRecent')"
              :disabled="recentLoading"
              @click="refreshRecent"
            >
              <BaseIcon name="refresh" />
            </button>
          </div>
        </header>
        <p v-if="recentError" role="alert">{{ t('rankingDetail.loadError') }}</p>
        <div
          v-show="showRecent"
          ref="recentStrip"
          class="mm-recent-strip"
          :class="{ 'mm-recent-expanded': showAllRecent }"
        >
          <div
            v-for="i in recentLoading && !recent.length ? 5 : 0"
            :key="'r' + i"
            class="mm-poster-skeleton"
          />
          <CollectionPosterCard
            v-for="film in recent"
            :key="film.entry_id"
            :film="film"
            :ranking-id="rankingId"
            recent
          />
        </div>
        <button
          v-if="showRecent && recent.length > 4"
          class="mm-recent-more"
          :aria-expanded="showAllRecent"
          @click="showAllRecent = !showAllRecent"
        >
          {{ t(showAllRecent ? 'catalog.showLess' : 'catalog.showMore') }}
        </button>
      </section>
      <section class="mm-section mm-browse-scope">
        <header class="mm-section-header">
          <div>
            <span class="mm-eyebrow">{{ t('catalog.community') }}</span>
            <h2>
              {{ t('catalog.allMovies') }} <small>{{ n(total) }}</small>
            </h2>
          </div>
          <button
            class="mm-button"
            :aria-pressed="density === 'compact'"
            @click="density = density === 'compact' ? 'comfortable' : 'compact'"
          >
            {{ t(density === 'compact' ? 'catalog.comfortableView' : 'catalog.compactView') }}
          </button>
        </header>
        <form
          class="mm-filter-bar mm-browse-toolbar mm-browse-toolbar-home"
          @submit.prevent="submitSearch"
        >
          <div class="mm-search-field">
            <label for="collection-search">{{ t('catalog.searchCollection') }}</label>
            <input
              id="collection-search"
              v-model="title"
              :class="{ 'mm-search-has-value': !!title }"
              :placeholder="t('catalog.movieTitle')"
              autocomplete="off"
              role="combobox"
              :aria-expanded="showSuggestions"
              aria-controls="collection-suggestions"
              @focus="suggestionsFocused = true"
              @blur="suggestionsFocused = false"
              @keydown.down.prevent="moveSuggestion(1)"
              @keydown.up.prevent="moveSuggestion(-1)"
              @keydown.esc="suggestionsFocused = false"
            />
            <button
              v-if="title"
              type="button"
              class="mm-search-clear"
              :aria-label="t('catalog.clearSearch')"
              @click="
                title = '';
                search();
              "
            >
              <BaseIcon name="close" />
            </button>
            <button
              class="mm-search-submit"
              :aria-label="t('catalog.searchCollection')"
              :disabled="loading"
            >
              <BaseIcon name="search" />
            </button>
            <ul
              v-if="showSuggestions"
              id="collection-suggestions"
              class="mm-suggestions"
              role="listbox"
            >
              <li
                v-for="(film, index) in suggestions"
                :key="film.entry_id"
                role="option"
                :aria-selected="index === selectedSuggestion"
              >
                <button
                  type="button"
                  :class="{ 'mm-selected': selectedSuggestion === index }"
                  @mousedown.prevent
                  @click="chooseSuggestion(film)"
                >
                  {{ entryTitle(film, locale, t('rankingDetail.untitled')) }}
                </button>
              </li>
            </ul>
          </div>
          <BaseSelect
            v-model="sort"
            :label="t('catalog.sort')"
            :options="sortOptions"
            @change="search"
          />
          <BaseMultiSelect
            v-model="selectedGenres"
            :label="t('catalog.genres')"
            :placeholder="t('catalog.allGenres')"
            :options="
              genreOptions.map((g) => ({
                value: g.id,
                label:
                  g.tmdb_id && te('catalog.genre.' + g.tmdb_id)
                    ? t('catalog.genre.' + g.tmdb_id)
                    : g.name,
              }))
            "
            @change="search"
          />
          <button class="mm-clear-filters" type="button" @click="clearFilters">
            {{ t('catalog.clearFilters') }}
          </button>
        </form>
        <div v-if="activeFilters" class="mm-filter-chips">
          <button
            v-if="appliedTitle"
            class="mm-filter-chip"
            @click="
              title = '';
              search();
            "
          >
            {{ appliedTitle }} <BaseIcon name="close" />
          </button>
          <button
            v-for="id in activeGenres"
            :key="id"
            class="mm-filter-chip"
            @click="removeGenre(id)"
          >
            {{ genreName(id) }} <BaseIcon name="close" />
          </button>
        </div>
        <div v-if="updatedNotice" class="mm-library-update" role="status">
          <span>{{ t('catalog.collectionChanged') }}</span
          ><button class="mm-button" @click="search">{{ t('library.refresh') }}</button>
        </div>
        <p v-if="error" role="alert" class="mm-error">
          {{ t('rankingDetail.loadError') }}
          <button class="mm-button" @click="search">{{ t('catalog.retry') }}</button>
        </p>
        <div
          class="mm-poster-grid"
          :class="{ 'mm-compact': density === 'compact' }"
          :aria-busy="loading"
        >
          <template v-if="loading && !cards.length"
            ><div v-for="i in 8" :key="'s' + i" class="mm-poster-skeleton" aria-hidden="true"
          /></template>
          <CollectionPosterCard
            v-for="film in cards"
            :key="film.entry_id"
            :film="film"
            :ranking-id="rankingId"
          />
        </div>
        <p v-if="!loading && !error && !cards.length" class="mm-empty">
          {{ t(activeFilters ? 'catalog.collectionNoMatches' : 'catalog.collectionEmpty') }}
        </p>
        <div ref="loadTarget" class="mm-load-more">
          <button v-if="hasMore" class="mm-button" :disabled="loading" @click="load(true)">
            {{ t(loading ? 'catalog.loading' : 'catalog.loadMore') }}
          </button>
        </div>
      </section>
    </template>
    <p v-else-if="!error" role="status">{{ t('catalog.loading') }}</p>
  </BaseContainerMain>
</template>
<style scoped>
.mm-collection-back {
  display: inline-block;
  padding: 10px 0;
  color: var(--mm-muted);
}
.mm-collection-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 0 24px;
  flex-wrap: wrap;
}
.mm-collection-heading h1 {
  margin: 0;
  font-size: clamp(1.4rem, 3vw, 2rem);
  letter-spacing: -0.03em;
}
.mm-collection-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.mm-home-add {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.mm-section {
  margin-bottom: 32px;
}
.mm-recent-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}
.mm-recent-heading h2 {
  margin: 0;
}
.mm-recent-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.mm-recent-control {
  width: 38px;
  height: 38px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.mm-recent-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 24px 16px;
}
.mm-recent-strip:not(.mm-recent-expanded) {
  display: grid;
  grid-template-columns: none;
  grid-auto-flow: column;
  grid-auto-columns: calc((100% - 64px) / 5);
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  scroll-snap-type: x proximity;
  padding: 6px 0 10px;
  scrollbar-width: thin;
}
.mm-recent-strip:not(.mm-recent-expanded) > * {
  scroll-snap-align: start;
}
.mm-filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0;
}
.mm-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  min-height: 44px;
  border: 1px solid var(--mm-border);
  border-radius: 24px;
  color: var(--mm-text);
  background: var(--mm-surface);
  cursor: pointer;
}
.mm-filter-chip:hover {
  border-color: var(--mm-link);
}
.mm-recent-more {
  display: block;
  margin: 12px auto 0;
  min-height: 44px;
  padding: 8px 16px;
  color: var(--mm-muted);
  background: transparent;
  border: 0;
  text-decoration: underline;
  cursor: pointer;
}
.mm-poster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 28px 20px;
}
.mm-poster-grid.mm-compact {
  grid-template-columns: repeat(auto-fill, minmax(125px, 1fr));
  gap: 20px 14px;
}
.mm-poster-skeleton {
  aspect-ratio: 2/3;
  border-radius: 14px;
  background: var(--mm-raised);
}
.mm-load-more {
  text-align: center;
  padding: 24px;
}
.mm-library-update {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 12px;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  margin: 12px 0;
  background: var(--mm-raised);
}
.mm-section-header small {
  font-size: 0.55em;
  opacity: 0.6;
}
.mm-suggestions {
  position: absolute;
  inset: 100% 0 auto;
  z-index: 30;
  list-style: none;
  margin: 0;
  padding: 8px;
  background: var(--grey-dark2);
  border: 1px solid var(--grey-mid2);
  border-radius: 12px;
  max-height: 280px;
  overflow: auto;
}
.mm-suggestions button {
  padding: 10px;
  width: 100%;
  text-align: left;
  color: inherit;
  border-radius: 8px;
  background: transparent;
  border: 0;
  cursor: pointer;
}
.mm-suggestions button:hover,
.mm-suggestions .mm-selected {
  background: var(--grey-mid);
}
.mm-search-field {
  position: relative;
  min-width: 0;
}
.mm-search-field input {
  width: 100%;
  min-height: 44px;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  padding: 0.65rem 48px 0.65rem 0.8rem;
  background: var(--mm-surface);
  color: var(--mm-text);
  font: inherit;
  font-size: 0.85rem;
}
.mm-search-field > label {
  display: block;
  margin-bottom: 0.35rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--mm-muted);
}
.mm-search-field input.mm-search-has-value {
  padding-right: 92px;
}
.mm-search-clear,
.mm-search-submit {
  position: absolute;
  right: 1px;
  bottom: 1px;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mm-text);
  cursor: pointer;
}
.mm-search-clear {
  right: 45px;
  color: var(--mm-muted);
}
.mm-search-clear:hover,
.mm-search-submit:hover {
  background: var(--grey-mid);
}
.mm-clear-filters {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--mm-muted);
  white-space: nowrap;
  font-size: 0.8rem;
  cursor: pointer;
  padding: 8px;
}
.mm-recent-control {
  height: 44px;
  width: 44px;
}
.mm-recent-control:hover {
  background: var(--grey-mid);
}
.mm-recent-control:disabled {
  opacity: 0.45;
  cursor: wait;
}
@media (min-width: 601px) and (max-width: 1200px) {
  .mm-recent-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .mm-recent-strip:not(.mm-recent-expanded) {
    grid-auto-columns: calc((100% - 48px) / 4);
  }
}
@media (max-width: 600px) {
  .mm-poster-grid,
  .mm-recent-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px 12px;
  }
  .mm-recent-strip:not(.mm-recent-expanded) {
    grid-auto-columns: 44%;
    gap: 12px;
  }
  .mm-recent-arrow {
    display: none;
  }
  .mm-poster-grid.mm-compact {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px 8px;
  }
  .mm-collection-actions .mm-button {
    font-size: 0.8rem;
  }
}
</style>
