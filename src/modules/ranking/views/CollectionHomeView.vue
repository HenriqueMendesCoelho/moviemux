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
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import { useUserStore } from '~/core/stores/UserStore';
import {
  useCollectionEntryChanges,
  type CollectionEntryChange,
} from '../composables/useCollectionEntryChanges';
import { useCollectionRealtime } from '../composables/useCollectionRealtime';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseToolbarSearch from '~/core/components/BaseToolbarSearch.vue';
import FilmCardDensityToggle from '~/core/components/FilmCardDensityToggle.vue';
import { useFilmCardDensity } from '~/core/composables/useFilmCardDensity';
import '~/core/ui/film-card-density.css';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseMultiSelect from '~/core/components/BaseMultiSelect.vue';
import '~/core/ui/filter-toolbar.css';
import ResourceCoverImage from '~/core/media-cover/ResourceCoverImage.vue';
import { coverEnabled } from '~/core/media-cover/contract';
import CollectionPosterCard from '../components/CollectionPosterCard.vue';
import RankingEntryRecovery from '../components/RankingEntryRecovery.vue';
import CollectionSwitcher from '../components/CollectionSwitcher.vue';
import CollectionFloatingActions from '../components/CollectionFloatingActions.vue';
import CollectionAddDialog from '../components/CollectionAddDialog.vue';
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
const coversEnabled = coverEnabled(useRuntimeConfig().public.coverImagesEnabled);
const collectionEntryChanges = useCollectionEntryChanges();
const name = ref<string | null>(null),
  authorized = ref(false),
  canAdd = ref(false),
  canCopyRatings = ref(false),
  canManage = ref(false),
  canRemove = ref(false),
  quickActionsReady = ref(false);
const removeEntry = ref<{ id: string; title: string } | null>(null);
const removal = ref<InstanceType<typeof RankingEntryRecovery>>();
const removalState = ref<'idle' | 'draft' | 'pending'>('idle');
const removalOpening = ref(false);
const removalAllowed = computed(
  () => authorized.value && quickActionsReady.value && canRemove.value,
);
async function requestCardRemoval(film: LibraryCard) {
  const opener = document.activeElement;
  if (
    !removalAllowed.value ||
    removalOpening.value ||
    removalState.value !== 'idle' ||
    !(opener instanceof HTMLElement)
  )
    return;
  removalOpening.value = true;
  removeEntry.value = {
    id: film.entry_id,
    title: entryTitle(film, locale.value, t('rankingDetail.untitled')),
  };
  try {
    await nextTick();
    if (removalAllowed.value) await removal.value?.requestRemove(opener);
  } finally {
    removalOpening.value = false;
  }
}
function removalChanged(kind: 'remove' | 'restore', id: string) {
  if (kind !== 'remove') return;
  const wasVisible = cards.value.some((item) => item.entry_id === id);
  cards.value = cards.value.filter((item) => item.entry_id !== id);
  recent.value = recent.value.filter((item) => item.entry_id !== id);
  if (wasVisible) total.value = Math.max(0, total.value - 1);
  void refreshRetained();
}
function removalSessionLost() {
  clear();
  error.value = true;
}
const route = useRoute();
const router = useRouter();
const addDialog = ref<InstanceType<typeof CollectionAddDialog>>();
const addRequested = computed(
  () =>
    route.name === 'ranking-detail' &&
    route.params.rankingId === props.rankingId &&
    route.query.add === '1',
);
const addOpen = computed(() => addRequested.value && canAdd.value && authorized.value);
let addHistory = false;
let addOrigin: 'header' | 'floating' | null = null;
let addScroll: number | undefined;
let openingAdd = false;
async function openAddDialog(origin: 'header' | 'floating') {
  if (!canAdd.value || !authorized.value || addRequested.value || openingAdd) return;
  openingAdd = true;
  addOrigin = origin;
  addScroll = window.scrollY;
  addHistory = true;
  try {
    const failure = await router.push({ query: { ...route.query, add: '1' }, hash: route.hash });
    if (failure || !addRequested.value) {
      addHistory = false;
      addOrigin = null;
      addScroll = undefined;
      return;
    }
    await nextTick();
    if (addScroll !== undefined && window.scrollY !== addScroll) window.scrollTo(0, addScroll);
  } finally {
    openingAdd = false;
  }
}
function closeAddDialog() {
  if (!addRequested.value) return;
  if (addHistory) router.back();
  else {
    const query = { ...route.query };
    delete query.add;
    void router.replace({ query, hash: route.hash });
  }
}
function guardAddDialog() {
  return addDialog.value?.allowDismiss() ?? true;
}
onBeforeRouteUpdate((to, from) =>
  from.query.add === '1' && (to.query.add !== '1' || to.params.rankingId !== from.params.rankingId)
    ? guardAddDialog()
    : true,
);
onBeforeRouteLeave(guardAddDialog);
watch(addRequested, (requested) => {
  if (!requested) addHistory = false;
});
watch(canAdd, (value, previous) => {
  if (previous && !value && addRequested.value) closeAddDialog();
});
function addDialogHidden() {
  const origin = addOrigin;
  const scroll = addScroll;
  addOrigin = null;
  addScroll = undefined;
  if (route.name !== 'ranking-detail' || route.params.rankingId !== props.rankingId) return;
  requestAnimationFrame(() => {
    if (scroll !== undefined && window.scrollY !== scroll) window.scrollTo(0, scroll);
    if (origin === 'floating')
      document.querySelector<HTMLElement>('.mm-fab-trigger')?.focus({ preventScroll: true });
  });
}
function addScopeLost(status: number) {
  canAdd.value = false;
  if (status === 401) {
    clear();
    error.value = true;
  } else void init();
}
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
const density = useFilmCardDensity(() => props.rankingId);
function viewPreferenceKey() {
  return 'moviemux:collection-view:' + user.user.id + ':' + props.rankingId;
}
function restoreViewPreferences() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    const value = JSON.parse(localStorage.getItem(viewPreferenceKey()) || 'null');
    if (value && sortOptions.value.some((option) => option.value === value.sort))
      sort.value = value.sort;
  } catch {
    /* optional local display preference */
  }
}
function saveViewPreferences() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    localStorage.setItem(
      viewPreferenceKey(),
      JSON.stringify({
        ...JSON.parse(localStorage.getItem(viewPreferenceKey()) || '{}'),
        sort: sort.value,
      }),
    );
  } catch {
    /* optional */
  }
}
const showRecent = ref(true),
  showAllRecent = ref(false);
const loadTarget = ref<HTMLElement>();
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
    return false;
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
    canCopyRatings.value =
      !summary.archived &&
      summary.capabilities.includes('READ') &&
      summary.capabilities.includes('RATE_OWN');
    canManage.value = summary.can_manage_settings === true;
    canRemove.value =
      !summary.archived &&
      summary.capabilities.some(
        (capability) => capability === 'REMOVE_ENTRY' || capability === 'REMOVE_OWN_ENTRY',
      );
    quickActionsReady.value = true;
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
    if (scope === generation && !req.signal.aborted && active) {
      quickActionsReady.value = false;
      accessLost(err);
    }
  } finally {
    if (pollRequest === req) pollRequest = undefined;
  }
}

useCollectionRealtime(
  computed(() => (authorized.value ? props.rankingId : null)),
  pollVisibleLibrary,
);

let generation = 0;
let request: AbortController | undefined;
let initial: AbortController | undefined;
let recentRequest: AbortController | undefined;
let handledAddRevision = 0;
let unresolvedAdd: CollectionEntryChange | undefined;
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
  recentRequest?.abort();
  recentRequest = undefined;
  handledAddRevision = 0;
  unresolvedAdd = undefined;
  observer?.disconnect();
  authorized.value = false;
  canAdd.value = false;
  canCopyRatings.value = false;
  canManage.value = false;
  canRemove.value = false;
  removeEntry.value = null;
  removalState.value = 'idle';
  quickActionsReady.value = false;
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
    canCopyRatings.value =
      authorized.value && !summary.archived && summary.capabilities.includes('RATE_OWN');
    canManage.value = authorized.value && summary.can_manage_settings === true;
    canRemove.value =
      authorized.value &&
      !summary.archived &&
      summary.capabilities.some(
        (capability) => capability === 'REMOVE_ENTRY' || capability === 'REMOVE_OWN_ENTRY',
      );
    quickActionsReady.value = authorized.value;
    name.value = summary.name;
    if (!authorized.value) {
      error.value = true;
      return;
    }
    const change = pendingAdd();
    if (change) {
      applied = { title: title.value.trim(), genres: [...selectedGenres.value], sort: sort.value };
      appliedTitle.value = applied.title;
      activeGenres.value = [...applied.genres];
      await refreshRetained(change);
    } else await Promise.all([search(), refreshRecent()]);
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
async function refreshRecent(force = false, expectedEntry?: string) {
  const scope = generation;
  if (!authorized.value || !active || (recentLoading.value && !force)) return false;
  recentRequest?.abort();
  const req = new AbortController();
  recentRequest = req;
  recentLoading.value = true;
  recentError.value = false;
  const current = () => scope === generation && active && !req.signal.aborted;
  try {
    for (let attempt = 0; attempt < (expectedEntry ? 3 : 1); attempt++) {
      const data = await library.browse(
        props.rankingId,
        { sort: 'ADDED_DESC', size: 10, page: 1, language: locale.value },
        req.signal,
      );
      if (!current()) return false;
      recent.value = data.items;
      if (!expectedEntry || data.items.some((item) => item.entry_id === expectedEntry)) return true;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
        if (!current()) return false;
      }
    }
    if (current()) recentError.value = true;
  } catch (err) {
    if (current() && !accessLost(err)) recentError.value = true;
  } finally {
    if (recentRequest === req) {
      recentRequest = undefined;
      recentLoading.value = false;
    }
  }
  return false;
}
async function refreshRetained(change?: CollectionEntryChange) {
  if (!authorized.value || !active) return;
  if (change) {
    handledAddRevision = change.revision;
    unresolvedAdd = change;
  }
  recentRequest?.abort();
  recentRequest = undefined;
  recentLoading.value = false;
  pollRequest?.abort();
  pollRequest = undefined;
  request?.abort();
  const req = new AbortController();
  request = req;
  const scope = generation;
  const retained = page.value;
  const query = { ...applied, genres: [...applied.genres], language: locale.value };
  const current = () => scope === generation && active && request === req && !req.signal.aborted;
  loading.value = true;
  error.value = false;
  updatedNotice.value = false;
  try {
    const summary = await catalog.summary(props.rankingId, req.signal);
    if (!current()) return;
    if (!summary.capabilities.includes('READ')) {
      clear();
      error.value = true;
      return;
    }
    name.value = summary.name;
    canAdd.value = summary.capabilities.includes('ADD_ENTRY');
    canCopyRatings.value = !summary.archived && summary.capabilities.includes('RATE_OWN');
    canManage.value = summary.can_manage_settings === true;
    canRemove.value =
      !summary.archived &&
      summary.capabilities.some(
        (capability) => capability === 'REMOVE_ENTRY' || capability === 'REMOVE_OWN_ENTRY',
      );
    quickActionsReady.value = true;
    const recentConfirmed = await refreshRecent(
      true,
      change?.disposition === 'new' ? change.entryId : undefined,
    );
    if (!current()) return;
    const nextCards: LibraryCard[] = [];
    let nextTotal = total.value;
    let nextPage = 1;
    let nextGenres = genreOptions.value;
    for (let i = 1; i <= retained; i++) {
      const result = await library.browse(
        props.rankingId,
        { ...query, page: i, size: 30 },
        req.signal,
      );
      if (!current()) return;
      nextCards.push(...result.items);
      nextTotal = result.total;
      nextGenres = result.genres;
      nextPage = i;
      if (nextCards.length >= nextTotal || !result.items.length) break;
    }
    if (!current()) return;
    cards.value = [...new Map(nextCards.map((item) => [item.entry_id, item])).values()];
    total.value = nextTotal;
    genreOptions.value = nextGenres;
    page.value = nextPage;
    updatedNotice.value = !recentConfirmed && !!change;
    if (recentConfirmed && change?.revision === unresolvedAdd?.revision) unresolvedAdd = undefined;
  } catch (err) {
    if (current()) {
      quickActionsReady.value = false;
      if (!accessLost(err)) {
        error.value = true;
        updatedNotice.value = !!change;
      }
    }
  } finally {
    if (current()) loading.value = false;
  }
}
function pendingAdd() {
  const change = collectionEntryChanges.latest(props.rankingId);
  return change &&
    (change.revision !== handledAddRevision || change.revision === unresolvedAdd?.revision)
    ? change
    : undefined;
}
watch(
  () => collectionEntryChanges.latest(props.rankingId)?.revision,
  () => {
    const change = pendingAdd();
    if (change && active && authorized.value) void refreshRetained(change);
  },
);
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
    if (!authorized.value) await init();
    else await refreshRetained(pendingAdd());
  }
});
onBeforeRouteLeave(() => {
  if (typeof window !== 'undefined') scrollY = window.scrollY;
});
onDeactivated(() => {
  active = false;
  quickActionsReady.value = false;
  pollRequest?.abort();
  pollRequest = undefined;
  request?.abort();
  initial?.abort();
  recentRequest?.abort();
  recentRequest = undefined;
  recentLoading.value = false;
  loading.value = false;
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
watch(sort, saveViewPreferences);
watch(locale, () => {
  if (authorized.value && active) {
    void search();
    void refreshRecent();
  }
});
</script>
<template>
  <BaseContainerMain>
    <NuxtLink class="mm-contextual-back" to="/movies/collections"
      ><BaseIcon name="chevron-left" />{{ t('rankingDetail.back') }}</NuxtLink
    >
    <header class="mm-collection-heading" :class="{ 'mm-cover-hero': coversEnabled }">
      <ResourceCoverImage
        v-if="coversEnabled && authorized"
        kind="collection"
        :resource-id="rankingId"
        class="mm-home-custom-cover"
        enhance
      />
      <h1 tabindex="-1">
        <CollectionSwitcher
          v-if="authorized"
          :ranking-id="rankingId"
          :name="name || t('rankings.unnamed')"
        /><span v-else>{{ t('catalog.collection') }}</span>
      </h1>
      <div class="mm-collection-actions">
        <NuxtLink
          v-if="authorized"
          class="mm-button"
          :to="href + '/roulette'"
          :aria-label="t('roulette.title')"
        >
          <span aria-hidden="true">✦</span>{{ t('roulette.title') }}
        </NuxtLink>
        <NuxtLink
          v-if="authorized"
          class="mm-button"
          :to="href + '/statistics'"
          :aria-label="t('library.statistics')"
        >
          <span class="mm-action-full">{{ t('library.statistics') }}</span>
          <span class="mm-action-short">{{ t('catalog.statisticsShort') }}</span>
        </NuxtLink>
        <NuxtLink
          v-if="authorized"
          class="mm-button"
          :to="href + '/settings'"
          :aria-label="t('rankingDetail.settings')"
        >
          <span class="mm-action-full">{{ t('rankingDetail.settings') }}</span>
          <span class="mm-action-short">{{ t('catalog.settingsShort') }}</span>
        </NuxtLink>
        <button
          v-if="canAdd"
          type="button"
          class="mm-button mm-button-primary mm-home-add"
          :aria-label="t('catalog.addMovie')"
          @click="openAddDialog('header')"
        >
          <BaseIcon name="plus" />
          <span class="mm-action-full">{{ t('catalog.addMovie') }}</span>
          <span class="mm-action-short">{{ t('catalog.addMovieShort') }}</span>
        </button>
      </div>
    </header>
    <div v-if="!authorized && error" role="alert" class="mm-empty">
      {{ t('rankingDetail.unavailable') }}
      <button class="mm-button" @click="init">{{ t('catalog.retry') }}</button>
    </div>
    <template v-if="authorized">
      <RankingEntryRecovery
        v-if="removalAllowed"
        ref="removal"
        :ranking-id="rankingId"
        :entry="removeEntry"
        compact
        @changed="removalChanged"
        @reconcile="refreshRetained()"
        @session-lost="removalSessionLost"
        @interaction="removalState = $event"
      />
      <div v-if="canCopyRatings" class="tw:flex tw:justify-end tw:mb-3">
        <NuxtLink
          class="mm-button tw:!inline-flex tw:items-center tw:gap-2"
          :to="href + '/rating-copy'"
        >
          <BaseIcon name="arrow" /> {{ t('rankingRatingCopy.batch.entry') }}
        </NuxtLink>
      </div>
      <section v-if="recent.length || recentLoading || recentError" class="mm-section">
        <header class="mm-recent-heading">
          <h2>{{ t('catalog.recent') }}</h2>
          <div class="mm-recent-actions">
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
              @click="refreshRecent()"
            >
              <BaseIcon name="refresh" />
            </button>
          </div>
        </header>
        <p v-if="recentError" role="alert">{{ t('rankingDetail.loadError') }}</p>
        <div
          v-show="showRecent"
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
            :can-remove="removalAllowed && removalState === 'idle' && !removalOpening"
            @remove="requestCardRemoval"
            recent
          />
        </div>
        <button
          v-if="showRecent && recent.length > 4"
          class="mm-recent-more"
          :class="{ 'mm-recent-no-wide-overflow': recent.length <= 5 }"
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
          <FilmCardDensityToggle v-model="density" />
        </header>
        <form
          class="mm-filter-bar mm-browse-toolbar mm-browse-toolbar-home"
          @submit.prevent="submitSearch"
        >
          <BaseToolbarSearch
            id="collection-search"
            :label="t('catalog.searchCollection')"
            :has-value="!!title"
            :clear-label="t('catalog.clearSearch')"
            :submit-label="t('catalog.searchCollection')"
            :disabled="loading"
            @clear="
              title = '';
              search();
            "
          >
            <input
              id="collection-search"
              v-model="title"
              class="mm-toolbar-search-input"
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
            <template #suggestions>
              <div v-if="showSuggestions" class="mm-search-suggestions-glass">
                <ul id="collection-suggestions" class="mm-suggestions" role="listbox">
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
            </template>
          </BaseToolbarSearch>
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
          ><button class="mm-button" @click="refreshRetained(pendingAdd())">
            {{ t('library.refresh') }}
          </button>
        </div>
        <p v-if="error" role="alert" class="mm-error">
          {{ t('rankingDetail.loadError') }}
          <button class="mm-button" @click="search">{{ t('catalog.retry') }}</button>
        </p>
        <div
          class="mm-poster-grid mm-film-grid"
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
            :can-remove="removalAllowed && removalState === 'idle' && !removalOpening"
            @remove="requestCardRemoval"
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
    <CollectionFloatingActions
      v-if="authorized && quickActionsReady"
      :key="href"
      :href="href"
      :can-add="canAdd"
      :can-manage="canManage"
      @add="openAddDialog('floating')"
    />
    <CollectionAddDialog
      v-if="canAdd || addRequested"
      ref="addDialog"
      :open="addOpen"
      :ranking-id="rankingId"
      :can-add="canAdd"
      @request-close="closeAddDialog"
      @hide="addDialogHidden"
      @scope-lost="addScopeLost"
    />
  </BaseContainerMain>
</template>
<style scoped>
.mm-collection-heading.mm-cover-hero {
  position: relative;
  isolation: isolate;
  min-height: clamp(142px, 18vw, 232px);
  padding: clamp(16px, 3vw, 28px);
  margin-bottom: 24px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius);
  background: var(--mm-surface);
  box-shadow: var(--mm-shadow-panel);
}
.mm-home-custom-cover {
  position: absolute;
  inset: 0 0 0 35%;
  border-radius: inherit;
  overflow: hidden;
  z-index: -2;
}
.mm-home-custom-cover:deep(img) {
  object-fit: cover;
  object-position: center;
  mask-image: linear-gradient(to right, transparent, #000 40%);
}
.mm-cover-hero::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    var(--mm-bg) 0%,
    color-mix(in srgb, var(--mm-bg) 84%, transparent) 48%,
    color-mix(in srgb, var(--mm-bg) 55%, transparent) 100%
  );
  pointer-events: none;
  z-index: -1;
}
@media (prefers-reduced-transparency: reduce) {
  .mm-cover-hero::before {
    background: var(--mm-bg);
    opacity: 0.94;
  }
}
.mm-cover-hero h1 {
  flex: 1 1 220px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-cover-hero .mm-collection-actions {
  padding: 5px;
  border-radius: var(--mm-control-radius);
  background: color-mix(in srgb, var(--mm-bg) 76%, transparent);
}
@media (max-width: 600px) {
  .mm-collection-heading.mm-cover-hero {
    min-height: 136px;
    padding: 12px;
  }
  .mm-cover-hero h1 {
    flex-basis: 100%;
  }
  .mm-home-custom-cover {
    inset: 0;
  }
  .mm-home-custom-cover:deep(img) {
    mask-image: none;
  }
  .mm-cover-hero::before {
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--mm-bg) 68%, transparent),
      var(--mm-bg)
    );
  }
  .mm-cover-hero .mm-collection-actions {
    padding: 0;
    background: transparent;
  }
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
.mm-action-short {
  display: none;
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
@media (min-width: 1201px) {
  .mm-recent-strip:not(.mm-recent-expanded) > :nth-child(n + 6),
  .mm-recent-no-wide-overflow {
    display: none;
  }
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
.mm-poster-skeleton {
  aspect-ratio: 2/3;
  border-radius: 14px;
  background: var(--mm-raised);
}
.mm-load-more {
  text-align: center;
  padding: 24px 24px calc(104px + env(safe-area-inset-bottom));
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
  list-style: none;
  margin: 0;
  padding: 8px;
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
  .mm-recent-strip:not(.mm-recent-expanded) > :nth-child(n + 5) {
    display: none;
  }
}
@media (max-width: 600px) {
  .mm-recent-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px 12px;
  }
  .mm-recent-strip:not(.mm-recent-expanded) {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: 44%;
    gap: 12px;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scroll-snap-type: x proximity;
    padding: 6px 0 10px;
    scrollbar-width: thin;
  }
  .mm-recent-strip:not(.mm-recent-expanded) > * {
    scroll-snap-align: start;
  }
  .mm-collection-heading h1 {
    width: 100%;
    min-width: 0;
  }
  .mm-collection-actions {
    width: 100%;
    gap: 6px;
    flex-wrap: nowrap;
  }
  .mm-collection-actions .mm-button {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 44px;
    padding: 7px 8px;
    font-size: 0.82rem;
    white-space: nowrap;
    justify-content: center;
    gap: 4px;
  }
  .mm-collection-actions .mm-button :deep(svg) {
    height: 16px;
    width: 16px;
  }
  .mm-action-full {
    display: none;
  }
  .mm-action-short {
    display: inline;
  }
  .mm-section-header {
    gap: 8px;
  }
  .mm-section-header > div {
    min-width: 0;
  }
  .mm-section-header h2 {
    font-size: clamp(1.05rem, 5.5vw, 1.4rem);
  }
}
</style>
