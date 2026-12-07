<template>
  <BaseContainerMain
    ><header class="mm-library-heading">
      <div>
        <span class="mm-eyebrow">{{ t('library.library') }}</span>
        <h1>{{ t(section === 'owned' ? 'library.myLists' : 'library.followedLists') }}</h1>
        <p>
          {{ t(section === 'owned' ? 'library.organizeWatch' : 'library.followedHelp') }}
          <span v-if="section === 'owned' && (!loading || watchlists.length)">{{
            t('library.listCount', { count: watchlists.length })
          }}</span>
        </p>
      </div>
      <MovieWatchlistBtnCreate
        v-if="section === 'owned'"
        :at-limit="!loading && !loadError && watchlists.length >= 30"
        @ok="reload"
      />
    </header>
    <div class="mm-list-tabs" role="group" :aria-label="t('library.listSections')">
      <button
        type="button"
        class="mm-button"
        :aria-pressed="section === 'owned'"
        @click="section = 'owned'"
      >
        {{ t('library.myLists') }}
      </button>
      <button
        type="button"
        class="mm-button"
        :aria-pressed="section === 'followed'"
        @click="section = 'followed'"
      >
        {{ t('library.followedLists') }}
      </button>
    </div>
    <FollowedWatchlistsSection v-if="section === 'followed'" />
    <template v-else>
      <div class="mm-list-grid" v-if="watchlists.length">
        <MovieWatchlistCard
          v-for="list in watchlists"
          :key="list.id"
          :wishlist="list"
          :disabled="deleting"
          @copy-url="copyWatchlistUrl(list.id)"
          @delete="openDialogConfirm(list)"
        />
      </div>
      <WatchlistLoadingState v-else-if="loading" />
      <p v-else-if="loadError" role="alert">
        {{ t('library.loadListsFailed') }}
        <button class="mm-button" @click="reload">{{ t('library.retry') }}</button>
      </p>
      <p v-else class="mm-empty">
        {{ t('library.emptyLibrary') }}
      </p>
    </template>
    <BaseConfirmDialog
      :key="userStore.user.id"
      ref="confirmDialogRef"
      @ok="deleteWatchlist()"
      @cancel="watchlistIdToDelete = ''"
  /></BaseContainerMain>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useUserStore } from 'src/core/stores/UserStore';
import { copyWatchlistLink } from '../utils/watchlistShareLink';

import BaseContainerMain from 'src/core/components/BaseContainerMain.vue';

import BaseConfirmDialog from 'src/core/components/BaseConfirmDialog.vue';
import MovieWatchlistBtnCreate from '../components/MovieWatchlistBtnCreate.vue';
import WatchlistLoadingState from '../components/WatchlistLoadingState.vue';
import MovieWatchlistCard from '../components/MovieWatchlistCard.vue';
import FollowedWatchlistsSection from '../components/FollowedWatchlistsSection.vue';

import { showSuccess, showError } from 'src/core/utils/NotificationUtils';
import MovieWatchlistService from '../services/MovieWatchlistService';
import { useMovieWatchlistStore } from '../stores/MovieWatchlistStore';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';
import { hideLoading, showLoading } from 'src/core/utils/LoadingUtils';

const watchlistStore = useMovieWatchlistStore();
const userStore = useUserStore();
const section = ref<'owned' | 'followed'>('owned');
const deleting = ref(false);
const loading = ref(true);
const loadError = ref(false);
let generation = 0;
let disposed = false;
let deleteAccount = '';
onBeforeUnmount(() => {
  disposed = true;
});
watch(
  () => userStore.user.id,
  () => {
    section.value = 'owned';
    watchlistIdToDelete.value = '';
    deleteAccount = '';
  },
);
const watchlists = computed(() =>
  watchlistStore.watchlists.filter((list) => list.user.id === userStore.user.id),
);

const watchlistIdToDelete = ref<string>('');
const confirmDialogRef = ref<InstanceType<typeof BaseConfirmDialog>>();

onMounted(reload);
watch(
  () => userStore.user.id,
  () => {
    generation++;
    deleting.value = false;
    void reload();
  },
);
async function reload() {
  const version = ++generation;
  loading.value = true;
  loadError.value = false;
  const result = await watchlistStore.getWatchlists();
  if (!disposed && version === generation) {
    loading.value = false;
    loadError.value = !result;
  }
}

async function copyWatchlistUrl(id?: string) {
  if (!id) return;
  const account = userStore.user.id;
  const list = watchlists.value.find((candidate) => candidate.id === id);
  const current = () =>
    !disposed &&
    !loading.value &&
    !loadError.value &&
    userStore.user.isLoged &&
    userStore.user.id === account &&
    watchlists.value.some((candidate) => candidate.id === id && candidate.shareable === true);
  if (!current()) return;
  const copied = await copyWatchlistLink(list, current);
  if (current()) {
    if (copied) showSuccess(() => t('library.linkCopied'));
    else showError(() => t('library.copyLinkFailed'));
  }
}
function openDialogConfirm(watchlist: WatchlistType) {
  if (deleting.value || !userStore.user.isLoged || watchlist.user.id !== userStore.user.id) return;
  deleteAccount = userStore.user.id;
  watchlistIdToDelete.value = watchlist.id;
  confirmDialogRef.value?.show({
    message: () => t('library.deleteNamed', { name: watchlist.name }),
    focus: 'cancel',
    title: () => t('library.confirmDelete'),
    ok: () => t('library.yes'),
  });
}
async function deleteWatchlist() {
  const id = watchlistIdToDelete.value;
  const account = deleteAccount;
  watchlistIdToDelete.value = '';
  const target = watchlistStore.watchlists.find((list) => list.id === id);
  if (
    deleting.value ||
    !target ||
    !userStore.user.isLoged ||
    target.user.id !== userStore.user.id ||
    account !== userStore.user.id
  )
    return;
  deleting.value = true;
  try {
    showLoading();
    await MovieWatchlistService.deleteWatchlist(id);
    if (disposed || account !== userStore.user.id) return;
    watchlistStore.watchlists = watchlistStore.watchlists.filter((list) => list.id !== id);
    showSuccess('library.deleted');
  } catch {
    if (!disposed && account === userStore.user.id) showError('library.deleteFailed');
  } finally {
    hideLoading();
    if (!disposed) deleting.value = false;
  }
}
</script>

<style scoped>
.mm-library-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 8px 0 20px;
}
.mm-library-heading h1 {
  font-size: clamp(1.7rem, 3vw, 2.25rem);
  line-height: 1.15;
  margin: 8px 0;
  letter-spacing: -0.035em;
}
.mm-library-heading p {
  color: var(--mm-muted);
  font-size: 0.9rem;
  margin: 0;
}
.mm-library-heading p span {
  display: inline-block;
  margin-left: 8px;
  padding-left: 12px;
  border-left: 1px solid var(--mm-border);
}
@media (max-width: 600px) {
  .mm-library-heading {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .mm-library-heading p span {
    margin: 8px 0 0;
    border: 0;
    padding: 0;
    display: block;
  }
}

.mm-list-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.mm-list-tabs button {
  min-height: 44px;
}
.mm-list-tabs button[aria-pressed='true'] {
  background: var(--mm-tint);
  border-color: var(--mm-tint-border);
}
.mm-list-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 22px;
  margin-top: 24px;
}
.mm-list-grid > a {
  color: inherit;
  text-decoration: none;
}
</style>
