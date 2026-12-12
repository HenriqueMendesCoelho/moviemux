<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import { NotificationService } from '../service';
import { notificationDestination, type NotificationItem } from '../contract';

const { t, locale } = useI18n();
const user = useUserStore();
const router = useRouter();
const route = useRoute();
const nuxt = useNuxtApp();
const root = ref<HTMLElement>();
const toggle = ref<HTMLButtonElement>();
const opened = ref(false);
const count = ref<number | null>(null);
const items = ref<NotificationItem[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const busy = ref(false);
const error = ref(false);
const mutationError = ref(false);
const session = computed(() =>
  user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '',
);
let mounted = false;
let generation = 0;
let listRevision = 0;
let countRevision = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const title = computed(() =>
  count.value ? t('notifications.unreadLabel', { count: count.value }) : t('notifications.title'),
);

function close(restore = false) {
  opened.value = false;
  if (restore) void nextTick(() => toggle.value?.focus());
}

function reset() {
  generation++;
  listRevision++;
  countRevision++;
  close();
  count.value = null;
  items.value = [];
  cursor.value = null;
  loading.value = false;
  busy.value = false;
  error.value = false;
  mutationError.value = false;
}

async function refreshCount() {
  if (!mounted || !session.value || busy.value || document.visibilityState !== 'visible') return;
  const key = session.value;
  const revision = ++countRevision;
  try {
    const value = await nuxt.runWithContext(() => NotificationService.unread());
    if (mounted && key === session.value && revision === countRevision) count.value = value;
  } catch {
    if (mounted && key === session.value && revision === countRevision) count.value = null;
  }
}

async function refreshList(append = false) {
  if (
    !mounted ||
    !opened.value ||
    !session.value ||
    busy.value ||
    (append && (!cursor.value || loading.value))
  )
    return;
  const key = session.value;
  const revision = ++listRevision;
  const after = append ? cursor.value! : undefined;
  loading.value = true;
  error.value = false;
  try {
    const page = await nuxt.runWithContext(() => NotificationService.page(after));
    if (!mounted || key !== session.value || revision !== listRevision || !opened.value) return;
    const seen = new Set(append ? items.value.map((item) => item.notification_id) : []);
    items.value = [
      ...(append ? items.value : []),
      ...page.items.filter((item) => !seen.has(item.notification_id)),
    ];
    cursor.value = page.next_cursor;
  } catch {
    if (mounted && key === session.value && revision === listRevision) {
      // A failed refresh is never evidence previous permissions still apply.
      items.value = [];
      cursor.value = null;
      error.value = true;
    }
  } finally {
    if (mounted && key === session.value && revision === listRevision) loading.value = false;
  }
}

function refresh() {
  if (!mounted || !session.value || document.visibilityState !== 'visible') return;
  void refreshCount();
  if (opened.value && !loading.value) void refreshList();
}

function openOrClose() {
  if (opened.value) {
    close();
    return;
  }
  opened.value = true;
  mutationError.value = false;
  items.value = [];
  cursor.value = null;
  refresh();
}

async function mark(item?: NotificationItem, navigate = false) {
  if (busy.value || !session.value) return;
  const key = session.value;
  const current = generation;
  busy.value = true;
  mutationError.value = false;
  // Invalidate any earlier poll results before writing.
  listRevision++;
  countRevision++;
  loading.value = false;
  try {
    await nuxt.runWithContext(() =>
      item ? NotificationService.mark(item.notification_id) : NotificationService.markAll(),
    );
    if (!mounted || key !== session.value || current !== generation) return;
    if (navigate && item) {
      close();
      items.value = [];
      cursor.value = null;
      await router.push(notificationDestination(item));
    } else {
      items.value = items.value.map((row) =>
        !item || row.notification_id === item.notification_id ? { ...row, unread: false } : row,
      );
    }
  } catch {
    if (mounted && key === session.value && current === generation) mutationError.value = true;
  } finally {
    if (mounted && key === session.value && current === generation) {
      busy.value = false;
      refresh();
    }
  }
}

function description(item: NotificationItem) {
  switch (item.kind) {
    case 'COLLECTION_MOVIE_ADDED':
      return t('notifications.collectionMovie', {
        collection: item.collection_name ?? t('notifications.unnamedCollection'),
      });
    case 'WATCHLIST_FOLLOWED':
      return t('notifications.watchlistFollowed', {
        collection: item.collection_name ?? t('notifications.unnamedWatchlist'),
      });
    case 'WATCHLIST_MOVIE_ADDED':
      return t(
        item.watchlist_owner_name
          ? 'notifications.watchlistMovieWithOwner'
          : 'notifications.watchlistMovie',
        {
          collection: item.collection_name ?? t('notifications.unnamedWatchlist'),
          owner: item.watchlist_owner_name,
        },
      );
    case 'RECOMMENDATION_RECEIVED':
      return t('notifications.recommendation');
    case 'FRIENDSHIP_REQUESTED':
      return t('notifications.friendship');
  }
}
function displayDate(value: string) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
function outside(event: PointerEvent) {
  if (opened.value && event.target instanceof Node && !root.value?.contains(event.target)) close();
}
function escape(event: KeyboardEvent) {
  if (opened.value && event.key === 'Escape') {
    event.preventDefault();
    close(true);
  }
}
watch(session, () => {
  reset();
  refresh();
});
watch(
  () => route.fullPath,
  () => close(),
);
watch(opened, (value) => {
  if (!value) {
    items.value = [];
    cursor.value = null;
    error.value = false;
    loading.value = false;
    listRevision++;
  }
});
onMounted(() => {
  mounted = true;
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape);
  timer = setInterval(refresh, 60_000);
  refresh();
});
onBeforeUnmount(() => {
  mounted = false;
  reset();
  window.removeEventListener('focus', refresh);
  document.removeEventListener('visibilitychange', refresh);
  document.removeEventListener('pointerdown', outside);
  document.removeEventListener('keydown', escape);
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div ref="root" class="notification-bell">
    <button
      ref="toggle"
      type="button"
      class="notification-toggle"
      :class="{ 'is-open': opened }"
      :aria-label="title"
      :title="title"
      :aria-expanded="opened"
      aria-controls="mm-notification-popover"
      @click="openOrClose"
    >
      <svg
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      <span v-if="count" class="notification-count" aria-hidden="true">{{
        count > 99 ? '99+' : count
      }}</span>
    </button>
    <section
      v-if="opened"
      id="mm-notification-popover"
      class="notification-popover mm-popup-surface mm-popup-strong"
      :aria-label="t('notifications.title')"
    >
      <div class="notification-heading">
        <div>
          <h2>{{ t('notifications.title') }}</h2>
          <p>{{ t('notifications.recent') }}</p>
        </div>
        <button
          type="button"
          class="notification-mark-all"
          :disabled="busy || count === 0 || count === null"
          @click="mark()"
        >
          <span aria-hidden="true">✓</span>{{ t('notifications.markAll') }}
        </button>
      </div>
      <p v-if="mutationError" class="notification-error" role="alert">
        {{ t('notifications.mutationError') }}
      </p>
      <div class="notification-list" :aria-busy="loading">
        <div v-if="error" class="notification-empty" role="status">
          <p>{{ t('notifications.error') }}</p>
          <button type="button" class="notification-small-button" @click="refresh()">
            {{ t('notifications.retry') }}
          </button>
        </div>
        <p v-else-if="loading && !items.length" class="notification-empty" role="status">
          {{ t('notifications.loading') }}
        </p>
        <p v-else-if="!items.length" class="notification-empty" role="status">
          {{ t('notifications.empty') }}
        </p>
        <ul v-else class="notification-items">
          <li
            v-for="item in items"
            :key="item.notification_id"
            class="notification-row"
            :class="{ unread: item.unread }"
          >
            <button
              type="button"
              class="notification-link"
              :disabled="busy"
              @click="mark(item, true)"
            >
              <span class="notification-kind" aria-hidden="true">
                <svg
                  v-if="
                    item.kind === 'COLLECTION_MOVIE_ADDED' || item.kind === 'WATCHLIST_MOVIE_ADDED'
                  "
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                >
                  <path d="M20 5H4v14h16zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4" />
                </svg>
                <svg
                  v-else-if="item.kind === 'RECOMMENDATION_RECEIVED'"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                >
                  <path d="M3 5h18v13H3zM3 6l9 7 9-7" />
                </svg>
                <svg
                  v-else
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                >
                  <circle cx="9" cy="7" r="3" />
                  <path d="M3 20v-2a6 6 0 0 1 12 0v2M19 7v8M15 11h8" />
                </svg>
              </span>
              <span class="notification-copy">
                <span class="notification-description">{{ description(item) }}</span>
                <strong>{{ item.title }}</strong>
                <time :datetime="item.created_at">{{ displayDate(item.created_at) }}</time>
              </span>
            </button>
            <button
              v-if="item.unread"
              type="button"
              class="notification-mark"
              :disabled="busy"
              :aria-label="t('notifications.markRead')"
              :title="t('notifications.markRead')"
              @click="mark(item)"
            >
              <span aria-hidden="true">✓</span>
            </button>
          </li>
        </ul>
        <button
          v-if="cursor && !error"
          type="button"
          class="notification-more"
          :disabled="loading || busy"
          @click="refreshList(true)"
        >
          {{ loading ? t('notifications.loading') : t('notifications.more') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.notification-bell {
  position: relative;
  flex: 0 0 auto;
  margin-inline-start: auto;
}
.notification-toggle {
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  min-height: 44px;
  border-radius: var(--mm-control-radius);
  border: 1px solid var(--mm-border);
  color: var(--mm-link);
  background: var(--mm-control-bg);
  cursor: pointer;
}
.notification-toggle:hover,
.notification-toggle.is-open {
  background: var(--mm-tint);
  border-color: var(--mm-tint-border);
}
.notification-count {
  position: absolute;
  inset-inline-end: -4px;
  top: -4px;
  min-width: 20px;
  min-height: 20px;
  padding: 2px 4px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  color: var(--mm-overlay-bg);
  background: var(--mm-link);
  border: 1px solid var(--mm-overlay-bg);
  font-size: 0.67rem;
  font-weight: 800;
  line-height: 1;
  pointer-events: none;
}
.notification-popover {
  position: absolute;
  inset-inline-end: 0;
  top: calc(100% + 10px);
  width: min(380px, calc(100vw - 24px));
  max-height: min(560px, calc(100dvh - var(--mm-sticky-top) - 20px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  z-index: 27;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius);
  box-shadow: 0 16px 44px #0003;
  color: var(--mm-text);
}
.notification-heading {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  flex: 0 0 auto;
  padding: 14px 16px;
  border-bottom: 1px solid var(--mm-border);
}
.notification-heading h2 {
  margin: 0 0 3px;
  font-size: 17px;
  font-weight: 700;
}
.notification-heading p {
  margin: 0;
  color: var(--mm-muted);
  font-size: 11px;
}
.notification-mark-all,
.notification-small-button,
.notification-more {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  justify-content: center;
  padding: 8px;
  min-height: 44px;
  color: var(--mm-link);
  font-weight: 600;
  border: 1px solid var(--mm-border);
  background: var(--mm-control-bg);
  border-radius: var(--mm-control-radius);
}
.notification-mark-all {
  font-size: 11px;
}
.notification-list {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
}
.notification-items {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
}
.notification-row {
  display: flex;
  align-items: center;
  gap: 3px;
  border: 1px solid transparent;
  border-radius: var(--mm-control-radius);
  min-width: 0;
  background: var(--mm-control-bg);
}
.notification-row.unread {
  border-color: var(--mm-tint-border);
  background: var(--mm-tint);
}
.notification-link {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  text-align: start;
  flex: 1 1 auto;
  min-width: 0;
  padding: 10px;
  min-height: 64px;
  background: none;
  border: 0;
  color: inherit;
  border-radius: var(--mm-control-radius);
}
.notification-link:hover,
.notification-mark:hover,
.notification-small-button:hover,
.notification-mark-all:hover,
.notification-more:hover {
  background: var(--mm-glass-raised);
}
.notification-kind {
  display: grid;
  place-items: center;
  flex: 0 0 34px;
  height: 34px;
  color: var(--mm-link);
  background: var(--mm-control-bg);
  border: 1px solid var(--mm-border);
  border-radius: 11px;
}
.notification-kind svg {
  width: 20px;
  height: 20px;
}
.notification-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}
.notification-copy strong {
  font-size: 14px;
  font-weight: 650;
}
.notification-description {
  color: var(--mm-muted);
  font-size: 12px;
}
.notification-copy time {
  color: var(--mm-muted);
  font-size: 11px;
}
.notification-mark {
  flex: 0 0 44px;
  min-height: 44px;
  margin-inline-end: 3px;
  background: none;
  border: 0;
  color: var(--mm-link);
  border-radius: var(--mm-control-radius);
}
.notification-mark-all:disabled,
.notification-more:disabled,
.notification-mark:disabled,
.notification-link:disabled {
  opacity: 0.65;
  cursor: wait;
}
.notification-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--mm-muted);
}
.notification-empty p {
  margin: 0 0 10px;
}
.notification-error {
  margin: 8px;
  color: var(--mm-danger);
}
.notification-more {
  width: 100%;
  margin-top: 8px;
}
@media (max-width: 760px) {
  .notification-bell {
    margin-inline-start: 0;
  }
  .notification-popover {
    position: fixed;
    inset-inline: max(12px, env(safe-area-inset-left, 0px))
      max(12px, env(safe-area-inset-right, 0px));
    top: calc(var(--mm-sticky-top) + 8px);
    width: auto;
  }
}
</style>
