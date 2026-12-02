<template>
  <button
    type="button"
    class="mm-button mm-intersection-trigger"
    :disabled="disabled || busy"
    @click="openReview"
  >
    <BaseIcon name="check" />{{ t('library.intersectionAction') }}
  </button>
  <BaseModal
    :model-value="open"
    :title="t('library.intersectionTitle')"
    class="mm-intersection-modal"
    @update:model-value="setOpen"
  >
    <section v-if="open" class="mm-intersection-dialog">
      <p class="mm-intersection-help">
        {{ t('library.intersectionHelp', { name: wishlist.name }) }}
      </p>
      <BaseSelect
        v-model="collection"
        :label="t('library.intersectionCollection')"
        :options="collectionOptions"
        :disabled="busy || directoryLoading"
        inline
        @change="review"
      />
      <button
        v-if="directoryCursor"
        type="button"
        class="mm-button"
        :disabled="busy || directoryLoading"
        @click="loadCollections(directoryCursor)"
      >
        <BaseIcon name="chevron-down" />{{ t('library.intersectionMoreCollections') }}
      </button>
      <p v-if="directoryLoading" role="status">{{ t('library.intersectionLoading') }}</p>
      <p v-if="problem" class="mm-error" role="alert">{{ t(problem) }}</p>
      <button
        v-if="needsReview"
        type="button"
        class="mm-button mm-intersection-refresh"
        :disabled="busy"
        @click="retryReview"
      >
        <BaseIcon name="refresh" />{{ t('library.intersectionRefresh') }}
      </button>
      <div v-if="collection && !needsReview" class="mm-intersection-results">
        <p v-if="busy && !ids.length" role="status">{{ t('library.intersectionLoading') }}</p>
        <p v-else-if="!ids.length && !busy" class="mm-empty">
          {{ t('library.intersectionEmpty') }}
        </p>
        <template v-if="ids.length">
          <div class="mm-intersection-toolbar">
            <span role="status">{{ t('library.intersectionSelected', selected.length) }}</span>
            <button
              type="button"
              class="mm-button mm-intersection-positive"
              :aria-label="t('library.intersectionSelectVisible')"
              :disabled="busy || confirming || selected.length >= 100"
              @click="selectVisible"
            >
              <BaseIcon name="check" />{{ t('library.intersectionSelectCompact') }}
            </button>
            <button
              type="button"
              class="mm-button mm-intersection-neutral"
              :aria-label="t('library.intersectionClear')"
              :disabled="busy || confirming || !selected.length"
              @click="selected = []"
            >
              <BaseIcon name="close" />{{ t('library.intersectionClearCompact') }}
            </button>
          </div>
          <ul class="mm-intersection-list">
            <li
              v-for="movie in movies"
              :key="movie.tmdb_id"
              :class="{ 'mm-intersection-picked': selected.includes(movie.tmdb_id) }"
            >
              <label
                ><input
                  type="checkbox"
                  class="mm-choice"
                  :value="movie.tmdb_id"
                  v-model="selected"
                  :disabled="
                    busy ||
                    confirming ||
                    (selected.length >= 100 && !selected.includes(movie.tmdb_id))
                  "
                />
                <BaseCardImage
                  class="mm-intersection-poster"
                  :src="tmdbImageUrl(imageBase, movie.url_image, 'w92')"
                  alt=""
                  :animate="false"
                  width="40px"
                  height="60px"
                  sizes="40px"
                  aria-hidden="true"
                />
                <span class="mm-intersection-film-title">{{
                  movie.title || movie.title_english || movie.tmdb_id
                }}</span>
              </label>
            </li>
          </ul>
          <button
            v-if="cursor !== null"
            type="button"
            class="mm-button"
            :disabled="busy || confirming"
            @click="loadMatches(cursor)"
          >
            <BaseIcon name="chevron-down" />{{ t('library.intersectionMoreMovies') }}
          </button>
          <div v-if="!confirming" class="mm-actions">
            <button
              type="button"
              class="mm-button mm-intersection-review mm-intersection-positive"
              :disabled="busy || !selected.length"
              @click="confirming = true"
            >
              <BaseIcon name="chevron-right" />{{ t('library.intersectionReviewSelection') }}
            </button>
          </div>
          <div
            v-else
            class="mm-intersection-confirm"
            role="group"
            :aria-label="t('library.intersectionReviewSelection')"
          >
            <p>
              {{
                t(
                  'library.intersectionConfirm',
                  {
                    count: selected.length,
                    list: wishlist.name,
                    collection: collectionName,
                  },
                  selected.length,
                )
              }}
            </p>
            <div class="mm-actions">
              <button type="button" class="mm-button" :disabled="busy" @click="confirming = false">
                <BaseIcon name="close" />{{ t('library.cancel') }}</button
              ><button
                type="button"
                class="mm-button mm-button-danger mm-intersection-remove"
                :disabled="busy || !selected.length"
                @click="remove"
              >
                <BaseIcon name="check" />{{ t('library.remove') }}
              </button>
            </div>
          </div>
        </template>
      </div>
    </section>
  </BaseModal>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseCardImage from '~/core/components/BaseCardImage.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { useRuntimeConfig } from '#imports';
import { tmdbImageUrl } from '~/modules/movie/utils/MovieStateUtils';
import { useUserStore } from '~/core/stores/UserStore';
import type { WatchlistType } from '~/core/types/movie-watchlist/WatchlistType';
import RankingService, { type RankingSummary } from '~/modules/ranking/services/RankingService';
import Service from '../services/WatchlistIntersectionService';
const { t } = useI18n();
const imageBase = String(useRuntimeConfig().public.tmdbImageBase).replace(/\/$/, '');
const props = defineProps<{
  wishlist: WatchlistType;
  disabled?: boolean;
  refresh: () => Promise<boolean>;
}>();
const emit = defineEmits<{ busy: [value: boolean] }>();
const user = useUserStore();
const scope = computed(() =>
  user.user.isLoged && user.user.id === props.wishlist.user.id && user.user.generation
    ? `${user.user.id}:${user.user.generation}:${props.wishlist.id}`
    : '',
);
const open = ref(false),
  busy = ref(false),
  directoryLoading = ref(false),
  confirming = ref(false),
  needsReview = ref(false);
const collection = ref(''),
  problem = ref('');
const collections = ref<RankingSummary[]>([]),
  directoryCursor = ref<string | null>(null);
const ids = ref<number[]>([]),
  selected = ref<number[]>([]),
  cursor = ref<number | null>(null);
const collectionOptions = computed(() => [
  { value: '', label: t('library.intersectionChoose') },
  ...collections.value.map((item) => ({
    value: item.ranking_id,
    label: item.name || item.ranking_id,
  })),
]);
const collectionName = computed(
  () =>
    collections.value.find((item) => item.ranking_id === collection.value)?.name ||
    collection.value,
);
const movies = computed(() =>
  ids.value.flatMap((id) => {
    const movie = props.wishlist.movies_wishlists.find((item) => item.tmdb_id === id);
    return movie ? [movie] : [];
  }),
);
let lifecycle = 0;
let disposed = false;
const current = (version: number, account: string) =>
  !disposed && open.value && lifecycle === version && scope.value === account && !!account;
function resetMatches() {
  ids.value = [];
  selected.value = [];
  cursor.value = null;
  confirming.value = false;
  needsReview.value = false;
  problem.value = '';
}
function setOpen(value: boolean) {
  if (value || !open.value) return;
  lifecycle++;
  open.value = false;
  collection.value = '';
  collections.value = [];
  directoryCursor.value = null;
  directoryLoading.value = false;
  resetMatches();
}
async function openReview() {
  if (!scope.value || props.disabled || busy.value) return;
  lifecycle++;
  open.value = true;
  const version = lifecycle,
    account = scope.value;
  directoryLoading.value = true;
  busy.value = true;
  emit('busy', true);
  let refreshed = false;
  try {
    refreshed = await props.refresh();
  } catch {
    /* require retry */
  } finally {
    if (scope.value === account) {
      busy.value = false;
      emit('busy', false);
    }
  }
  if (!current(version, account)) return;
  directoryLoading.value = false;
  if (!refreshed) {
    needsReview.value = true;
    problem.value = 'library.intersectionFailed';
    return;
  }
  await loadCollections(null);
}
watch(scope, () => {
  setOpen(false);
  busy.value = false;
  emit('busy', false);
});
onBeforeUnmount(() => {
  disposed = true;
  lifecycle++;
  emit('busy', false);
});
async function loadCollections(after: string | null) {
  if (!open.value || !scope.value || directoryLoading.value) return;
  const version = lifecycle,
    account = scope.value;
  directoryLoading.value = true;
  problem.value = '';
  try {
    const page = await RankingService.list(after || undefined, undefined, 50);
    if (!current(version, account)) return;
    if (page.next_cursor && page.next_cursor === after) throw new Error('Invalid cursor');
    const old = after ? collections.value : [];
    collections.value = [
      ...old,
      ...page.items.filter(
        (item) =>
          item.capabilities.includes('READ') &&
          !old.some((existing) => existing.ranking_id === item.ranking_id),
      ),
    ];
    directoryCursor.value = page.next_cursor;
  } catch {
    if (current(version, account)) {
      problem.value = 'library.intersectionFailed';
      directoryCursor.value = null;
      needsReview.value = true;
    }
  } finally {
    if (current(version, account)) directoryLoading.value = false;
  }
}
function review() {
  lifecycle++;
  directoryLoading.value = false;
  resetMatches();
  if (collection.value) void loadMatches(null);
}
async function loadMatches(after: number | null) {
  if (!open.value || !scope.value || !collection.value || busy.value) return;
  const version = lifecycle,
    account = scope.value,
    target = collection.value;
  busy.value = true;
  try {
    const result = await Service.list(target, props.wishlist.id, after ?? undefined);
    if (!current(version, account)) return;
    const received = result.items.map((item) => item.tmdb_id);
    if (
      received.some((id) => !props.wishlist.movies_wishlists.some((movie) => movie.tmdb_id === id))
    )
      throw new Error('Stale watchlist');
    ids.value = [...(after === null ? [] : ids.value), ...received];
    cursor.value = result.next_cursor;
  } catch {
    if (current(version, account)) {
      resetMatches();
      needsReview.value = true;
      problem.value = 'library.intersectionFailed';
    }
  } finally {
    if (current(version, account)) busy.value = false;
    else if (scope.value === account) busy.value = false;
  }
}
function selectVisible() {
  selected.value = [
    ...new Set([...selected.value, ...movies.value.map((movie) => movie.tmdb_id)]),
  ].slice(0, 100);
}
async function retryReview() {
  if (busy.value || !scope.value) return;
  const version = lifecycle,
    account = scope.value;
  busy.value = true;
  emit('busy', true);
  let refreshed = false;
  try {
    refreshed = await props.refresh();
  } catch {
    /* remain blocked */
  } finally {
    if (scope.value === account) {
      busy.value = false;
      emit('busy', false);
    }
  }
  if (!current(version, account) || !refreshed) return;
  if (collection.value) review();
  else {
    needsReview.value = false;
    await loadCollections(null);
  }
}
async function remove() {
  if (
    !confirming.value ||
    busy.value ||
    props.disabled ||
    !open.value ||
    !scope.value ||
    !collection.value ||
    !selected.value.length ||
    selected.value.some((id) => !ids.value.includes(id))
  )
    return;
  const version = lifecycle,
    account = scope.value,
    target = collection.value,
    chosen = [...selected.value];
  busy.value = true;
  emit('busy', true);
  let verified = false,
    refreshed = false,
    stale = false;
  try {
    await Service.remove(target, props.wishlist.id, chosen);
    verified = true;
  } catch (error) {
    stale =
      !!error &&
      typeof error === 'object' &&
      'response' in error &&
      (error.response as { status?: number })?.status === 409;
  }
  try {
    if (scope.value === account) refreshed = await props.refresh();
  } catch {
    /* review required */
  } finally {
    if (scope.value === account) {
      busy.value = false;
      emit('busy', false);
    }
  }
  if (!current(version, account)) return;
  resetMatches();
  if (verified && refreshed) {
    setOpen(false);
    return;
  }
  needsReview.value = true;
  problem.value = stale ? 'library.intersectionStale' : 'library.intersectionUncertain';
}
</script>
<style scoped>
.mm-intersection-modal {
  width: min(650px, calc(100vw - 24px));
  font-size: 1rem;
  line-height: 1.5;
  letter-spacing: normal;
}
.mm-intersection-modal :deep(.mm-modal-content) {
  padding: 24px;
}
.mm-intersection-modal :deep(.mm-modal-header) {
  margin-bottom: 12px;
}
.mm-intersection-modal :deep(.mm-modal-header h2) {
  font-size: 1.5rem;
  line-height: 1.25;
  font-weight: 700;
}
.mm-intersection-trigger {
  margin-bottom: 14px;
  min-height: 44px;
}
.mm-intersection-dialog {
  display: grid;
  gap: 12px;
  min-width: 0;
  color: var(--mm-text);
}
.mm-intersection-dialog p {
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-intersection-help {
  color: var(--mm-muted);
  font-size: 0.9rem;
  line-height: 1.5;
}
.mm-intersection-dialog :deep(.mm-select-trigger) {
  border-radius: 12px;
  font-size: 0.95rem;
}
.mm-intersection-results {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding-top: 12px;
  border-top: 1px solid var(--mm-border);
}
.mm-intersection-toolbar,
.mm-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.mm-intersection-toolbar span {
  flex: 1 0 100%;
  font-weight: 600;
  color: var(--mm-link);
  font-size: 0.85rem;
}
.mm-intersection-toolbar button {
  flex: 0 1 auto;
}
.mm-intersection-toolbar,
.mm-actions {
  justify-content: flex-start;
}
.mm-actions {
  justify-content: flex-end;
}
.mm-intersection-list {
  list-style: none;
  margin: 0;
  padding: 2px;
  max-height: min(42dvh, 340px);
  overflow: auto;
  display: grid;
  gap: 6px;
}
.mm-intersection-list li {
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--mm-raised) 70%, transparent);
}
.mm-intersection-list li.mm-intersection-picked {
  border-color: var(--mm-link);
  background: color-mix(in srgb, var(--mm-accent) 10%, var(--mm-surface));
}
.mm-intersection-list label {
  display: flex;
  gap: 12px;
  min-height: 64px;
  align-items: center;
  padding: 6px 10px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.mm-intersection-list input {
  flex-shrink: 0;
}
.mm-intersection-poster {
  flex: 0 0 40px;
  border-radius: 7px;
}
.mm-intersection-poster :deep(.mm-poster-fallback small) {
  display: none;
}
.mm-intersection-film-title {
  min-width: 0;
  flex: 1;
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.35;
}
.mm-intersection-confirm {
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  padding: 12px;
  display: grid;
  gap: 12px;
  background: color-mix(in srgb, var(--mm-raised) 70%, transparent);
}
.mm-intersection-positive:not(:disabled) {
  color: light-dark(#24613f, #9ad5af);
  background: rgb(42 152 91 / 12%);
  border-color: rgb(42 152 91 / 32%);
}
.mm-intersection-positive:not(:disabled):hover {
  background: rgb(42 152 91 / 20%);
}
.mm-intersection-neutral:not(:disabled) {
  color: var(--mm-text);
  border-color: var(--mm-border);
}
.mm-intersection-remove:not(:disabled) {
  color: var(--mm-danger-text);
  border-color: var(--mm-danger-text);
}
.mm-intersection-dialog button {
  min-height: 44px;
  font-size: 0.85rem;
  white-space: nowrap;
  max-width: 100%;
}
.mm-intersection-dialog button :deep(svg) {
  width: 16px;
  height: 16px;
}
@media (max-width: 520px) {
  .mm-intersection-modal :deep(.mm-modal-content) {
    padding: 16px;
  }
  .mm-intersection-toolbar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .mm-intersection-toolbar span {
    grid-column: 1 / -1;
  }
  .mm-intersection-toolbar button {
    min-width: 0;
    width: 100%;
    padding-inline: 8px;
    gap: 5px;
    justify-content: center;
  }
  .mm-actions button {
    flex: 1 1 auto;
  }
}
</style>
