<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave } from 'vue-router';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseToolbarSearch from '~/core/components/BaseToolbarSearch.vue';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
import PreferredCollectionService from '../services/PreferredCollectionService';
import CollectionCover from '../components/CollectionCover.vue';
import RankingInvitationInbox from '../components/RankingInvitationInbox.vue';
import invitationInbox from '../services/RankingInvitationInboxService';
import RankingService, { validRankingName, type RankingSummary } from '../services/RankingService';
const { t, locale } = useI18n();
const user = useUserStore();
const items = ref<RankingSummary[]>([]);
const preferred = ref<string | null>(null);
const search = ref('');
const filter = ref('ALL');
const sort = ref('ACTIVITY');
const filters = computed(() =>
  ['ALL', 'OWNED', 'MEMBER', 'PUBLIC', 'PRIVATE', 'UNLISTED', 'ARCHIVED'].map((value) => ({
    value,
    label: t('rankings.directoryFilter.' + value),
  })),
);
const sorts = computed(() =>
  ['ACTIVITY', 'NAME', 'CREATED'].map((value) => ({
    value,
    label: t('rankings.directorySort.' + value),
  })),
);
const visibleItems = computed(() => {
  const needle = search.value.trim().toLocaleLowerCase(locale.value);
  return items.value
    .filter((item) => {
      if (needle && !(item.name || '').toLocaleLowerCase(locale.value).includes(needle))
        return false;
      if (filter.value === 'OWNED') return item.owned === true;
      if (filter.value === 'MEMBER') return item.owned === false;
      if (['PUBLIC', 'PRIVATE', 'UNLISTED'].includes(filter.value))
        return item.visibility === filter.value;
      if (filter.value === 'ARCHIVED') return item.archived === true;
      return true;
    })
    .sort((a, b) => {
      const fav =
        Number(b.ranking_id === preferred.value) - Number(a.ranking_id === preferred.value);
      if (fav) return fav;
      if (sort.value === 'ACTIVITY') {
        const delta =
          (b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0) -
          (a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0);
        if (delta) return delta;
      }
      if (sort.value === 'CREATED') {
        const delta =
          (b.createdAt ? Date.parse(b.createdAt) : 0) - (a.createdAt ? Date.parse(a.createdAt) : 0);
        if (delta) return delta;
      }
      return (a.name || '').localeCompare(b.name || '', locale.value);
    });
});

const preferenceReady = ref(false);
const pendingInvites = ref<{ count: number; more: boolean } | null>(null);
let inviteRequest: AbortController | undefined;
async function readPendingInvites() {
  inviteRequest?.abort();
  const req = new AbortController();
  inviteRequest = req;
  const started = epoch;
  try {
    const result = await invitationInbox.incoming(undefined, req.signal);
    if (started === epoch && !req.signal.aborted)
      pendingInvites.value = { count: result.items.length, more: Boolean(result.next_cursor) };
  } catch {
    if (started === epoch && !req.signal.aborted) pendingInvites.value = null;
  }
}

const fetchingDirectory = ref(false);
let directoryEpoch = 0;
const DIRECTORY_PAGE_SIZE = 100;
function sortPreferenceKey() {
  return 'moviemux:collection-directory-sort:' + user.user.id;
}
function storeSort() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    localStorage.setItem(sortPreferenceKey(), sort.value);
  } catch {
    /* optional */
  }
}
function readSort() {
  if (typeof localStorage === 'undefined' || !user.user.id) return;
  try {
    const saved = localStorage.getItem(sortPreferenceKey());
    if (saved && ['ACTIVITY', 'NAME', 'CREATED'].includes(saved)) sort.value = saved;
  } catch {
    /* optional */
  }
}
async function loadRemaining() {
  if (fetchingDirectory.value || !user.user.isLoged) return;
  const epochForDirectory = ++directoryEpoch;
  const started = epoch;
  fetchingDirectory.value = true;
  try {
    for (
      let i = 0;
      i < 4 &&
      cursor.value &&
      !loadError.value &&
      started === epoch &&
      epochForDirectory === directoryEpoch;
      i++
    ) {
      if (loading.value) break;
      await load(true);
    }
  } finally {
    if (epochForDirectory === directoryEpoch) fetchingDirectory.value = false;
  }
}
watch(search, () => {
  if (search.value.trim()) void loadRemaining();
});
watch(filter, () => {
  if (filter.value !== 'ALL') void loadRemaining();
});
watch(sort, () => {
  storeSort();
  void loadRemaining();
});

const preferenceSaving = ref(false);
const preferenceError = ref(false);
async function readPreference() {
  const started = epoch;
  try {
    const value = await PreferredCollectionService.read();
    if (started !== epoch) return;
    preferred.value = value;
    preferenceReady.value = true;
    if (value && cursor.value && !items.value.some((item) => item.ranking_id === value))
      void loadRemaining();
  } catch {
    /* Keep collection list available. */
  }
}
async function togglePreference(id: string) {
  if (!preferenceReady.value || preferenceSaving.value) return;
  const started = epoch;
  preferenceSaving.value = true;
  preferenceError.value = false;
  try {
    const next = preferred.value === id ? null : id;
    if (next) await PreferredCollectionService.set(next);
    else await PreferredCollectionService.clear();
    if (started === epoch) preferred.value = next;
  } catch {
    if (started === epoch) preferenceError.value = true;
  } finally {
    if (started === epoch) preferenceSaving.value = false;
  }
}
const cursor = ref<string | null>(null);
const loading = ref(false);
const loadError = ref(false);
const name = ref('');
const visibility = ref('PRIVATE');
const admission = ref('INVITATION');
const creating = ref(false);
const createModal = ref(false),
  invitesModal = ref(false);
const createError = ref('');
const created = ref(false);
const uncertain = ref(false);
const discardDialog = ref<InstanceType<typeof BaseConfirmDialog>>();
let navigationDecision: Promise<boolean> | undefined;
let settleNavigation: ((leave: boolean) => void) | undefined;
function decideNavigation(leave: boolean) {
  settleNavigation?.(leave);
  settleNavigation = undefined;
  navigationDecision = undefined;
}
onBeforeRouteLeave(() => {
  if (!user.user.isLoged || (!name.value.trim() && !creating.value && !uncertain.value))
    return true;
  if (navigationDecision) return navigationDecision;
  navigationDecision = new Promise((resolve) => {
    settleNavigation = resolve;
  });
  void discardDialog.value?.show({
    title: () => t('rankings.leaveTitle'),
    message: () =>
      t(creating.value || uncertain.value ? 'rankings.leavePending' : 'rankings.leaveDraft'),
    ok: () => t('rankings.leave'),
    cancel: () => t('rankings.stay'),
    persistent: false,
  });
  return navigationDecision;
});
let epoch = 0;
let listEpoch = 0;
let controller: AbortController | undefined;
const visibilityOptions = computed(() =>
  ['PRIVATE', 'UNLISTED', 'PUBLIC'].map((value) => ({
    value,
    label: t(`rankings.visibility.${value}`),
  })),
);
const creatableAdmissions = ['INVITATION', 'APPROVAL', 'OPEN'] as const;
function isCreatableAdmission(value: string): value is (typeof creatableAdmissions)[number] {
  return creatableAdmissions.some((admission) => admission === value);
}
const admissionOptions = computed(() =>
  creatableAdmissions.map((value) => ({
    value,
    label: t(`rankings.admission.${value}`),
  })),
);
async function load(more = false, replace = false, createdRanking?: RankingSummary) {
  if (!user.user.isLoged || (loading.value && !replace)) return;
  const started = epoch;
  const request = ++listEpoch;
  const after = more ? cursor.value || undefined : undefined;
  controller?.abort();
  controller = new AbortController();
  loading.value = true;
  loadError.value = false;
  try {
    const page = await RankingService.list(after, controller.signal, DIRECTORY_PAGE_SIZE);
    if (started !== epoch || request !== listEpoch) return;
    const previous = more ? items.value : createdRanking ? [createdRanking] : [];
    items.value = [
      ...new Map([...previous, ...page.items].map((item) => [item.ranking_id, item])).values(),
    ];
    // A repeated cursor must not create an infinite pagination loop.
    cursor.value = more && page.next_cursor === after ? null : page.next_cursor;
  } catch {
    if (started === epoch && request === listEpoch) loadError.value = true;
  } finally {
    if (started === epoch && request === listEpoch) {
      loading.value = false;
      const preferencesNeedMore = Boolean(
        preferred.value && !items.value.some((item) => item.ranking_id === preferred.value),
      );
      if (
        !more &&
        cursor.value &&
        !loadError.value &&
        !fetchingDirectory.value &&
        (items.value.length >= DIRECTORY_PAGE_SIZE ||
          preferencesNeedMore ||
          Boolean(search.value.trim()) ||
          filter.value !== 'ALL')
      )
        void loadRemaining();
    }
  }
}
function refreshAfterJoin() {
  if (!user.user.isLoged) return;
  directoryEpoch++;
  fetchingDirectory.value = false;
  items.value = [];
  cursor.value = null;
  void load(false, true);
  void readPendingInvites();
}
watch(
  [() => user.user.generation, () => user.user.isLoged],
  () => {
    epoch++;
    directoryEpoch++;
    fetchingDirectory.value = false;
    controller?.abort();
    inviteRequest?.abort();
    pendingInvites.value = null;
    items.value = [];
    cursor.value = null;
    loading.value = false;
    loadError.value = false;
    name.value = '';
    createError.value = '';
    created.value = false;
    createModal.value = false;
    invitesModal.value = false;
    uncertain.value = false;
    creating.value = false;
    preferred.value = null;
    search.value = '';
    filter.value = 'ALL';
    sort.value = 'ACTIVITY';
    preferenceReady.value = false;
    preferenceSaving.value = false;
    preferenceError.value = false;
    if (user.user.isLoged) {
      if (user.user.id) readSort();
      void load();
      void readPreference();
      void readPendingInvites();
    }
  },
  { immediate: true, flush: 'sync' },
);
onBeforeUnmount(() => {
  epoch++;
  controller?.abort();
  inviteRequest?.abort();
  decideNavigation(false);
});
async function create() {
  if (creating.value || uncertain.value) return;
  created.value = false;
  createError.value = '';
  if (!validRankingName(name.value)) {
    createError.value = 'invalidName';
    return;
  }
  const selectedAdmission = admission.value;
  if (!isCreatableAdmission(selectedAdmission)) {
    createError.value = 'admissionUnavailable';
    return;
  }
  const started = epoch;
  creating.value = true;
  try {
    const ranking = await RankingService.create({
      name: name.value,
      visibility: visibility.value as RankingSummary['visibility'],
      admission: selectedAdmission,
    });
    if (started !== epoch) return;
    const refreshInFlight = loading.value;
    directoryEpoch++;
    fetchingDirectory.value = false;
    listEpoch++;
    controller?.abort();
    loading.value = false;
    loadError.value = false;
    items.value = [
      ranking,
      ...items.value.filter((item) => item.ranking_id !== ranking.ranking_id),
    ];
    creating.value = false;
    created.value = true;
    createModal.value = false;
    name.value = '';
    if (refreshInFlight) {
      cursor.value = null;
      void load(false, true, ranking);
    }
  } catch (error) {
    if (started !== epoch) return;
    const response = (
      error as { response?: { status?: number; data?: { data?: { code?: string } } } }
    ).response;
    const status = response?.status;
    const code = response?.data?.data?.code;
    if (status === 409 && code === 'ranking.membership_limit_reached') {
      createError.value = 'membershipLimitReached';
      uncertain.value = false;
      return;
    }
    createError.value =
      code === 'ranking.invalid_creation' && status === 400
        ? 'invalidName'
        : code === 'ranking.creation_limit_reached' && status === 409
          ? 'limitReached'
          : code === 'ranking.creation_unavailable' && status === 503
            ? 'unavailable'
            : status === 403
              ? 'denied'
              : status === 401
                ? 'sessionExpired'
                : 'uncertain';
    uncertain.value = createError.value === 'uncertain';
  } finally {
    if (started === epoch) creating.value = false;
  }
}
</script>
<template>
  <BaseContainerMain>
    <BaseConfirmDialog
      ref="discardDialog"
      @ok="decideNavigation(true)"
      @cancel="decideNavigation(false)"
    />
    <header class="mm-ranking-heading">
      <div>
        <p class="mm-ranking-eyebrow">{{ t('rankings.yourRankings') }}</p>
        <h1>{{ t('rankings.title') }}</h1>
        <p>{{ t('rankings.subtitle') }}</p>
      </div>
      <div class="mm-ranking-actions">
        <NuxtLink to="/public/movies/collections" class="mm-button" no-prefetch>
          <BaseIcon name="search" /> {{ t('rankings.discoverPublic') }}
        </NuxtLink>
        <button type="button" class="mm-button" @click="invitesModal = true">
          {{ t('rankings.invitations') }}
          <span
            v-if="pendingInvites?.count"
            class="mm-inbox-count"
            :aria-label="t('rankings.pendingInvites', { count: pendingInvites.count })"
            >{{ pendingInvites.count }}{{ pendingInvites.more ? '+' : '' }}</span
          >
        </button>
        <button type="button" class="mm-button mm-button-primary" @click="createModal = true">
          <BaseIcon name="plus" /> {{ t('rankings.create') }}
        </button>
      </div>
    </header>
    <p v-if="preferenceError" role="alert">{{ t('rankings.preferenceError') }}</p>
    <p v-if="created" class="mm-ranking-success" role="status">{{ t('rankings.created') }}</p>
    <div class="mm-ranking-columns">
      <section
        class="mm-ranking-list mm-browse-scope"
        :aria-label="t('rankings.yourRankings')"
        :aria-busy="loading"
      >
        <h2 class="mm-section-title">
          {{ t('rankings.yourRankings') }} <small>{{ items.length }}</small>
        </h2>
        <div v-if="loading && !items.length" role="status">
          <p>{{ t('rankings.loading') }}</p>
          <BaseSkeleton
            v-for="n in 3"
            :key="n"
            shape="block"
            height="110px"
            class="mm-ranking-loading"
          />
        </div>
        <div v-if="loadError" role="alert">
          <p>{{ t('rankings.loadError') }}</p>
          <button class="mm-button" :disabled="loading" @click="load(Boolean(items.length))">
            {{ t('rankings.retry') }}
          </button>
        </div>
        <div v-else-if="!loading && !items.length" class="mm-directory-empty">
          <p>{{ t('rankings.empty') }}</p>
          <button class="mm-button mm-button-primary" @click="createModal = true">
            {{ t('rankings.create') }}
          </button>
          <button class="mm-button" @click="invitesModal = true">
            {{ t('rankings.invitations') }}
          </button>
        </div>
        <div v-if="items.length" class="mm-browse-toolbar mm-browse-toolbar-directory">
          <BaseToolbarSearch
            id="directory-search"
            :label="t('rankings.searchCollections')"
            :has-value="!!search"
            :clear-label="t('catalog.clearSearch')"
            @clear="search = ''"
          >
            <input
              id="directory-search"
              v-model="search"
              class="mm-toolbar-search-input"
              :placeholder="t('rankings.searchCollections')"
              type="search"
            />
          </BaseToolbarSearch>
          <BaseSelect
            v-model="filter"
            :label="t('rankings.filterCollections')"
            :options="filters"
          />
          <BaseSelect v-model="sort" :label="t('rankings.sortCollections')" :options="sorts" />
        </div>
        <p v-if="filter === 'ARCHIVED'" class="mm-ranking-empty">
          {{ t('rankings.archivedQuotaHint') }}
        </p>
        <p v-if="fetchingDirectory" role="status">{{ t('rankings.loading') }}</p>
        <p
          v-if="items.length && !visibleItems.length && !fetchingDirectory"
          class="mm-ranking-empty"
        >
          {{ t('rankings.noMatchingCollections') }}
        </p>
        <ul>
          <li
            v-for="ranking in visibleItems"
            :key="ranking.ranking_id"
            class="mm-ranking-card mm-glass-panel"
            :class="{ 'mm-archived': ranking.archived }"
          >
            <NuxtLink
              :to="`/movies/collections/${ranking.ranking_id}`"
              class="mm-ranking-link"
              :prefetch="false"
            >
              <CollectionCover
                :collection-id="ranking.ranking_id"
                :generation="user.user.generation"
                :cover-images="ranking.coverImages"
              />
              <div class="mm-ranking-copy">
                <div class="mm-ranking-name">{{ ranking.name || t('rankings.unnamed') }}</div>
                <BaseIcon name="arrow" />
                <div class="mm-ranking-tags">
                  <span>{{ t(`rankings.visibility.${ranking.visibility}`) }}</span
                  ><span>{{ t(`rankings.admission.${ranking.admission}`) }}</span>
                  <span v-if="ranking.owned !== undefined">{{
                    t(ranking.owned ? 'rankings.ownerRole' : 'rankings.memberRole')
                  }}</span>
                  <span v-if="ranking.archived" class="mm-archived-label">{{
                    t('rankings.directoryFilter.ARCHIVED')
                  }}</span>
                  <span v-if="preferred === ranking.ranking_id" class="mm-favorite-label">{{
                    t('rankings.favoriteLabel')
                  }}</span>
                </div>
                <p
                  v-if="ranking.movieCount !== undefined && ranking.memberCount !== undefined"
                  class="mm-directory-counts"
                >
                  {{ t('rankings.movieCount', { count: ranking.movieCount }) }} ·
                  {{ t('rankings.memberCount', { count: ranking.memberCount }) }}
                </p>
              </div>
            </NuxtLink>
            <button
              v-if="preferenceReady"
              type="button"
              class="mm-collection-favorite"
              :aria-pressed="preferred === ranking.ranking_id"
              :aria-label="
                t(
                  preferred === ranking.ranking_id
                    ? 'rankings.removeFavorite'
                    : 'rankings.setFavorite',
                )
              "
              :title="
                t(
                  preferred === ranking.ranking_id
                    ? 'rankings.removeFavorite'
                    : 'rankings.setFavorite',
                )
              "
              :disabled="preferenceSaving"
              @click="togglePreference(ranking.ranking_id)"
            >
              <svg
                viewBox="0 0 24 24"
                width="21"
                height="21"
                :fill="preferred === ranking.ranking_id ? 'currentColor' : 'none'"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" />
              </svg>
            </button>
          </li>
        </ul>
        <button v-if="cursor" class="mm-button" :disabled="loading" @click="load(true)">
          {{ loading ? t('rankings.loading') : t('rankings.more') }}
        </button>
      </section>
    </div>
    <BaseModal v-model="invitesModal" :title="t('rankings.invitations')">
      <RankingInvitationInbox v-if="user.user.isLoged" @joined="refreshAfterJoin" />
    </BaseModal>
    <BaseModal v-model="createModal" :title="t('rankings.create')" :persistent="creating">
      <section class="mm-ranking-create">
        <p>{{ t('rankings.createHint') }}</p>
        <form @submit.prevent="create">
          <label for="ranking-name">{{ t('rankings.name') }}</label>
          <input
            id="ranking-name"
            v-model="name"
            class="mm-input"
            autocomplete="off"
            :disabled="creating || uncertain"
            :aria-invalid="createError === 'invalidName'"
            :aria-describedby="createError ? 'ranking-create-error' : undefined"
          />
          <BaseSelect
            v-model="visibility"
            :label="t('rankings.visibilityLabel')"
            :options="visibilityOptions"
            :disabled="creating || uncertain"
          />
          <BaseSelect
            v-model="admission"
            :label="t('rankings.admissionLabel')"
            :options="admissionOptions"
            :disabled="creating || uncertain"
          />
          <p class="mm-ranking-hint">{{ t('rankings.visibilityHint') }}</p>
          <p v-if="createError" id="ranking-create-error" role="alert">
            {{ t(`rankings.errors.${createError}`) }}
          </p>
          <p v-if="created" role="status">{{ t('rankings.created') }}</p>
          <button
            class="mm-button mm-button-primary"
            :disabled="creating || uncertain"
            type="submit"
          >
            {{ creating ? t('rankings.creating') : t('rankings.create') }}
          </button>
          <button
            v-if="uncertain"
            type="button"
            class="mm-button"
            :disabled="loading"
            @click="load()"
          >
            {{ t('rankings.checkList') }}
          </button>
        </form>
      </section>
    </BaseModal>
  </BaseContainerMain>
</template>
<style scoped>
.mm-inbox-count {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border-radius: 20px;
  background: var(--mm-link);
  color: var(--mm-bg);
  font-size: 0.75rem;
  font-weight: 700;
}
.mm-directory-counts {
  grid-column: 1/-1;
  color: var(--mm-muted);
  font-size: 0.83rem;
  margin: 4px 0 0;
}
.mm-favorite-label {
  color: var(--mm-link);
}
.mm-directory-empty {
  padding: 28px;
  border: 1px solid var(--mm-border);
  background: var(--mm-surface);
  border-radius: 18px;
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
}
.mm-directory-empty p {
  flex-basis: 100%;
  margin-top: 0;
}
@media (max-width: 650px) {
  .mm-inbox-count {
    display: inline-grid;
    place-items: center;
    min-width: 22px;
    height: 22px;
    padding: 0 4px;
    border-radius: 20px;
    background: var(--mm-link);
    color: var(--mm-bg);
    font-size: 0.75rem;
    font-weight: 700;
  }
}
.mm-ranking-loading {
  margin-bottom: 12px;
}
.mm-ranking-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 32px;
}
.mm-ranking-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.mm-ranking-actions button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.mm-ranking-success {
  padding: 12px 16px;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  color: var(--mm-link);
}
.mm-ranking-heading h1 {
  margin: 4px 0 10px;
}
.mm-ranking-eyebrow {
  color: var(--mm-muted);
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-size: 0.75rem;
}
.mm-ranking-columns {
  display: block;
}
.mm-section-title small {
  color: var(--mm-muted);
  font-size: 0.65em;
}
.mm-ranking-side {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.mm-ranking-list,
.mm-ranking-create {
  min-width: 0;
}
.mm-ranking-create {
  padding: 0;
}
.mm-ranking-create form {
  display: grid;
  gap: 14px;
}
.mm-ranking-create h2,
.mm-ranking-list h2 {
  margin-top: 0;
}
.mm-ranking-create p {
  line-height: 1.6;
}
.mm-ranking-list ul {
  list-style: none;
  padding: 0;
  margin: 16px 0;
  display: grid;
  gap: 20px;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}
.mm-ranking-card.mm-archived {
  border-style: dashed;
}
.mm-archived-label {
  color: var(--mm-muted);
}
.mm-ranking-card {
  position: relative;
  display: flex;
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  box-shadow: var(--mm-shadow-panel);
  overflow: hidden;
  min-width: 0;
  transition:
    transform 0.18s ease,
    border-color 0.18s ease;
}
@media (hover: hover) and (pointer: fine) {
  .mm-ranking-card:hover {
    transform: translateY(-4px);
    border-color: var(--mm-link);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mm-ranking-card.mm-archived {
    border-style: dashed;
  }
  .mm-archived-label {
    color: var(--mm-muted);
  }
  .mm-ranking-card {
    transition: none;
  }
  .mm-ranking-card:hover {
    transform: none;
  }
}
.mm-ranking-link {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  cursor: pointer;
  color: inherit;
  text-decoration: none;
}
.mm-ranking-link:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-inset);
}
.mm-collection-favorite {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  background: rgba(15, 18, 24, 0.82);
  color: white;
  cursor: pointer;
}
.mm-collection-favorite[aria-pressed='true'] {
  color: #ffd35e;
}
.mm-collection-favorite:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
.mm-collection-favorite:disabled {
  cursor: wait;
  opacity: 0.7;
}
.mm-ranking-copy {
  flex: 1 1 auto;
  align-content: start;
  padding: 20px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
.mm-ranking-copy .mm-ranking-tags {
  grid-column: 1/-1;
  margin: 0;
}
.mm-ranking-name {
  display: inline-block;
  font-size: 1.15rem;
  font-weight: 700;
  overflow-wrap: anywhere;
  color: var(--mm-text);
}
.mm-ranking-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}
.mm-ranking-tags span {
  padding: 5px 10px;
  border: 1px solid var(--mm-border);
  border-radius: 20px;
  font-size: 0.8rem;
}
.mm-ranking-hint,
.mm-ranking-empty {
  color: var(--mm-muted);
}
.mm-input {
  width: 100%;
  min-width: 0;
  padding: 12px;
  background: var(--mm-surface);
  color: var(--mm-text);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
}
@media (max-width: 1000px) {
  .mm-ranking-heading h1 {
    font-size: clamp(1.65rem, 6vw, 2.5rem);
  }
}
</style>
