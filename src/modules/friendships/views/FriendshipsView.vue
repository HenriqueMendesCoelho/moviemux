<script setup lang="ts">
import MiniProfileName from '~/modules/profile/mini-profile/components/MiniProfileName.vue';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseModal from '~/core/components/BaseModal.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import type { FriendshipCandidate, FriendshipItem, FriendshipView } from '../contract';
import { FriendshipService } from '../service';
import OwnFriendshipUsername from '../components/OwnFriendshipUsername.vue';
import FriendshipUsernameLookup from '../components/FriendshipUsernameLookup.vue';

type Tab = FriendshipView | 'CANDIDATES';
type Row = FriendshipItem | FriendshipCandidate;
type Action = 'request' | 'accept' | 'decline' | 'remove' | 'block' | 'unblock';
type Confirmation = { action: 'remove' | 'block'; row: Row; tab: Tab };
const props = withDefaults(defineProps<{ requestedView?: Tab }>(), { requestedView: 'FRIENDS' });
const emit = defineEmits<{ viewChange: [view: Tab] }>();
const { t, locale } = useI18n();
const user = useUserStore();
const session = computed(() =>
  user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '',
);
const tabs: Tab[] = ['FRIENDS', 'INCOMING', 'OUTGOING', 'BLOCKED', 'CANDIDATES'];
const labels: Record<Tab, string> = {
  FRIENDS: 'accepted',
  INCOMING: 'incoming',
  OUTGOING: 'outgoing',
  BLOCKED: 'blocked',
  CANDIDATES: 'candidates',
};
const actions: Record<Tab, Action[]> = {
  FRIENDS: ['remove', 'block'],
  INCOMING: ['accept', 'decline', 'block'],
  OUTGOING: ['remove', 'block'],
  BLOCKED: ['unblock'],
  CANDIDATES: ['request'],
};
const view = ref<Tab>(props.requestedView);
const rows = ref<Row[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const loaded = ref(false);
const loadError = ref(false);
const busy = ref(false);
const reconcileRequired = ref(false);
const actionNotice = ref('');
const actionError = ref('');
const confirmation = ref<Confirmation | null>(null);
const cancelButton = ref<HTMLButtonElement>();
const panel = ref<HTMLElement>();
let opener: HTMLElement | null = null;
const tabId = useId();
const panelId = tabId + '-panel';
const activeLabel = computed(() => labels[view.value]);
let active = false;
let epoch = 0;
let listEpoch = 0;
let expandedHistory = false;
let timer: ReturnType<typeof setInterval> | undefined;

function rowId(row: Row) {
  return 'friendship_id' in row ? row.friendship_id : row.recipient_id;
}

function reset() {
  epoch++;
  listEpoch++;
  view.value = props.requestedView;
  rows.value = [];
  cursor.value = null;
  loading.value = loaded.value = loadError.value = busy.value = false;
  reconcileRequired.value = false;
  actionNotice.value = actionError.value = '';
  confirmation.value = null;
  opener = null;
  expandedHistory = false;
}

function isCurrent(started: number, key: string) {
  return active && started === epoch && key === session.value && Boolean(key);
}

function statusOf(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status;
}

async function load(more = false, quiet = false) {
  if (
    !active ||
    !session.value ||
    busy.value ||
    loading.value ||
    confirmation.value ||
    (more && !cursor.value) ||
    (quiet && expandedHistory)
  )
    return;
  const started = epoch;
  const key = session.value;
  const request = ++listEpoch;
  const tab = view.value;
  const after = more ? cursor.value || undefined : undefined;
  loading.value = true;
  loadError.value = false;
  try {
    const page =
      tab === 'CANDIDATES'
        ? await FriendshipService.candidates(after, 20)
        : await FriendshipService.list(tab, after, 20);
    if (!isCurrent(started, key) || request !== listEpoch || view.value !== tab) return;
    rows.value = [
      ...new Map(
        [...(more ? rows.value : []), ...page.items].map((row) => [rowId(row), row]),
      ).values(),
    ];
    cursor.value = page.next_cursor === after ? null : page.next_cursor;
    loaded.value = true;
    expandedHistory = more;
    reconcileRequired.value = false;
  } catch (error) {
    if (!isCurrent(started, key) || request !== listEpoch) return;
    if ([401, 403, 404].includes(statusOf(error) || 0)) {
      rows.value = [];
      cursor.value = null;
    }
    loadError.value = true;
  } finally {
    if (isCurrent(started, key) && request === listEpoch) loading.value = false;
  }
}

function selectTab(tab: Tab, updateRoute = true) {
  if (tab === view.value || busy.value || confirmation.value) return;
  listEpoch++;
  view.value = tab;
  if (updateRoute) emit('viewChange', tab);
  rows.value = [];
  cursor.value = null;
  loading.value = loaded.value = loadError.value = false;
  actionNotice.value = actionError.value = '';
  expandedHistory = false;
  void load();
}

function onTabKey(event: KeyboardEvent) {
  if (busy.value || confirmation.value) return;
  const index = tabs.indexOf(view.value);
  let target: Tab | undefined;
  if (event.key === 'ArrowRight') target = tabs[(index + 1) % tabs.length];
  else if (event.key === 'ArrowLeft') target = tabs[(index + tabs.length - 1) % tabs.length];
  else if (event.key === 'Home') target = tabs[0];
  else if (event.key === 'End') target = tabs.at(-1);
  if (!target) return;
  event.preventDefault();
  selectTab(target);
  void nextTick(() => document.getElementById(tabId + '-' + target)?.focus());
}

function refreshVisible() {
  if (document.visibilityState !== 'hidden') void load(false, true);
}
function refresh() {
  void load();
}

watch(
  () => props.requestedView,
  (tab) => selectTab(tab, false),
);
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

function formatDate(raw: string) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }).format(new Date(raw));
}
function labelFor(action: Action, tab = view.value) {
  return action === 'remove' && tab === 'OUTGOING' ? 'cancelRequest' : action;
}
function canAct(action: Action, row: Row) {
  return (
    active &&
    Boolean(session.value) &&
    !loading.value &&
    !busy.value &&
    !reconcileRequired.value &&
    actions[view.value].includes(action) &&
    rows.value.some((current) => rowId(current) === rowId(row)) &&
    (action === 'request' ? 'recipient_id' in row : 'friendship_id' in row)
  );
}
async function askAction(action: Action, row: Row) {
  if (!canAct(action, row) || confirmation.value) return;
  if (action === 'remove' || action === 'block') {
    opener = document.activeElement as HTMLElement | null;
    confirmation.value = { action, row, tab: view.value };
    await nextTick();
    await nextTick();
    cancelButton.value?.focus();
    return;
  }
  await act(action, row);
}
function dismissConfirmation(restore = true) {
  confirmation.value = null;
  const target = opener;
  opener = null;
  if (restore)
    void nextTick(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
}
function confirmAction() {
  const selected = confirmation.value;
  if (!selected || selected.tab !== view.value || !canAct(selected.action, selected.row)) return;
  dismissConfirmation(false);
  void act(selected.action, selected.row);
}
async function act(action: Action, row: Row) {
  if (!canAct(action, row)) return;
  const started = epoch;
  const key = session.value;
  const tab = view.value;
  const label = labelFor(action, tab);
  const id = rowId(row);
  busy.value = true;
  actionNotice.value = actionError.value = '';
  reconcileRequired.value = true;
  try {
    if (action === 'request') await FriendshipService.request(id);
    else await FriendshipService[action](id);
    if (!isCurrent(started, key) || view.value !== tab) return;
    // A confirmed mutation is not an inferred new relationship; render the
    // backend's freshly authorized list before permitting another action.
    rows.value = rows.value.filter((current) => rowId(current) !== id);
    actionNotice.value = label + 'Success';
  } catch (error) {
    if (!isCurrent(started, key)) return;
    actionError.value = statusOf(error) === 429 ? 'quota' : 'actionUncertain';
    // An inaccessible or revoked projection is evicted before reloading.
    if ([401, 403, 404].includes(statusOf(error) || 0)) {
      rows.value = [];
      cursor.value = null;
    }
  } finally {
    if (isCurrent(started, key)) {
      busy.value = false;
      await load();
      if (isCurrent(started, key)) {
        await nextTick();
        panel.value?.focus({ preventScroll: true });
      }
    }
  }
}
</script>

<template>
  <BaseContainerMain>
    <section class="mm-friendships" :aria-label="t('friendships.title')">
      <header class="mm-friends-heading">
        <div>
          <p class="mm-eyebrow">{{ t('friendships.eyebrow') }}</p>
          <h1>{{ t('friendships.title') }}</h1>
          <p class="mm-muted">{{ t('friendships.description') }}</p>
        </div>
        <button
          type="button"
          class="mm-button mm-button-ghost"
          :disabled="loading || busy"
          @click="refresh"
        >
          <BaseIcon name="refresh" /> {{ t('friendships.refresh') }}
        </button>
      </header>

      <OwnFriendshipUsername />
      <div
        class="mm-panel mm-glass-panel mm-friends-tabs"
        role="tablist"
        :aria-label="t('friendships.title')"
        @keydown="onTabKey"
      >
        <button
          v-for="tab in tabs"
          :id="tabId + '-' + tab"
          :key="tab"
          type="button"
          role="tab"
          class="mm-friends-tab"
          :aria-selected="view === tab"
          :aria-controls="panelId"
          :tabindex="view === tab ? 0 : -1"
          :disabled="busy"
          @click="selectTab(tab)"
        >
          {{ t('friendships.' + labels[tab]) }}
        </button>
      </div>

      <section
        :id="panelId"
        ref="panel"
        class="mm-friends-panel"
        role="tabpanel"
        :aria-labelledby="tabId + '-' + view"
        :aria-busy="loading || busy"
        tabindex="0"
      >
        <div class="mm-friends-context">
          <h2>{{ t('friendships.' + activeLabel) }}</h2>
          <p class="mm-muted">{{ t('friendships.' + activeLabel + 'Description') }}</p>
        </div>
        <FriendshipUsernameLookup v-if="view === 'CANDIDATES'" @requested="refresh" />
        <p v-if="actionNotice" role="status" class="mm-friends-feedback">
          {{ t('friendships.' + actionNotice) }}
        </p>
        <p v-if="actionError" role="alert" class="mm-panel mm-friends-alert">
          {{ t('friendships.' + actionError) }}
        </p>
        <p v-if="loadError" role="alert" class="mm-panel mm-friends-alert">
          {{ t('friendships.loadError') }}
          <button type="button" class="mm-link" :disabled="loading || busy" @click="refresh">
            {{ t('friendships.retry') }}
          </button>
        </p>
        <div
          v-if="loading && !loaded"
          class="mm-panel mm-glass-panel mm-friends-empty"
          role="status"
        >
          {{ t('friendships.loading') }}
        </div>
        <div
          v-else-if="loaded && !rows.length && !loadError"
          class="mm-panel mm-glass-panel mm-friends-empty"
        >
          <svg
            width="40"
            height="40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path
              d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17 11a4 4 0 0 1 0-8M22 21v-2a4 4 0 0 0-3-3.9"
            />
          </svg>
          <strong>{{ t('friendships.' + activeLabel + 'Empty') }}</strong>
          <button
            v-if="view === 'FRIENDS'"
            type="button"
            class="mm-button mm-button-primary"
            @click="selectTab('CANDIDATES')"
          >
            {{ t('friendships.findFriends') }}
          </button>
        </div>
        <div v-if="rows.length" class="mm-friends-grid">
          <article
            v-for="row in rows"
            :key="rowId(row)"
            class="mm-panel mm-glass-panel mm-friend-card"
          >
            <div class="mm-friend-identity">
              <AccountAvatar
                class="mm-friend-avatar"
                :name="row.display_name"
                :avatar-url="row.avatar_url"
              />
              <div class="mm-friend-person">
                <h3>
                  <MiniProfileName
                    v-if="view === 'FRIENDS' && 'friendship_id' in row"
                    :label="row.display_name"
                    :reference="{ kind: 'friend', id: row.friendship_id }"
                  />
                  <template v-else>{{ row.display_name }}</template>
                  <AccountIdentityBadges :badge="row.progression_badge" />
                </h3>
                <time v-if="'created_at' in row" :datetime="row.created_at">{{
                  formatDate(row.created_at)
                }}</time>
                <small v-else class="mm-muted">{{ t('friendships.sharedPeer') }}</small>
              </div>
            </div>
            <div class="mm-friend-actions">
              <button
                v-for="action in actions[view]"
                :key="action"
                type="button"
                class="mm-button"
                :class="[
                  'mm-friend-' + action,
                  action === 'request' || action === 'accept'
                    ? 'mm-button-primary'
                    : 'mm-button-ghost',
                  action === 'block' || action === 'remove' ? 'mm-danger' : '',
                ]"
                :disabled="loading || busy || reconcileRequired"
                @click="askAction(action, row)"
              >
                {{ t('friendships.' + labelFor(action)) }}
              </button>
            </div>
          </article>
        </div>
        <div v-if="cursor" class="mm-friends-more">
          <button type="button" class="mm-button" :disabled="loading || busy" @click="load(true)">
            {{ t('friendships.more') }}
          </button>
        </div>
      </section>
      <BaseModal
        v-if="confirmation"
        :model-value="true"
        :title="t('friendships.' + labelFor(confirmation.action, confirmation.tab))"
        strong
        glass
        @update:model-value="(open) => !open && dismissConfirmation()"
      >
        <div class="mm-friend-confirmation">
          <p>
            {{
              t('friendships.' + labelFor(confirmation.action, confirmation.tab) + 'Confirm', {
                name: confirmation.row.display_name,
              })
            }}
          </p>
          <div class="mm-friend-actions">
            <button
              ref="cancelButton"
              type="button"
              class="mm-button mm-button-ghost"
              @click="dismissConfirmation()"
            >
              {{ t('friendships.cancel') }}
            </button>
            <button
              type="button"
              class="mm-button mm-button-primary mm-friend-confirm"
              @click="confirmAction"
            >
              {{ t('friendships.confirm') }}
            </button>
          </div>
        </div>
      </BaseModal>
    </section>
  </BaseContainerMain>
</template>

<style scoped>
.mm-friendships {
  display: grid;
  gap: 1.25rem;
  min-width: 0;
}
.mm-friends-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem;
}
.mm-friends-heading h1 {
  font-size: clamp(1.9rem, 3.6vw, 3.4rem);
  line-height: 1.06;
  letter-spacing: -0.05em;
  margin: 0.25rem 0 0.65rem;
}
.mm-friends-heading p:last-child {
  max-width: 42rem;
  line-height: 1.5;
}
.mm-friends-heading > button {
  min-height: 44px;
  flex-shrink: 0;
}
.mm-friends-tabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.35rem;
  padding: 0.35rem;
}
.mm-friends-tab {
  min-height: 44px;
  color: var(--mm-muted);
  font-weight: 700;
  border-radius: 0.8rem;
  padding: 0.55rem 0.65rem;
  overflow-wrap: anywhere;
}
.mm-friends-tab[aria-selected='true'] {
  color: var(--mm-link);
  background: var(--mm-tint);
  box-shadow: inset 0 0 0 1px var(--mm-tint-border);
}
.mm-friends-panel {
  display: grid;
  gap: 1rem;
  min-width: 0;
}
.mm-friends-context h2 {
  margin: 0 0 0.3rem;
}
.mm-friends-context p {
  margin: 0;
  line-height: 1.5;
}
.mm-friends-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: 0.85rem;
}
.mm-friend-card {
  display: grid;
  align-content: space-between;
  gap: 1rem;
  padding: 1.1rem;
  min-width: 0;
}
.mm-friend-identity {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  min-width: 0;
}
.mm-friend-avatar {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
}
.mm-friend-person {
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-friend-person h3 {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin: 0 0 0.25rem;
  font-size: 1.04rem;
}
.mm-friend-person time {
  font-size: 0.75rem;
  color: var(--mm-muted);
}
.mm-friend-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: end;
  gap: 0.5rem;
  min-width: 0;
}
.mm-friend-actions button {
  min-height: 44px;
  max-width: 100%;
  padding: 0.55rem 0.8rem;
  white-space: normal;
}
.mm-friend-block,
.mm-friend-remove {
  color: var(--mm-danger-text);
}
.mm-friends-empty {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 1rem;
  padding: clamp(2rem, 6vw, 4rem);
}
.mm-friends-empty svg {
  color: var(--mm-link);
}
.mm-friends-more {
  display: flex;
  justify-content: center;
}
.mm-friends-alert {
  color: var(--mm-danger-text);
  margin: 0;
  padding: 0.9rem;
}
.mm-friends-feedback {
  color: var(--mm-link);
  margin: 0;
  padding: 0.65rem 0.85rem;
  border: 1px solid var(--mm-tint-border);
  border-radius: 0.8rem;
  background: var(--mm-tint);
}
.mm-friend-confirmation p {
  overflow-wrap: anywhere;
  line-height: 1.55;
}
@media (max-width: 760px) {
  .mm-friends-tabs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 520px) {
  .mm-friends-heading {
    flex-direction: column;
    align-items: start;
  }
  .mm-friends-tabs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .mm-friends-tab:last-child {
    grid-column: 1 / -1;
  }
  .mm-friend-actions button {
    flex: 1 1 auto;
  }
}
</style>
