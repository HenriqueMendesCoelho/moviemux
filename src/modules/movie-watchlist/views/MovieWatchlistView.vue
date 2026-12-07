<template>
  <BaseContainerMain class="mm-browse-scope">
    <router-link class="mm-back-link" :to="{ name: 'movie-watchlist-list' }"
      ><BaseIcon name="chevron-left" /> {{ t('library.myLists') }}</router-link
    >
    <template v-if="watchlist"
      ><ResourceCoverImage
        :key="coverRevision"
        kind="watchlist"
        :resource-id="watchlist.id"
        class="mm-watchlist-cover"
      />
      <div class="mm-detail-top">
        <MovieWatchlistPageTitle
          :key="viewKey"
          :watchlist="watchlist"
          :disabled="mutationBlocked"
          :can-copy-link="canCopyLink"
          :rename="renameWatchlist"
        />
        <WatchlistFollowControls
          v-if="
            watchlist.shareable &&
            !isOwner &&
            userStore.user.isLoged &&
            watchlist.id === String(route.params.id || '')
          "
          :key="viewKey"
          :list-id="watchlist.id"
        />
        <div v-if="isOwner" class="mm-list-utilities">
          <label class="mm-visibility-control"
            ><input
              type="checkbox"
              class="mm-choice"
              :checked="watchlist?.shareable"
              :disabled="mutationBlocked"
              @change="onShareToggle"
            /><span>{{ t('library.publicList') }}</span></label
          >
          <WatchlistFollowers
            v-if="watchlist.shareable && !allowDrag"
            :key="viewKey"
            :list-id="watchlist.id"
            :disabled="mutationBlocked"
          />
          <button
            v-if="coversOn"
            type="button"
            class="mm-button mm-cover-settings-entry"
            :disabled="mutationBlocked"
            :aria-label="t('covers.settings')"
            @click="coverSettings = true"
          >
            <BaseIcon name="edit" />
            <span class="mm-cover-settings-full">{{ t('covers.settings') }}</span>
            <span class="mm-cover-settings-short">{{ t('covers.settingsShort') }}</span>
          </button>
          <BaseModal
            v-if="coversOn"
            v-model="coverSettings"
            :title="t('covers.settings')"
            :persistent="coverState === 'pending'"
            :request-close="closeCoverSettings"
            wide
          >
            <CoverEditor
              v-if="coverSettings"
              kind="watchlist"
              :resource-id="watchlist.id"
              :disabled="mutationBlocked"
              @changed="coverRevision++"
              @interaction="coverState = $event"
            />
          </BaseModal>
          <button
            v-if="!allowDrag"
            class="mm-button mm-reorder-entry"
            type="button"
            :disabled="mutationBlocked || filteredMovies.length < 2"
            @click="startReorder"
          >
            <BaseIcon name="grip" />{{ t('library.reorder') }}
          </button>
        </div>
      </div>
      <div v-if="allowDrag" class="mm-reorder-intro">
        <strong>{{ t('library.organize') }}</strong>
        <p id="reorder-help">{{ t('library.reorderHelp') }}</p>
      </div>
      <div v-if="allowDrag" class="mm-reorder-toolbar">
        <span class="mm-unsaved-label">{{ t('library.unsavedOrder') }}</span>
        <div class="mm-actions">
          <button class="mm-button" :disabled="saving || isSwapping" @click="cancelReorder">
            {{ t('library.cancel') }}</button
          ><button
            class="mm-button mm-button-primary"
            :disabled="saving || isSwapping"
            @click="saveReorder"
          >
            {{ saving ? t('library.saving') : t('library.saveOrder') }}
          </button>
        </div>
      </div>
      <MovieWatchlistCleanupBtn
        v-if="legacyBoardAvailable && isOwner && !allowDrag"
        :key="viewKey"
        :wishlist="watchlist"
        :disabled="mutationBlocked"
        :remove-rated="removeRated"
      />
      <WatchlistCollectionIntersection
        v-if="isOwner && !allowDrag"
        :key="viewKey"
        :wishlist="watchlist"
        :disabled="mutationBlocked"
        :refresh="refreshIntersection"
        @busy="intersectionBusy = $event"
      />
      <form
        v-if="!allowDrag"
        class="mm-filter-bar mm-browse-toolbar mm-browse-toolbar-watchlist"
        @submit.prevent="submitSearch"
      >
        <BaseToolbarSearch
          id="watchlist-search"
          :label="t('library.searchList')"
          :has-value="!!searchText"
          :clear-label="t('library.clearSearch')"
          :disabled="loading || saving"
          @clear="clearSearch"
        >
          <input
            id="watchlist-search"
            ref="searchInput"
            v-model="searchText"
            class="mm-search-input mm-toolbar-search-input"
            :disabled="loading || saving"
            :placeholder="t('library.searchList')"
            autocomplete="off"
            role="combobox"
            aria-autocomplete="list"
            :aria-expanded="showSuggestions"
            :aria-controls="showSuggestions ? 'watchlist-suggestions' : undefined"
            :aria-activedescendant="
              showSuggestions && selectedSuggestion >= 0
                ? 'watchlist-option-' + selectedSuggestion
                : undefined
            "
            @focus="suggestionsFocused = true"
            @blur="closeSuggestions"
            @input="onSearchInput"
            @keydown.down.prevent="moveSuggestion(1)"
            @keydown.up.prevent="moveSuggestion(-1)"
            @keydown.esc.stop="closeSuggestions"
          />
          <template #suggestions>
            <div
              v-if="showSuggestions"
              class="mm-search-suggestions-glass mm-watchlist-suggestions"
              :style="suggestionPosition"
            >
              <ul
                id="watchlist-suggestions"
                ref="suggestionList"
                role="listbox"
                :aria-label="t('library.searchList')"
              >
                <li
                  v-for="(suggestion, index) in suggestions"
                  :id="'watchlist-option-' + index"
                  :key="suggestion"
                  role="option"
                  :aria-selected="index === selectedSuggestion"
                  :class="{ 'mm-selected': index === selectedSuggestion }"
                  @pointerdown.prevent
                  @click="chooseSuggestion(suggestion)"
                >
                  {{ suggestion }}
                </li>
              </ul>
            </div>
          </template>
        </BaseToolbarSearch>
        <div class="mm-density-heading mm-watchlist-density-heading">
          <span class="mm-result-count">{{ t('library.movieCount', filteredMovies.length) }}</span
          ><FilmCardDensityToggle v-model="density" />
        </div>
      </form> </template
    ><WatchlistLoadingState v-if="loading && !watchlist" detail :density="density" />
    <p v-if="error" class="mm-error" role="alert">
      {{ t(error) }}
      <button class="mm-button" @click="loadWatchlist">{{ t('library.retry') }}</button>
    </p>
    <p v-if="watchlist" class="mm-sr-only" role="status" aria-live="polite">
      {{
        te(reorderAnnouncement)
          ? t(reorderAnnouncement, { position: reorderPosition.toLocaleString(locale) })
          : reorderAnnouncement
      }}
    </p>
    <div
      ref="posterGrid"
      v-show="!!watchlist"
      class="mm-poster-grid mm-film-grid"
      :class="{ 'mm-reorder-grid': allowDrag, 'mm-compact': !allowDrag && density === 'compact' }"
      :aria-describedby="allowDrag ? 'reorder-help' : undefined"
    >
      <div
        v-for="(movie, index) in filteredMovies"
        :key="allowDrag ? `position-${index}` : movie.tmdb_id"
        class="mm-poster-slot"
        :data-swapy-slot="allowDrag ? `position-${index}` : undefined"
      >
        <article
          :key="movie.tmdb_id"
          class="mm-sortable-film"
          :data-swapy-item="allowDrag ? String(movie.tmdb_id) : undefined"
        >
          <div v-if="allowDrag" class="mm-drag-bar">
            <span class="mm-order-number">{{ index + 1 }}</span
            ><button
              class="mm-drag-handle"
              data-swapy-handle
              type="button"
              :disabled="saving"
              :aria-label="t('library.dragNamed', { name: movie.title || movie.title_english })"
              :title="t('library.dragHelp')"
              @click.stop.prevent
            >
              <BaseIcon name="grip" /><span>{{ t('library.move') }}</span>
            </button>
          </div>
          <div data-swapy-no-drag>
            <MovieWatchlistImageCard
              :movie="movie"
              :wishlists="otherWatchlists"
              :show-remove-item="isOwner"
              :disabled="loading || saving || allowDrag || intersectionBusy"
              :reordering="allowDrag"
              :animate="!allowDrag"
              @open="openSummary(movie.tmdb_id)"
              @remove-movie="confirmRemove(movie)"
              @copy-url="copyMovieUrl(movie.tmdb_id)"
            />
          </div>
          <div v-if="allowDrag" class="mm-order-actions" data-swapy-no-drag>
            <button
              class="mm-order-button"
              :disabled="saving || isSwapping || index === 0"
              @click="move(index, index - 1)"
              :data-focus-key="`before-${movie.tmdb_id}`"
              :aria-label="t('library.moveBefore', { name: movie.title || movie.title_english })"
            >
              <BaseIcon name="chevron-left" /><span>{{ t('library.before') }}</span>
            </button>
            <button
              class="mm-order-button"
              :disabled="saving || isSwapping || index === filteredMovies.length - 1"
              @click="move(index, index + 1)"
              :data-focus-key="`after-${movie.tmdb_id}`"
              :aria-label="t('library.moveAfter', { name: movie.title || movie.title_english })"
            >
              <span>{{ t('library.after') }}</span
              ><BaseIcon name="chevron-right" />
            </button>
          </div>
        </article>
      </div>
    </div>
    <p v-if="watchlist && !loading && !error && !filteredMovies.length" class="mm-empty">
      {{ searchText ? t('library.noSearchResults') : t('library.emptyList') }}
    </p>
    <BaseFloatingActionBtn />
    <BaseConfirmDialog :key="viewKey" ref="confirmDialogRef" @ok="removeMovie" />
    <BaseDialogFormMovieSummary v-model="showSummary" :movie-id="summaryId" />
  </BaseContainerMain>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import CoverEditor from '~/core/media-cover/CoverEditor.vue';
import ResourceCoverImage from '~/core/media-cover/ResourceCoverImage.vue';
import { coverEnabled } from '~/core/media-cover/contract';
import { useLegacyBoardAvailable } from '~/core/useLegacyBoardAvailable';
const { t, te, locale } = useI18n();
const coversOn = coverEnabled(useRuntimeConfig().public.coverImagesEnabled);
const coverSettings = ref(false),
  coverRevision = ref(0),
  coverState = ref<'idle' | 'draft' | 'pending'>('idle');
function closeCoverSettings() {
  if (coverState.value !== 'pending') {
    coverSettings.value = false;
    coverState.value = 'idle';
  }
}
const legacyBoardAvailable = useLegacyBoardAvailable();
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import type { Swapy } from 'swapy';
import BaseIcon from 'src/core/components/BaseIcon.vue';
import BaseToolbarSearch from '~/core/components/BaseToolbarSearch.vue';
import FilmCardDensityToggle from '~/core/components/FilmCardDensityToggle.vue';
import { useFilmCardDensity } from '~/core/composables/useFilmCardDensity';
import '~/core/ui/film-card-density.css';
import { useRoute } from 'vue-router';
import {
  copyWatchlistMovies,
  moveWatchlistMovie,
  isCurrentWatchlistOperation,
  orderMoviesBySlots,
} from '../utils/WatchlistDraft';
import BaseFloatingActionBtn from 'src/core/components/BaseFloatingActionBtn.vue';
import WatchlistLoadingState from '../components/WatchlistLoadingState.vue';
import BaseContainerMain from 'src/core/components/BaseContainerMain.vue';
import BaseConfirmDialog from 'src/core/components/BaseConfirmDialog.vue';
import BaseDialogFormMovieSummary from 'src/core/components/BaseDialogFormMovieSummary.vue';
import MovieWatchlistPageTitle from '../components/MovieWatchlistPageTitle.vue';
import MovieWatchlistCleanupBtn from '../components/MovieWatchlistCleanupBtn.vue';
import WatchlistFollowControls from '../components/WatchlistFollowControls.vue';
import WatchlistFollowers from '../components/WatchlistFollowers.vue';
import WatchlistCollectionIntersection from '../components/WatchlistCollectionIntersection.vue';
import MovieWatchlistImageCard from '../components/MovieWatchlistImageCard.vue';
import MovieWatchlistService from '../services/MovieWatchlistService';
import { useMovieWatchlistStore } from '../stores/MovieWatchlistStore';
import { useUserStore } from 'src/core/stores/UserStore';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';
import { showError, showSuccess } from 'src/core/utils/NotificationUtils';
const route = useRoute();
const userStore = useUserStore();
const density = useFilmCardDensity();
const store = useMovieWatchlistStore();
const watchlist = ref<WatchlistType>();
const searchText = ref('');
const searchInput = ref<HTMLInputElement>();
const suggestionsFocused = ref(false);
const selectedSuggestion = ref(-1);
const suggestionList = ref<HTMLElement>();
const suggestionPosition = ref<Record<string, string>>({});
const loading = ref(true);
const saving = ref(false);
const intersectionBusy = ref(false);
const error = ref('');
const allowDrag = ref(false);
const reorderDraft = ref<WatchlistType['movies_wishlists']>([]);
const posterGrid = ref<HTMLElement>();
const isSwapping = ref(false);
const reorderAnnouncement = ref('');
const reorderPosition = ref(0);
let swapy: Swapy | undefined;
let swapyGeneration = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
let mediaQuery: MediaQueryList | undefined;
function destroySwapy() {
  swapyGeneration++;
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = undefined;
  swapy?.destroy();
  swapy = undefined;
  isSwapping.value = false;
}
async function initializeSwapy() {
  destroySwapy();
  if (!import.meta.client || !allowDrag.value || disposed) return;
  const generation = swapyGeneration;
  await nextTick();
  try {
    const { createSwapy } = await import('swapy');
    if (generation !== swapyGeneration || !allowDrag.value || !posterGrid.value || disposed) return;
    swapy = createSwapy(posterGrid.value, {
      manualSwap: true,
      animation: mediaQuery?.matches ? 'none' : 'dynamic',
      swapMode: 'hover',
      dragOnHold: false,
      autoScrollOnDrag: true,
      enabled: !saving.value,
    });
    swapy.onBeforeSwap(() => allowDrag.value && !saving.value && isOwner.value);
    swapy.onSwapStart(() => {
      if (generation === swapyGeneration) isSwapping.value = true;
    });
    swapy.onSwap((event) => {
      if (generation !== swapyGeneration || saving.value || !isOwner.value) return;
      reorderDraft.value = orderMoviesBySlots(reorderDraft.value, event.newSlotItemMap.asArray);
    });
    swapy.onSwapEnd((event) => {
      if (generation !== swapyGeneration) return;
      reorderAnnouncement.value = event.hasChanged
        ? 'library.orderChanged'
        : 'library.orderUnchanged';
      if (!event.hasChanged) {
        isSwapping.value = false;
        return;
      }
      // Swapy 1.0.5 captures the handle DOM node at creation. Vue manualSwap
      // recreates moved item nodes; rebind after its 300ms dynamic drop animation.
      // Keep controls locked during that short settling period, including touch.
      swapy?.enable(false);
      settleTimer = setTimeout(
        () => {
          if (generation === swapyGeneration) void initializeSwapy();
        },
        mediaQuery?.matches ? 32 : 320,
      );
    });
  } catch {
    reorderAnnouncement.value = 'library.dragUnavailable';
  }
}
watch(
  allowDrag,
  (enabled) => {
    if (enabled) void initializeSwapy();
    else destroySwapy();
  },
  { flush: 'post' },
);
watch(saving, (value) => swapy?.enable(!value && allowDrag.value));
function onMotionPreferenceChange() {
  if (allowDrag.value) void initializeSwapy();
}
onMounted(() => {
  mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  mediaQuery.addEventListener('change', onMotionPreferenceChange);
});
const summaryId = ref<number>();
const showSummary = ref(false);
const removeTarget = ref<{ listId: string; movieId: number; accountId: string }>();
const confirmDialogRef = ref<InstanceType<typeof BaseConfirmDialog>>();
const viewKey = computed(
  () => `${String(route.params.id || '')}:${userStore.user.id}:${userStore.user.generation}`,
);
watch(
  viewKey,
  () => {
    coverSettings.value = false;
    coverState.value = 'idle';
    coverRevision.value++;
  },
  { flush: 'sync' },
);
const isOwner = computed(
  () =>
    !!watchlist.value &&
    userStore.user.isLoged &&
    watchlist.value.user.id === userStore.user.id &&
    watchlist.value.id === String(route.params.id || ''),
);
const canCopyLink = computed(
  () =>
    !loading.value &&
    !saving.value &&
    !error.value &&
    userStore.user.isLoged &&
    watchlist.value?.shareable === true &&
    watchlist.value.id === String(route.params.id || ''),
);
const mutationBlocked = computed(
  () =>
    loading.value || saving.value || allowDrag.value || intersectionBusy.value || !isOwner.value,
);
const otherWatchlists = computed(() =>
  store.watchlists.filter(
    (list) => list.id !== watchlist.value?.id && list.user.id === userStore.user.id,
  ),
);
const filteredMovies = computed(() => {
  if (allowDrag.value) return reorderDraft.value;
  const query = searchText.value.trim().toLocaleLowerCase();
  return (watchlist.value?.movies_wishlists || []).filter(
    (movie) =>
      !query ||
      (movie.title || '').toLocaleLowerCase().includes(query) ||
      (movie.title_english || '').toLocaleLowerCase().includes(query),
  );
});
// Suggestions are a bounded view of the very same local bilingual filter.
const suggestions = computed(() => {
  if (!searchText.value.trim()) return [];
  const labels = new Set<string>();
  for (const movie of filteredMovies.value) {
    const label = movie.title || movie.title_english;
    if (label) labels.add(label);
    if (labels.size === 8) break;
  }
  return [...labels];
});
const showSuggestions = computed(
  () =>
    suggestionsFocused.value &&
    !loading.value &&
    !saving.value &&
    !allowDrag.value &&
    suggestions.value.length > 0,
);
function closeSuggestions() {
  suggestionsFocused.value = false;
  selectedSuggestion.value = -1;
}
function onSearchInput() {
  selectedSuggestion.value = -1;
  suggestionsFocused.value = true;
}
function chooseSuggestion(title: string) {
  searchText.value = title;
  closeSuggestions();
}
function submitSearch() {
  const selected = suggestions.value[selectedSuggestion.value];
  if (showSuggestions.value && selected !== undefined) chooseSuggestion(selected);
  else closeSuggestions();
}
function moveSuggestion(offset: number) {
  suggestionsFocused.value = true;
  if (!suggestions.value.length) return;
  const count = suggestions.value.length;
  selectedSuggestion.value =
    selectedSuggestion.value < 0
      ? offset > 0
        ? 0
        : count - 1
      : (selectedSuggestion.value + offset + count) % count;
  void nextTick(() => {
    const list = suggestionList.value;
    const option = list?.children[selectedSuggestion.value] as HTMLElement | undefined;
    if (!list || !option) return;
    const lr = list.getBoundingClientRect(),
      or = option.getBoundingClientRect();
    if (or.bottom > lr.bottom) list.scrollTop += or.bottom - lr.bottom;
    else if (or.top < lr.top) list.scrollTop -= lr.top - or.top;
  });
}
function placeSuggestions() {
  const field = searchInput.value?.closest('.mm-toolbar-search');
  const control = searchInput.value?.closest('.mm-toolbar-search-control');
  if (!showSuggestions.value || !field || !control) return;
  const box = field.getBoundingClientRect();
  const input = control.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const right = x + (viewport?.width ?? window.innerWidth);
  const bottom = y + (viewport?.height ?? window.innerHeight);
  if (input.bottom < y || input.top > bottom) {
    closeSuggestions();
    return;
  }
  const above = input.top - y - 12;
  const below = bottom - input.bottom - 12;
  const opensAbove = below < Math.min(280, above);
  const width = Math.min(input.width, right - x - 16);
  const left = Math.max(x + 8, Math.min(input.left, right - width - 8));
  suggestionPosition.value = {
    top: opensAbove ? 'auto' : `${input.bottom - box.top + 4}px`,
    bottom: opensAbove ? `${box.bottom - input.top + 4}px` : 'auto',
    left: `${left - box.left}px`,
    right: 'auto',
    width: `${Math.max(0, width)}px`,
    '--mm-suggestion-height': `${Math.max(0, Math.min(280, opensAbove ? above : below))}px`,
  };
}
function stopSuggestionPositioning() {
  if (!import.meta.client) return;
  window.removeEventListener('scroll', placeSuggestions, true);
  window.removeEventListener('resize', placeSuggestions);
  window.visualViewport?.removeEventListener('resize', placeSuggestions);
  window.visualViewport?.removeEventListener('scroll', placeSuggestions);
}
watch(showSuggestions, async (visible) => {
  stopSuggestionPositioning();
  if (!visible || !import.meta.client) return;
  await nextTick();
  if (!showSuggestions.value) return;
  placeSuggestions();
  window.addEventListener('scroll', placeSuggestions, true);
  window.addEventListener('resize', placeSuggestions);
  window.visualViewport?.addEventListener('resize', placeSuggestions);
  window.visualViewport?.addEventListener('scroll', placeSuggestions);
});
watch(suggestions, () => {
  selectedSuggestion.value = -1;
});
watch([loading, saving, allowDrag], () => {
  if (loading.value || saving.value || allowDrag.value) closeSuggestions();
});
let loadVersion = 0;
let disposed = false;
onMounted(loadWatchlist);
watch(viewKey, loadWatchlist);
onBeforeUnmount(() => {
  disposed = true;
  stopSuggestionPositioning();
  loadVersion++;
  destroySwapy();
  mediaQuery?.removeEventListener('change', onMotionPreferenceChange);
});
async function loadWatchlist() {
  const version = ++loadVersion;
  const id = String(route.params.id || '');
  const accountId = userStore.user.id;
  loading.value = true;
  error.value = '';
  allowDrag.value = false;
  saving.value = false;
  intersectionBusy.value = false;
  watchlist.value = undefined;
  reorderDraft.value = [];
  removeTarget.value = undefined;
  showSummary.value = false;
  searchText.value = '';
  closeSuggestions();
  const current = () =>
    !disposed &&
    version === loadVersion &&
    userStore.user.id === accountId &&
    String(route.params.id || '') === id;
  if (!userStore.user.isLoged || !id) {
    loading.value = false;
    return;
  }
  try {
    await store.getWatchlists();
    if (!current()) return;
    const result = await MovieWatchlistService.searchWatchlistById(id);
    if (current()) setWatchlist(result);
  } catch {
    if (current()) error.value = 'library.loadListFailed';
  } finally {
    if (current()) loading.value = false;
  }
}
function setWatchlist(value: WatchlistType) {
  if (disposed || value.id !== String(route.params.id || '')) return;
  watchlist.value = { ...value, movies_wishlists: [...(value.movies_wishlists || [])] };
  const index = store.watchlists.findIndex((list) => list.id === value.id);
  if (index !== -1) store.watchlists[index] = value;
}
async function clearSearch() {
  searchText.value = '';
  closeSuggestions();
  await nextTick();
  searchInput.value?.focus();
}
async function persist(value: WatchlistType, reorder = false): Promise<boolean> {
  if (
    !isOwner.value ||
    loading.value ||
    saving.value ||
    intersectionBusy.value ||
    value.id !== watchlist.value?.id ||
    (allowDrag.value && !reorder)
  )
    return false;
  const id = value.id;
  const accountId = userStore.user.id;
  const version = loadVersion;
  const session = userStore.user;
  const scope = { listId: id, accountId, generation: version };
  const current = () =>
    !disposed &&
    session === userStore.user &&
    isCurrentWatchlistOperation(scope, {
      listId: String(route.params.id || ''),
      accountId: userStore.user.id,
      generation: loadVersion,
    }) &&
    isOwner.value;
  const payload = {
    ...value,
    movies_wishlists: copyWatchlistMovies(value.movies_wishlists),
  };
  saving.value = true;
  try {
    const result = await MovieWatchlistService.updateWatchlist(payload);
    if (!current()) return false;
    setWatchlist(result);
    return true;
  } catch {
    if (current()) showError('library.saveFailed');
    return false;
  } finally {
    if (current()) saving.value = false;
  }
}
async function renameWatchlist(name: string) {
  if (mutationBlocked.value || !watchlist.value) return false;
  const saved = await persist({ ...watchlist.value, name });
  if (saved) showSuccess('library.nameUpdated');
  return saved;
}
async function refreshIntersection(): Promise<boolean> {
  if (!watchlist.value || !isOwner.value) return false;
  const id = watchlist.value.id,
    generation = userStore.user.generation,
    version = loadVersion;
  try {
    const result = await MovieWatchlistService.searchWatchlistById(id);
    if (
      disposed ||
      version !== loadVersion ||
      generation !== userStore.user.generation ||
      !isOwner.value ||
      result.id !== id
    )
      return false;
    setWatchlist(result);
    return true;
  } catch {
    return false;
  }
}
async function removeRated(ids: number[]) {
  if (mutationBlocked.value || !watchlist.value) return false;
  const saved = await persist({
    ...watchlist.value,
    movies_wishlists: watchlist.value.movies_wishlists.filter(
      (movie) => !ids.includes(movie.tmdb_id),
    ),
  });
  if (saved) showSuccess('library.moviesRemoved');
  return saved;
}
async function onShareToggle(event: Event) {
  const input = event.target as HTMLInputElement;
  await changeShareable(input.checked);
  if (!disposed) input.checked = watchlist.value?.shareable || false;
}
async function changeShareable(value: boolean) {
  if (!mutationBlocked.value && watchlist.value)
    await persist({ ...watchlist.value, shareable: value });
}
function openSummary(id: number) {
  if (loading.value || saving.value || allowDrag.value || intersectionBusy.value) return;
  summaryId.value = id;
  showSummary.value = true;
}
function confirmRemove(movie: WatchlistType['movies_wishlists'][number]) {
  if (mutationBlocked.value || !watchlist.value) return;
  removeTarget.value = {
    listId: watchlist.value.id,
    movieId: movie.tmdb_id,
    accountId: userStore.user.id,
  };
  confirmDialogRef.value?.show({
    title: () => t('library.removeMovie'),
    message: () => t('library.removeNamed', { name: movie.title || movie.title_english }),
    focus: 'cancel',
    ok: () => t('library.remove'),
  });
}
async function removeMovie() {
  const target = removeTarget.value;
  removeTarget.value = undefined;
  if (
    mutationBlocked.value ||
    !watchlist.value ||
    !target ||
    target.listId !== watchlist.value.id ||
    target.accountId !== userStore.user.id
  )
    return;
  const saved = await persist({
    ...watchlist.value,
    movies_wishlists: watchlist.value.movies_wishlists.filter(
      (movie) => movie.tmdb_id !== target.movieId,
    ),
  });
  if (saved) showSuccess('library.movieRemoved');
}
async function copyMovieUrl(id: number) {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/movie/discover?movie=${id}`);
    showSuccess('library.urlCopied');
  } catch {
    showError('library.copyUrlFailed');
  }
}
function startReorder() {
  if (mutationBlocked.value || !watchlist.value) return;
  searchText.value = '';
  closeSuggestions();
  reorderDraft.value = copyWatchlistMovies(watchlist.value.movies_wishlists);
  allowDrag.value = true;
}
async function move(from: number, to: number) {
  if (
    !allowDrag.value ||
    saving.value ||
    isSwapping.value ||
    !isOwner.value ||
    to < 0 ||
    to >= reorderDraft.value.length
  )
    return;
  const focusKey = (document.activeElement as HTMLElement | null)?.dataset.focusKey;
  destroySwapy();
  reorderDraft.value = moveWatchlistMovie(reorderDraft.value, from, to);
  reorderPosition.value = to + 1;
  reorderAnnouncement.value = 'library.movedPosition';
  await initializeSwapy();
  await nextTick();
  if (focusKey) {
    const button = posterGrid.value?.querySelector<HTMLButtonElement>(
      `[data-focus-key="${focusKey}"]`,
    );
    if (button && !button.disabled) button.focus();
    else
      button?.closest('article')?.querySelector<HTMLButtonElement>('[data-swapy-handle]')?.focus();
  }
}
async function saveReorder() {
  if (!watchlist.value || !allowDrag.value || !isOwner.value || isSwapping.value) return;
  if (await persist({ ...watchlist.value, movies_wishlists: reorderDraft.value }, true)) {
    allowDrag.value = false;
    reorderDraft.value = [];
    showSuccess('library.reordered');
  }
}
function cancelReorder() {
  if (saving.value || isSwapping.value) return;
  allowDrag.value = false;
  reorderDraft.value = [];
  reorderAnnouncement.value = 'library.orderDiscarded';
}
</script>

<style scoped>
.mm-watchlist-cover:deep(img) {
  max-width: 640px;
  margin: 0 auto 16px;
  border-radius: 14px;
}
.mm-back-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0 0 16px;
  color: var(--mm-muted);
  font-size: 0.8rem;
  text-decoration: none;
  min-height: 28px;
}
.mm-back-link svg {
  width: 16px;
}
.mm-back-link:hover {
  color: var(--mm-text);
}
.mm-detail-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-bottom: 20px;
}
.mm-list-utilities {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
  gap: 16px;
}
.mm-cover-settings-short {
  display: none;
}
.mm-visibility-control {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
  color: var(--mm-muted);
  min-height: 44px;
}
.mm-visibility-control input {
  width: 16px;
  height: 16px;
  accent-color: var(--primary);
}
.mm-reorder-entry {
  display: inline-flex;
  gap: 8px;
  align-items: center;
}
.mm-watchlist-suggestions {
  color: var(--mm-text);
}
.mm-watchlist-suggestions ul {
  list-style: none;
  margin: 0;
  padding: 6px;
  max-height: var(--mm-suggestion-height, 280px);
  overflow: auto;
  overscroll-behavior: contain;
}
.mm-watchlist-suggestions li {
  min-height: 44px;
  padding: 10px;
  border-radius: 8px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.mm-watchlist-suggestions li:hover,
.mm-watchlist-suggestions .mm-selected {
  background: var(--grey-mid);
}
.mm-poster-grid {
  --mm-film-card-min: 150px;
  --mm-film-card-gap: 24px 18px;
}
.mm-watchlist-density-heading {
  justify-content: flex-end;
}
@container movie-browse (max-width: 46em) {
  .mm-browse-toolbar-watchlist {
    grid-template-columns: minmax(0, 1fr);
  }
  .mm-watchlist-density-heading {
    justify-content: space-between;
  }
}
.mm-poster-slot {
  min-width: 0;
  border-radius: 14px;
}
.mm-sortable-film {
  min-width: 0;
  touch-action: pan-y;
}
.mm-reorder-grid .mm-sortable-film {
  padding: 8px;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  background: var(--mm-surface);
}
.mm-reorder-intro {
  margin-bottom: 12px;
}
.mm-reorder-intro strong {
  font-size: 0.9rem;
}
.mm-reorder-intro p {
  margin: 4px 0 0;
  color: var(--mm-muted);
  font-size: 0.78rem;
}
.mm-reorder-toolbar {
  position: sticky;
  top: calc(var(--mm-sticky-top, 0px) + 8px);
  z-index: 18;
  box-shadow: 0 4px 16px #0001;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 35%, var(--mm-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--primary) 5%, var(--mm-surface));
  padding: 8px 12px;
  margin-bottom: 20px;
}
.mm-unsaved-label {
  color: var(--mm-muted);
  font-size: 0.75rem;
}
.mm-reorder-toolbar p {
  color: var(--mm-muted);
  font-size: 0.78rem;
  margin: 5px 0 0;
  max-width: 470px;
}
.mm-reorder-toolbar .mm-actions {
  margin: 0;
}
.mm-drag-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 5px;
  margin: -2px 0 5px;
}
.mm-order-number {
  color: var(--mm-muted);
  font-size: 0.75rem;
  padding-left: 6px;
  font-variant-numeric: tabular-nums;
}
.mm-drag-handle {
  display: inline-flex;
  min-height: 44px;
  min-width: 44px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 8px;
  padding: 7px 10px;
  color: var(--mm-text);
  background: var(--mm-raised);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  font-size: 0.75rem;
}
.mm-drag-handle:active {
  cursor: grabbing;
}
.mm-drag-handle svg {
  pointer-events: none;
}
.mm-order-actions {
  display: flex;
  justify-content: space-between;
  border-top: 1px solid var(--mm-border);
  margin-top: 10px;
  padding-top: 6px;
  gap: 4px;
}
.mm-order-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  gap: 3px;
  font-size: 0.7rem;
  border-radius: 8px;
  flex: 1;
}
.mm-order-button svg {
  width: 14px;
}
.mm-order-button:hover:not(:disabled) {
  background: var(--mm-raised);
}
.mm-order-button:disabled {
  opacity: 0.35;
}
[data-swapy-highlighted] {
  outline: 2px solid var(--primary);
  outline-offset: 4px;
  background: color-mix(in srgb, var(--primary) 8%, transparent);
}
[data-swapy-dragging] {
  box-shadow: 0 18px 44px #0005;
  border-color: var(--primary) !important;
  cursor: grabbing;
}
@media (min-width: 601px) and (max-width: 700px) {
  .mm-film-grid.mm-reorder-grid {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 24px 18px;
  }
}
@media (max-width: 600px) {
  .mm-back-link {
    margin-bottom: 8px;
  }
  .mm-detail-top {
    gap: 6px;
    margin-bottom: 12px;
  }
  .mm-list-utilities {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    gap: 8px;
  }
  .mm-list-utilities > :deep(.mm-button),
  .mm-list-utilities > .mm-visibility-control {
    min-width: 0;
    min-height: 44px;
    padding: 8px;
    gap: 6px;
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }
  .mm-list-utilities > :deep(.mm-button svg),
  .mm-visibility-control input {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
  }
  .mm-cover-settings-full {
    display: none;
  }
  .mm-cover-settings-short {
    display: inline;
  }
  .mm-reorder-toolbar {
    padding: 8px;
    gap: 8px;
    flex-wrap: nowrap;
  }
  .mm-reorder-toolbar .mm-button {
    min-height: 44px;
    padding: 8px 12px;
    font-size: 0.75rem;
  }
  .mm-reorder-toolbar .mm-actions {
    margin-left: auto;
    justify-content: flex-end;
    flex-wrap: nowrap;
    gap: 6px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .mm-sortable-film,
  .mm-poster-slot {
    transition: none !important;
    animation: none !important;
  }
}
</style>
