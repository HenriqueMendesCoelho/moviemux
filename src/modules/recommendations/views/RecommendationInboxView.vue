<script setup lang="ts">
import MiniProfileName from '~/modules/profile/mini-profile/components/MiniProfileName.vue';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseDialogFormMovieSummary from '~/core/components/BaseDialogFormMovieSummary.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import MovieDiscoverMenuWatchlist from '~/modules/movie-discover/components/MovieDiscoverMenuWatchlist.vue';
import { useMovieWatchlistStore } from '~/modules/movie-watchlist/stores/MovieWatchlistStore';
import { tmdbImageUrl } from '~/modules/movie/utils/MovieStateUtils';
import {
  isRecommendationId,
  type RecommendationDirection,
  type RecommendationItem,
} from '../contract';
import { RecommendationService } from '../service';
import { recommendationSessionKey, useRecommendationUnread } from '../unread';

const { t, locale } = useI18n();
const props = withDefaults(
  defineProps<{ requestedDirection?: RecommendationDirection; requestedRecommendation?: string }>(),
  {
    requestedDirection: 'INCOMING',
  },
);
const emit = defineEmits<{ directionChange: [direction: RecommendationDirection] }>();
const user = useUserStore();
const session = computed(() => recommendationSessionKey(user));
const unread = useRecommendationUnread();
const watchlistStore = useMovieWatchlistStore();
const imageBase = String(useRuntimeConfig().public.tmdbImageBase || '');
const direction = ref<RecommendationDirection>(props.requestedDirection);
const items = ref<RecommendationItem[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const loaded = ref(false);
const realtimePending = ref(false);
const loadError = ref(false);
const failedMore = ref(false);
const expandedCards = ref(new Set<string>());
const moreSentinel = ref<HTMLElement>();
const seenCursors = new Set<string>();
let observer: IntersectionObserver | undefined;
const resolvedTarget = ref('');
let targetBudget = 5;
let targetHeadFreshened = false;
let targetEpoch = 0;
let resolvingTarget = false;
const targetWaiting = computed(() =>
  Boolean(
    props.requestedRecommendation &&
    direction.value === props.requestedDirection &&
    loaded.value &&
    resolvedTarget.value !== props.requestedRecommendation &&
    !loading.value,
  ),
);
const busy = ref('');
const feedback = ref<{ id: string; key: string } | null>(null);
const announcement = ref('');
const replyFor = ref('');
const replyDraft = ref('');
const posterFailures = ref(new Set<string>());
const details = ref<number>();
const detailsOpen = ref(false);
const watchlistMovie = ref<number>();
const watchlistOpen = ref(false);
const watchlistLoading = ref(false);
const watchlistAdding = ref(false);
const watchlistFeedback = ref('');
const watchlists = computed(() =>
  watchlistStore.watchlists.filter((list) => session.value && list.user.id === user.user.id),
);

let active = false;
let epoch = 0;
let listEpoch = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let expandedHistory = false;
let watchlistEpoch = 0;
interface HistorySnapshot {
  items: RecommendationItem[];
  cursor: string | null;
  loaded: boolean;
  expandedHistory: boolean;
  expandedCards: Set<string>;
  seenCursors: Set<string>;
  scroll: number;
  replyFor: string;
  replyDraft: string;
  loadError: boolean;
  failedMore: boolean;
}
const histories = new Map<RecommendationDirection, HistorySnapshot>();
function clearHistory() {
  histories.clear();
  seenCursors.clear();
  expandedCards.value = new Set();
  posterFailures.value = new Set();
  items.value = [];
  cursor.value = null;
  replyFor.value = '';
  replyDraft.value = '';
  expandedHistory = false;
  loaded.value = false;
  failedMore.value = false;
}
function resetTarget() {
  targetEpoch++;
  targetBudget = 5;
  targetHeadFreshened = false;
  resolvedTarget.value = '';
}
function toggleItem(id: string) {
  const next = new Set(expandedCards.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expandedCards.value = next;
}
function armObserver() {
  observer?.disconnect();
  observer = undefined;
  if (
    !active ||
    !session.value ||
    !moreSentinel.value ||
    !cursor.value ||
    loading.value ||
    busy.value ||
    loadError.value ||
    replyFor.value ||
    detailsOpen.value ||
    watchlistOpen.value ||
    typeof IntersectionObserver === 'undefined'
  )
    return;
  const started = epoch,
    tab = direction.value,
    key = session.value;
  const fresh = new IntersectionObserver(
    (entries) => {
      if (
        observer === fresh &&
        document.visibilityState !== 'hidden' &&
        entries.some((entry) => entry.isIntersecting) &&
        isCurrent(started, key) &&
        direction.value === tab &&
        !loadError.value &&
        !replyFor.value &&
        !detailsOpen.value &&
        !watchlistOpen.value
      )
        void load(true);
    },
    { rootMargin: '240px 0px' },
  );
  observer = fresh;
  fresh.observe(moreSentinel.value);
}
async function resolveRequested() {
  const id = props.requestedRecommendation;
  if (
    !active ||
    !session.value ||
    !isRecommendationId(id) ||
    direction.value !== props.requestedDirection ||
    loading.value ||
    busy.value ||
    loadError.value ||
    resolvingTarget ||
    resolvedTarget.value === id
  )
    return;
  const started = epoch,
    request = targetEpoch,
    key = session.value,
    tab = direction.value;
  const current = () =>
    isCurrent(started, key) &&
    request === targetEpoch &&
    direction.value === tab &&
    props.requestedRecommendation === id;
  resolvingTarget = true;
  try {
    // A notification can arrive after this tab was cached; reconcile the newest
    // page before seeking older cursor pages without dropping existing history.
    if (
      loaded.value &&
      !targetHeadFreshened &&
      !items.value.some((item) => item.recommendation_id === id)
    ) {
      targetHeadFreshened = true;
      await load(false, false, true);
    }
    while (
      current() &&
      !items.value.some((item) => item.recommendation_id === id) &&
      cursor.value &&
      !loadError.value &&
      targetBudget > 0
    ) {
      targetBudget--;
      await load(true);
    }
    if (!current() || !items.value.some((item) => item.recommendation_id === id)) return;
    resolvedTarget.value = id;
    expandedCards.value = new Set([...expandedCards.value, id]);
    await nextTick();
    if (!current()) return;
    const toggle = document.getElementById('recommendation-toggle-' + id);
    toggle?.focus({ preventScroll: true });
    toggle?.scrollIntoView?.({ block: 'nearest' });
  } finally {
    resolvingTarget = false;
    if (request !== targetEpoch) void resolveRequested();
  }
}

function reset() {
  epoch++;
  listEpoch++;
  watchlistEpoch++;
  realtimePending.value = false;
  clearHistory();
  resetTarget();
  observer?.disconnect();
  direction.value = props.requestedDirection;
  items.value = [];
  cursor.value = null;
  loading.value = false;
  loaded.value = false;
  loadError.value = false;
  busy.value = '';
  feedback.value = null;
  announcement.value = '';
  replyFor.value = '';
  replyDraft.value = '';
  posterFailures.value = new Set();
  details.value = undefined;
  detailsOpen.value = false;
  watchlistMovie.value = undefined;
  watchlistOpen.value = false;
  watchlistLoading.value = false;
  watchlistAdding.value = false;
  watchlistFeedback.value = '';
  expandedHistory = false;
}

function isCurrent(started: number, key: string) {
  return active && started === epoch && key === session.value && Boolean(key);
}

function failedAccess(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status === 401 || status === 403;
}

async function load(more = false, quiet = false, preserveHistory = false) {
  if (!active || !session.value || loading.value || busy.value || (more && !cursor.value)) return;
  if (quiet && loadError.value) return;
  // Once someone has expanded their history, background polling still updates
  // the notification count but does not discard the older cards or move focus.
  if (quiet && (expandedHistory || replyFor.value || detailsOpen.value || watchlistOpen.value))
    return;
  realtimePending.value = false;
  const started = epoch;
  const key = session.value;
  const request = ++listEpoch;
  const tab = direction.value;
  const after = more ? cursor.value || undefined : undefined;
  loading.value = true;
  loadError.value = false;
  failedMore.value = false;
  try {
    const page = await RecommendationService.list(tab, after, 20);
    if (!isCurrent(started, key) || request !== listEpoch || direction.value !== tab) return;
    const keepOlderCursor = preserveHistory && expandedHistory;
    if (preserveHistory) {
      const headIds = new Set(page.items.map((item) => item.recommendation_id));
      items.value = [
        ...page.items,
        ...items.value.filter((item) => !headIds.has(item.recommendation_id)),
      ];
    } else {
      items.value = [
        ...new Map(
          [...(more ? items.value : []), ...page.items].map((item) => [
            item.recommendation_id,
            item,
          ]),
        ).values(),
      ];
    }
    if (!keepOlderCursor) {
      if (!more) seenCursors.clear();
      cursor.value =
        page.next_cursor && !seenCursors.has(page.next_cursor) && page.next_cursor !== after
          ? page.next_cursor
          : null;
      if (cursor.value) seenCursors.add(cursor.value);
    }
    if (!more && props.requestedRecommendation && tab === props.requestedDirection)
      targetHeadFreshened = true;
    expandedCards.value = new Set(
      [...expandedCards.value].filter((id) =>
        items.value.some((item) => item.recommendation_id === id),
      ),
    );
    expandedHistory = more || keepOlderCursor;
    loaded.value = true;
  } catch (error) {
    if (!isCurrent(started, key) || request !== listEpoch) return;
    if (failedAccess(error)) {
      clearHistory();
    }
    failedMore.value = more && Boolean(cursor.value);
    loadError.value = true;
  } finally {
    if (isCurrent(started, key) && request === listEpoch) {
      loading.value = false;
      void resolveRequested();
    }
  }
}

function switchDirection(tab: RecommendationDirection, updateRoute = true) {
  if (direction.value === tab || busy.value) return;
  if (loaded.value)
    histories.set(direction.value, {
      items: items.value,
      cursor: cursor.value,
      loaded: loaded.value,
      expandedHistory,
      expandedCards: new Set(expandedCards.value),
      seenCursors: new Set(seenCursors),
      scroll: window.scrollY,
      replyFor: replyFor.value,
      replyDraft: replyDraft.value,
      loadError: loadError.value,
      failedMore: failedMore.value,
    });
  listEpoch++;
  watchlistEpoch++;
  resetTarget();
  realtimePending.value = false;
  direction.value = tab;
  if (updateRoute) emit('directionChange', tab);
  loading.value = false;
  const saved = histories.get(tab);
  loaded.value = saved?.loaded ?? false;
  loadError.value = saved?.loadError ?? false;
  failedMore.value = saved?.failedMore ?? false;
  items.value = saved?.items ?? [];
  cursor.value = saved?.cursor ?? null;
  expandedHistory = saved?.expandedHistory ?? false;
  expandedCards.value = new Set(saved?.expandedCards);
  seenCursors.clear();
  for (const seen of saved?.seenCursors ?? []) seenCursors.add(seen);
  feedback.value = null;
  announcement.value = '';
  replyFor.value = saved?.replyFor ?? '';
  replyDraft.value = saved?.replyDraft ?? '';
  detailsOpen.value = false;
  details.value = undefined;
  watchlistOpen.value = false;
  watchlistMovie.value = undefined;
  watchlistLoading.value = false;
  watchlistAdding.value = false;
  watchlistFeedback.value = '';
  const started = epoch;
  void nextTick(() => {
    if (started === epoch && direction.value === tab) {
      if (window.scrollY !== (saved?.scroll ?? 0)) window.scrollTo(0, saved?.scroll ?? 0);
      void resolveRequested();
    }
  });
  if (!saved) void load();
}

watch(
  () => props.requestedDirection,
  (tab) => switchDirection(tab, false),
);
watch(
  () => props.requestedRecommendation,
  () => {
    resetTarget();
    void resolveRequested();
  },
);
watch(
  [moreSentinel, cursor, loading, busy, loadError, replyFor, detailsOpen, watchlistOpen],
  armObserver,
  { flush: 'post' },
);

function drainRealtime() {
  if (
    !realtimePending.value ||
    !active ||
    !session.value ||
    document.visibilityState === 'hidden' ||
    loading.value ||
    busy.value ||
    loadError.value ||
    expandedHistory ||
    replyFor.value ||
    detailsOpen.value ||
    watchlistOpen.value
  )
    return;
  void load(false, true);
}

watch(unread.revision, () => {
  if (!active || !session.value || document.visibilityState === 'hidden') return;
  realtimePending.value = true;
  drainRealtime();
});
watch([loading, busy, replyFor, detailsOpen, watchlistOpen], () => {
  drainRealtime();
  void resolveRequested();
});

function refreshVisible() {
  if (document.visibilityState !== 'hidden') void load(false, true);
}

function refresh() {
  void unread.refresh();
  void load();
}
function retryLoad() {
  void load(failedMore.value);
}

watch(
  session,
  () => {
    reset();
    if (active) void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  active = true;
  void load();
  window.addEventListener('focus', refreshVisible);
  document.addEventListener('visibilitychange', refreshVisible);
  timer = setInterval(refreshVisible, 30_000);
});
onBeforeUnmount(() => {
  active = false;
  window.removeEventListener('focus', refreshVisible);
  document.removeEventListener('visibilitychange', refreshVisible);
  clearInterval(timer);
  observer?.disconnect();
  reset();
});

function date(value: string) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

function poster(item: RecommendationItem) {
  return item.poster_path ? tmdbImageUrl(imageBase, item.poster_path, 'w342') : '';
}

function failedPoster(id: string) {
  posterFailures.value = new Set([...posterFailures.value, id]);
}

async function beginReply(item: RecommendationItem) {
  if (item.direction !== 'INCOMING' || item.response !== null || busy.value) return;
  feedback.value = null;
  replyFor.value = item.recommendation_id;
  replyDraft.value = '';
  await nextTick();
  if (replyFor.value === item.recommendation_id)
    document.getElementById('recommendation-reply-' + item.recommendation_id)?.focus();
}
function cancelReply() {
  replyFor.value = '';
  replyDraft.value = '';
  feedback.value = null;
}

async function markRead(item: RecommendationItem) {
  if (!session.value || !item.unread || loading.value || busy.value) return;
  const started = epoch;
  const key = session.value;
  const id = item.recommendation_id;
  const tab = direction.value;
  busy.value = id;
  feedback.value = null;
  try {
    await RecommendationService.markRead(id);
    if (!isCurrent(started, key) || direction.value !== tab) return;
    items.value = items.value.map((row) =>
      row.recommendation_id === id ? { ...row, unread: false } : row,
    );
    announcement.value = 'readConfirmed';
    void unread.refresh();
  } catch (error) {
    if (!isCurrent(started, key)) return;
    if (failedAccess(error)) {
      clearHistory();
      loadError.value = true;
    }
    feedback.value = { id, key: 'readError' };
  } finally {
    if (isCurrent(started, key)) busy.value = '';
  }
}

async function respond(item: RecommendationItem) {
  const value = replyDraft.value.trim();
  if (
    !session.value ||
    !value ||
    Array.from(value).length > 500 ||
    item.response !== null ||
    item.direction !== 'INCOMING' ||
    replyFor.value !== item.recommendation_id ||
    loading.value ||
    busy.value
  )
    return;
  const started = epoch;
  const key = session.value;
  const id = item.recommendation_id;
  busy.value = id;
  feedback.value = null;
  try {
    const updated = await RecommendationService.respond(id, value);
    if (!isCurrent(started, key)) return;
    items.value = items.value.map((row) => (row.recommendation_id === id ? updated : row));
    cancelReply();
    announcement.value = 'replyConfirmed';
    void unread.refresh();
  } catch (error) {
    if (!isCurrent(started, key)) return;
    if (failedAccess(error)) {
      clearHistory();
      loadError.value = true;
      replyFor.value = '';
      replyDraft.value = '';
    }
    feedback.value = { id, key: 'replyError' };
  } finally {
    if (isCurrent(started, key)) busy.value = '';
  }
}

function openDetails(item: RecommendationItem) {
  if (!session.value || item.media_type !== 'MOVIE') return;
  details.value = item.tmdb_id;
  detailsOpen.value = true;
}
async function openWatchlist(item: RecommendationItem) {
  if (!session.value || item.media_type !== 'MOVIE') return;
  const started = epoch;
  const key = session.value;
  const request = ++watchlistEpoch;
  watchlistMovie.value = item.tmdb_id;
  watchlistOpen.value = true;
  watchlistAdding.value = false;
  watchlistLoading.value = true;
  watchlistFeedback.value = '';
  try {
    const result = await watchlistStore.getWatchlists();
    if (isCurrent(started, key) && request === watchlistEpoch && !result)
      watchlistFeedback.value = 'watchlistError';
  } catch {
    if (isCurrent(started, key) && request === watchlistEpoch)
      watchlistFeedback.value = 'watchlistError';
  } finally {
    if (isCurrent(started, key) && request === watchlistEpoch) watchlistLoading.value = false;
  }
}
async function addWatchlist(listId: string) {
  if (!session.value || !watchlistMovie.value || watchlistAdding.value) return;
  const started = epoch;
  const key = session.value;
  const movie = watchlistMovie.value;
  const request = watchlistEpoch;
  watchlistAdding.value = true;
  watchlistFeedback.value = '';
  try {
    const result = await watchlistStore.addMovie(listId, movie);
    if (isCurrent(started, key) && request === watchlistEpoch && watchlistMovie.value === movie)
      watchlistFeedback.value = result ? 'addedWatchlist' : 'watchlistError';
  } catch {
    if (isCurrent(started, key) && request === watchlistEpoch && watchlistMovie.value === movie)
      watchlistFeedback.value = 'watchlistError';
  } finally {
    if (isCurrent(started, key) && request === watchlistEpoch) watchlistAdding.value = false;
  }
}
</script>

<template>
  <BaseContainerMain>
    <section class="mm-recommendation-inbox" :aria-label="t('recommendations.title')">
      <div class="mm-recommendation-heading">
        <div>
          <p class="mm-eyebrow">{{ t('recommendations.eyebrow') }}</p>
          <h1>{{ t('recommendations.title') }}</h1>
          <p class="mm-muted">{{ t('recommendations.description') }}</p>
        </div>
        <button
          class="mm-button mm-button-ghost"
          type="button"
          :disabled="loading || !!busy"
          @click="refresh"
        >
          <BaseIcon name="refresh" />{{ t('recommendations.refresh') }}
        </button>
      </div>

      <div
        class="mm-recommendation-tabs mm-panel mm-glass-panel"
        role="group"
        :aria-label="t('recommendations.title')"
      >
        <button
          type="button"
          class="mm-recommendation-tab"
          :aria-pressed="direction === 'INCOMING'"
          :disabled="!!busy"
          @click="switchDirection('INCOMING')"
        >
          {{ t('recommendations.received') }}
        </button>
        <button
          type="button"
          class="mm-recommendation-tab"
          :aria-pressed="direction === 'OUTGOING'"
          :disabled="!!busy"
          @click="switchDirection('OUTGOING')"
        >
          {{ t('recommendations.sent') }}
        </button>
      </div>

      <p v-if="announcement" class="mm-sr-only" role="status">
        {{ t('recommendations.' + announcement) }}
      </p>
      <p v-if="loadError" role="alert" class="mm-panel mm-recommendation-alert">
        {{ t('recommendations.loadError') }}
        <button type="button" class="mm-link" :disabled="loading || !!busy" @click="retryLoad">
          {{ t('recommendations.retry') }}
        </button>
      </p>
      <div
        v-if="loading && !loaded"
        class="mm-panel mm-glass-panel mm-recommendation-empty"
        role="status"
      >
        <p>{{ t('recommendations.loading') }}</p>
      </div>
      <div
        v-else-if="loaded && !items.length && !loadError"
        class="mm-panel mm-glass-panel mm-recommendation-empty"
      >
        <svg
          viewBox="0 0 24 24"
          width="35"
          height="35"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path d="M3 5h18v13H3z M3 6l9 7 9-7" />
        </svg>
        <strong>{{
          t(
            direction === 'INCOMING'
              ? 'recommendations.emptyReceived'
              : 'recommendations.emptySent',
          )
        }}</strong>
        <p class="mm-muted">{{ t('recommendations.emptyDescription') }}</p>
        <NuxtLink :to="{ name: 'movie-discover' }" class="mm-button mm-button-ghost"
          >{{ t('shell.discover') }} <BaseIcon name="arrow"
        /></NuxtLink>
      </div>

      <div v-if="items.length" class="mm-recommendation-grid" :aria-busy="loading">
        <article
          v-for="item in items"
          :key="item.recommendation_id"
          class="mm-panel mm-glass-panel mm-recommendation-card"
          :class="{ 'mm-recommendation-is-unread': item.unread }"
        >
          <div class="mm-recommendation-summary">
            <div class="mm-recommendation-poster">
              <img
                v-if="poster(item) && !posterFailures.has(item.recommendation_id)"
                :src="poster(item)"
                alt=""
                loading="lazy"
                width="56"
                height="84"
                @error="failedPoster(item.recommendation_id)"
              />
              <svg
                v-else
                viewBox="0 0 24 24"
                width="24"
                height="24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                aria-hidden="true"
              >
                <path d="M3 4h18v16H3z M7 4v16 M17 4v16 M3 8h4 M3 16h4 M17 8h4 M17 16h4" />
              </svg>
            </div>
            <div class="mm-recommendation-copy">
              <div class="mm-recommendation-title-row">
                <h2>{{ item.title }}</h2>
                <span v-if="item.unread" class="mm-recommendation-unread-chip">{{
                  t('recommendations.unread')
                }}</span>
                <span v-else class="mm-recommendation-status-chip">{{
                  t(
                    item.response !== null
                      ? 'recommendations.replied'
                      : item.direction === 'INCOMING'
                        ? 'recommendations.read'
                        : 'recommendations.sentStatus',
                  )
                }}</span>
              </div>
              <div class="mm-recommendation-identity">
                <AccountAvatar
                  class="mm-recommendation-avatar"
                  :name="item.counterpart.display_name"
                  :avatar-url="item.counterpart.avatar_url"
                />
                <span class="mm-recommendation-name">
                  <span class="mm-muted">{{
                    t(item.direction === 'INCOMING' ? 'recommendations.from' : 'recommendations.to')
                  }}</span>
                  <strong
                    ><MiniProfileName
                      :label="item.counterpart.display_name"
                      :reference="{ kind: 'recommendation', id: item.recommendation_id }" /></strong
                  ><AccountIdentityBadges :badge="item.counterpart.progression_badge" />
                </span>
              </div>
              <div class="mm-recommendation-meta">
                <span>{{
                  t(item.media_type === 'MOVIE' ? 'recommendations.movie' : 'recommendations.tv')
                }}</span
                ><time :datetime="item.created_at">{{ date(item.created_at) }}</time>
              </div>
              <p
                v-if="!expandedCards.has(item.recommendation_id) && (item.message || item.response)"
                class="mm-recommendation-preview"
              >
                {{ item.message || item.response }}
              </p>
            </div>
            <button
              :id="'recommendation-toggle-' + item.recommendation_id"
              type="button"
              class="mm-recommendation-toggle mm-button mm-button-ghost"
              :aria-label="
                t(
                  expandedCards.has(item.recommendation_id)
                    ? 'recommendations.collapseItem'
                    : 'recommendations.expandItem',
                  { title: item.title },
                )
              "
              :aria-expanded="expandedCards.has(item.recommendation_id)"
              :aria-controls="'recommendation-panel-' + item.recommendation_id"
              :disabled="busy === item.recommendation_id"
              @click="toggleItem(item.recommendation_id)"
            >
              <BaseIcon
                :name="expandedCards.has(item.recommendation_id) ? 'chevron-up' : 'chevron-down'"
              />
            </button>
          </div>
          <div
            :id="'recommendation-panel-' + item.recommendation_id"
            v-show="expandedCards.has(item.recommendation_id)"
            class="mm-recommendation-expanded"
          >
            <template v-if="expandedCards.has(item.recommendation_id)">
              <p v-if="item.message" class="mm-recommendation-message">{{ item.message }}</p>
              <div class="mm-recommendation-media-actions">
                <button
                  v-if="item.media_type === 'MOVIE'"
                  type="button"
                  class="mm-button mm-button-ghost"
                  @click="openDetails(item)"
                >
                  {{ t('recommendations.details') }}
                </button>
                <a
                  v-else
                  :href="'https://www.themoviedb.org/tv/' + item.tmdb_id"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mm-button mm-button-ghost"
                  >{{ t('recommendations.tvDetails') }} <BaseIcon name="arrow"
                /></a>
                <button
                  v-if="item.media_type === 'MOVIE'"
                  type="button"
                  class="mm-button mm-button-ghost"
                  @click="openWatchlist(item)"
                >
                  <BaseIcon name="plus" />{{ t('recommendations.addWatchlist') }}
                </button>
              </div>
              <div v-if="item.response !== null" class="mm-recommendation-response">
                <strong>{{ t('recommendations.response') }}</strong>
                <time v-if="item.responded_at" :datetime="item.responded_at">{{
                  date(item.responded_at)
                }}</time>
                <p>{{ item.response }}</p>
              </div>
              <div
                v-if="item.unread || (item.direction === 'INCOMING' && item.response === null)"
                class="mm-recommendation-card-actions"
              >
                <button
                  v-if="item.unread"
                  type="button"
                  class="mm-button mm-button-ghost mm-recommendation-mark-read"
                  :disabled="loading || !!busy"
                  @click="markRead(item)"
                >
                  <BaseIcon name="check" />
                  {{
                    t(
                      busy === item.recommendation_id
                        ? 'recommendations.markingRead'
                        : 'recommendations.markRead',
                    )
                  }}
                </button>
                <button
                  v-if="
                    item.direction === 'INCOMING' &&
                    item.response === null &&
                    replyFor !== item.recommendation_id
                  "
                  type="button"
                  class="mm-button mm-button-primary mm-recommendation-reply-button"
                  :disabled="loading || !!busy"
                  @click="beginReply(item)"
                >
                  {{ t('recommendations.reply') }}
                </button>
              </div>
              <form
                v-if="replyFor === item.recommendation_id && item.response === null"
                class="mm-recommendation-reply"
                @submit.prevent="respond(item)"
              >
                <label :for="'recommendation-reply-' + item.recommendation_id">{{
                  t('recommendations.replyText')
                }}</label>
                <textarea
                  :id="'recommendation-reply-' + item.recommendation_id"
                  v-model="replyDraft"
                  class="mm-textarea"
                  rows="3"
                  maxlength="500"
                  :disabled="!!busy"
                  :placeholder="t('recommendations.replyPlaceholder')"
                />
                <small class="mm-muted">{{ Array.from(replyDraft).length }} / 500</small>
                <div class="mm-recommendation-card-actions">
                  <button
                    type="button"
                    class="mm-button mm-button-ghost"
                    :disabled="!!busy"
                    @click="cancelReply"
                  >
                    {{ t('recommendations.cancel') }}
                  </button>
                  <button
                    type="submit"
                    class="mm-button mm-button-primary"
                    :disabled="!replyDraft.trim() || loading || !!busy"
                  >
                    {{
                      t(
                        busy === item.recommendation_id
                          ? 'recommendations.responding'
                          : 'recommendations.respond',
                      )
                    }}
                  </button>
                </div>
              </form>
              <p
                v-if="feedback?.id === item.recommendation_id"
                role="alert"
                class="mm-recommendation-error"
              >
                {{ t('recommendations.' + feedback.key) }}
              </p>
            </template>
          </div>
        </article>
      </div>
      <p
        v-if="targetWaiting && !loadError"
        role="status"
        class="mm-muted mm-recommendation-target-notice"
      >
        {{ t(cursor ? 'recommendations.targetMore' : 'recommendations.targetUnavailable') }}
      </p>
      <div v-if="cursor" ref="moreSentinel" class="mm-recommendation-more">
        <button type="button" class="mm-button" :disabled="loading || !!busy" @click="load(true)">
          {{ t(loading ? 'recommendations.loading' : 'recommendations.loadMore') }}
        </button>
      </div>
    </section>

    <BaseDialogFormMovieSummary
      v-model="detailsOpen"
      :movie-id="details"
      @hide="details = undefined"
    />
    <BaseModal v-model="watchlistOpen" :title="t('recommendations.watchlistTitle')" glass>
      <p v-if="watchlistLoading" role="status">{{ t('recommendations.loading') }}</p>
      <MovieDiscoverMenuWatchlist
        v-else-if="watchlistMovie"
        :movie="watchlistMovie"
        :watchlists="watchlists"
        :disabled="watchlistAdding"
        :pending-membership="watchlistStore.pendingMembership"
        @add-movie="addWatchlist"
      />
      <p v-if="watchlistFeedback" role="status">{{ t('recommendations.' + watchlistFeedback) }}</p>
    </BaseModal>
  </BaseContainerMain>
</template>

<style scoped>
.mm-recommendation-inbox {
  display: grid;
  gap: 1rem;
  min-width: 0;
  max-width: 60rem;
  margin-inline: auto;
}
.mm-recommendation-heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 1rem;
}
.mm-recommendation-heading h1 {
  font-size: clamp(1.9rem, 3.6vw, 3.4rem);
  line-height: 1.05;
  letter-spacing: -0.05em;
  margin: 0.25rem 0 0.65rem;
  overflow-wrap: anywhere;
}
.mm-recommendation-heading p:last-child {
  max-width: 42rem;
  line-height: 1.5;
}
.mm-recommendation-heading > button {
  flex-shrink: 0;
  min-height: 44px;
}
.mm-recommendation-tabs {
  display: flex;
  gap: 0.4rem;
  width: fit-content;
  max-width: 100%;
  padding: 0.35rem;
}
.mm-recommendation-tab {
  min-height: 44px;
  color: var(--mm-muted);
  padding: 0.65rem 1.25rem;
  border-radius: 0.8rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.mm-recommendation-tab[aria-pressed='true'] {
  color: var(--mm-link);
  background: var(--mm-tint);
  box-shadow: inset 0 0 0 1px var(--mm-tint-border);
}
.mm-recommendation-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.65rem;
  align-items: start;
}
.mm-recommendation-card {
  display: grid;
  min-width: 0;
  gap: 0.65rem;
  padding: 0.8rem;
  border-radius: 1rem;
}
.mm-recommendation-is-unread {
  border-color: var(--mm-tint-border);
  box-shadow: inset 3px 0 0 var(--mm-link);
}
.mm-recommendation-summary {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr) 44px;
  align-items: center;
  gap: 0.8rem;
  min-width: 0;
}
.mm-recommendation-title-row,
.mm-recommendation-identity,
.mm-recommendation-name,
.mm-recommendation-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.3rem 0.5rem;
  min-width: 0;
}
.mm-recommendation-name {
  flex: 1 1 auto;
}
.mm-recommendation-avatar {
  width: 24px;
  height: 24px;
  font-size: 0.65rem;
  flex: 0 0 24px;
}
.mm-recommendation-name strong {
  overflow-wrap: anywhere;
}
.mm-recommendation-name,
.mm-recommendation-meta {
  font-size: 0.78rem;
}
.mm-recommendation-meta {
  color: var(--mm-muted);
}
.mm-recommendation-meta time::before {
  content: '·';
  margin-inline-end: 0.4rem;
}
.mm-recommendation-unread-chip,
.mm-recommendation-status-chip {
  color: var(--mm-muted);
  font-size: 0.7rem;
  font-weight: 700;
  border-radius: 999px;
  background: var(--mm-control-bg);
  border: 1px solid var(--mm-border);
  padding: 0.2rem 0.48rem;
  white-space: nowrap;
}
.mm-recommendation-unread-chip {
  color: var(--mm-link);
  background: var(--mm-tint);
  border-color: var(--mm-tint-border);
}
.mm-recommendation-poster {
  display: grid;
  place-items: center;
  aspect-ratio: 2/3;
  background: var(--mm-control-bg);
  color: var(--mm-muted);
  border-radius: 0.55rem;
  overflow: hidden;
}
.mm-recommendation-poster > img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.mm-recommendation-copy {
  min-width: 0;
  display: grid;
  gap: 0.28rem;
}
.mm-recommendation-copy h2 {
  font-size: clamp(1rem, 1.5vw, 1.2rem);
  line-height: 1.2;
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-recommendation-preview {
  margin: 0;
  color: var(--mm-muted);
  font-size: 0.85rem;
  line-height: 1.4;
  overflow: hidden;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
}
.mm-recommendation-toggle {
  width: 44px;
  min-height: 44px;
  padding: 0;
  display: grid;
  place-items: center;
}
.mm-recommendation-toggle svg {
  width: 20px;
  height: 20px;
}
.mm-recommendation-expanded {
  display: grid;
  gap: 0.8rem;
  min-width: 0;
  border-top: 1px solid var(--mm-border);
  padding: 0.8rem 0.15rem 0.1rem;
}
.mm-recommendation-message,
.mm-recommendation-response p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0;
  line-height: 1.55;
  font-size: 0.9rem;
}
.mm-recommendation-response {
  background: var(--mm-control-bg);
  border: 1px solid var(--mm-border);
  border-radius: 0.9rem;
  padding: 0.85rem;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.45rem 0.75rem;
  min-width: 0;
}
.mm-recommendation-response p {
  flex-basis: 100%;
}
.mm-recommendation-card-actions,
.mm-recommendation-media-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.mm-recommendation-card-actions .mm-button,
.mm-recommendation-media-actions .mm-button {
  min-height: 44px;
  max-width: 100%;
  padding: 0.55rem 0.75rem;
  white-space: normal;
}
.mm-recommendation-card-actions {
  justify-content: end;
}
.mm-recommendation-reply {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
}
.mm-recommendation-reply textarea {
  resize: vertical;
  max-width: 100%;
}
.mm-recommendation-reply small {
  justify-self: end;
}
.mm-recommendation-empty {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 0.9rem;
  padding: clamp(2rem, 6vw, 4.5rem);
}
.mm-recommendation-empty svg {
  color: var(--mm-link);
}
.mm-recommendation-more {
  display: flex;
  justify-content: center;
  padding-block: 0.25rem;
}
.mm-recommendation-target-notice {
  text-align: center;
  margin: 0;
}
.mm-recommendation-error,
.mm-recommendation-alert {
  color: var(--mm-danger-text);
  overflow-wrap: anywhere;
}
@media (max-width: 560px) {
  .mm-recommendation-heading {
    align-items: start;
    flex-direction: column;
  }
  .mm-recommendation-tabs {
    width: 100%;
  }
  .mm-recommendation-tab {
    flex: 1 1 0;
    padding-inline: 0.5rem;
  }
  .mm-recommendation-summary {
    position: relative;
    grid-template-columns: 46px minmax(0, 1fr);
    align-items: start;
    gap: 0.5rem;
  }
  .mm-recommendation-toggle {
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: 0;
  }
  .mm-recommendation-title-row {
    padding-inline-end: 48px;
    min-height: 44px;
    align-content: start;
  }
  .mm-recommendation-copy h2 {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 0.94rem;
  }
  .mm-recommendation-identity,
  .mm-recommendation-name,
  .mm-recommendation-meta {
    line-height: 1.25;
    gap: 0.2rem 0.35rem;
  }
  .mm-recommendation-name {
    flex-basis: 0;
    min-width: 0;
    flex-wrap: nowrap;
  }
  .mm-recommendation-name > .mm-muted {
    flex: none;
  }
  .mm-recommendation-name strong {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mm-recommendation-name :deep(.mm-identity-badges) {
    flex: none;
  }
  .mm-recommendation-summary:has(.mm-recommendation-toggle[aria-expanded='true'])
    .mm-recommendation-name {
    flex-wrap: wrap;
  }
  .mm-recommendation-summary:has(.mm-recommendation-toggle[aria-expanded='true'])
    .mm-recommendation-name
    strong {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .mm-recommendation-summary:has(.mm-recommendation-toggle[aria-expanded='true']) h2 {
    display: block;
  }
  .mm-recommendation-card {
    padding: 0.6rem;
  }
  .mm-recommendation-preview {
    -webkit-line-clamp: 1;
  }
  .mm-recommendation-title-row {
    gap: 0.25rem;
  }
  .mm-recommendation-media-actions {
    width: 100%;
  }
  .mm-recommendation-media-actions .mm-button {
    flex: 1 1 100%;
    justify-content: start;
  }
}
</style>
