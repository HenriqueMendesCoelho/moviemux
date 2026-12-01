<script setup lang="ts">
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
import type { RecommendationDirection, RecommendationItem } from '../contract';
import { RecommendationService } from '../service';
import { recommendationSessionKey, useRecommendationUnread } from '../unread';

const { t, locale } = useI18n();
const props = withDefaults(defineProps<{ requestedDirection?: RecommendationDirection }>(), {
  requestedDirection: 'INCOMING',
});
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

function reset() {
  epoch++;
  listEpoch++;
  watchlistEpoch++;
  realtimePending.value = false;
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

async function load(more = false, quiet = false) {
  if (!active || !session.value || loading.value || busy.value || (more && !cursor.value)) return;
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
  try {
    const page = await RecommendationService.list(tab, after, 20);
    if (!isCurrent(started, key) || request !== listEpoch || direction.value !== tab) return;
    items.value = [
      ...new Map(
        [...(more ? items.value : []), ...page.items].map((item) => [item.recommendation_id, item]),
      ).values(),
    ];
    cursor.value = page.next_cursor === after ? null : page.next_cursor;
    expandedHistory = more;
    loaded.value = true;
  } catch (error) {
    if (!isCurrent(started, key) || request !== listEpoch) return;
    if (failedAccess(error)) {
      items.value = [];
      cursor.value = null;
      replyFor.value = '';
      replyDraft.value = '';
    }
    loadError.value = true;
  } finally {
    if (isCurrent(started, key) && request === listEpoch) loading.value = false;
  }
}

function switchDirection(tab: RecommendationDirection, updateRoute = true) {
  if (direction.value === tab || busy.value) return;
  listEpoch++;
  realtimePending.value = false;
  direction.value = tab;
  if (updateRoute) emit('directionChange', tab);
  loading.value = false;
  loaded.value = false;
  loadError.value = false;
  items.value = [];
  cursor.value = null;
  expandedHistory = false;
  feedback.value = null;
  announcement.value = '';
  replyFor.value = '';
  replyDraft.value = '';
  void load();
}

watch(
  () => props.requestedDirection,
  (tab) => switchDirection(tab, false),
);

function drainRealtime() {
  if (
    !realtimePending.value ||
    !active ||
    !session.value ||
    document.visibilityState === 'hidden' ||
    loading.value ||
    busy.value ||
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
watch([loading, busy, replyFor, detailsOpen, watchlistOpen], drainRealtime);

function refreshVisible() {
  if (document.visibilityState !== 'hidden') void load(false, true);
}

function refresh() {
  void unread.refresh();
  void load();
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
  reset();
});

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toLocaleUpperCase(locale.value) || '?'
  );
}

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
      items.value = [];
      loadError.value = true;
      cursor.value = null;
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
      items.value = [];
      loadError.value = true;
      cursor.value = null;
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
        <button type="button" class="mm-link" :disabled="loading || !!busy" @click="refresh">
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
          <div class="mm-recommendation-card-top">
            <div class="mm-recommendation-identity">
              <span class="mm-avatar mm-recommendation-avatar" aria-hidden="true">{{
                initials(item.counterpart.display_name)
              }}</span>
              <div class="mm-recommendation-person">
                <span class="mm-recommendation-name">
                  <span class="mm-muted">{{
                    t(item.direction === 'INCOMING' ? 'recommendations.from' : 'recommendations.to')
                  }}</span>
                  <strong>{{ item.counterpart.display_name }}</strong>
                  <AccountIdentityBadges :badge="item.counterpart.progression_badge" />
                </span>
                <time :datetime="item.created_at">{{ date(item.created_at) }}</time>
              </div>
            </div>
            <span v-if="item.unread" class="mm-recommendation-unread-chip">{{
              t('recommendations.unread')
            }}</span>
          </div>

          <div class="mm-recommendation-media">
            <div class="mm-recommendation-poster">
              <img
                v-if="poster(item) && !posterFailures.has(item.recommendation_id)"
                :src="poster(item)"
                :alt="''"
                loading="lazy"
                width="116"
                height="174"
                @error="failedPoster(item.recommendation_id)"
              />
              <svg
                v-else
                viewBox="0 0 24 24"
                width="28"
                height="28"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                aria-hidden="true"
              >
                <path d="M3 4h18v16H3z M7 4v16 M17 4v16 M3 8h4 M3 16h4 M17 8h4 M17 16h4" />
              </svg>
            </div>
            <div class="mm-recommendation-copy">
              <span class="mm-recommendation-type">{{
                t(item.media_type === 'MOVIE' ? 'recommendations.movie' : 'recommendations.tv')
              }}</span>
              <h2>{{ item.title }}</h2>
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
            </div>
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
        </article>
      </div>
      <div v-if="cursor" class="mm-recommendation-more">
        <button type="button" class="mm-button" :disabled="loading || !!busy" @click="load(true)">
          {{ t('recommendations.loadMore') }}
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
  gap: 1.25rem;
  min-width: 0;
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
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr));
  gap: 1rem;
  align-items: start;
}
.mm-recommendation-card {
  display: grid;
  min-width: 0;
  gap: 1rem;
  padding: clamp(0.85rem, 2vw, 1.4rem);
}
.mm-recommendation-is-unread {
  border-color: var(--mm-tint-border);
  box-shadow: inset 3px 0 0 var(--mm-link);
}
.mm-recommendation-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  flex-wrap: wrap;
  min-width: 0;
}
.mm-recommendation-identity,
.mm-recommendation-name {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}
.mm-recommendation-identity {
  gap: 0.65rem;
  flex: 1 1 180px;
}
.mm-recommendation-avatar {
  flex: 0 0 38px;
}
.mm-recommendation-person {
  min-width: 0;
}
.mm-recommendation-name {
  flex-wrap: wrap;
  line-height: 1.1;
}
.mm-recommendation-name strong {
  overflow-wrap: anywhere;
}
.mm-recommendation-card time {
  color: var(--mm-muted);
  font-size: 0.75rem;
  line-height: 1.4;
}
.mm-recommendation-name > .mm-muted {
  font-size: 0.8rem;
}
.mm-recommendation-unread-chip,
.mm-recommendation-type {
  color: var(--mm-link);
  font-size: 0.7rem;
  letter-spacing: 0.02em;
  font-weight: 700;
  border-radius: 999px;
  background: var(--mm-tint);
  border: 1px solid var(--mm-tint-border);
  padding: 0.25rem 0.6rem;
}
.mm-recommendation-media {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr);
  gap: 0.85rem;
  align-items: start;
  min-width: 0;
}
.mm-recommendation-poster {
  display: grid;
  place-items: center;
  aspect-ratio: 2/3;
  background: var(--mm-control-bg);
  color: var(--mm-muted);
  border-radius: 0.85rem;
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
  gap: 0.5rem;
  justify-items: start;
}
.mm-recommendation-copy h2 {
  font-size: clamp(1.17rem, 2vw, 1.45rem);
  line-height: 1.15;
  margin: 0;
  overflow-wrap: anywhere;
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
  .mm-recommendation-media {
    grid-template-columns: 78px minmax(0, 1fr);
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
