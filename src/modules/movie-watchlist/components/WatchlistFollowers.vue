<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import MiniProfileName from '~/modules/profile/mini-profile/components/MiniProfileName.vue';
import BaseModal from '~/core/components/BaseModal.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { WatchlistFollowService } from '../services/WatchlistFollowService';
import type { WatchlistFollower } from '../follow-contract';

const props = defineProps<{ listId: string; disabled: boolean }>();
const user = useUserStore();
const { t } = useI18n();
const nuxt = useNuxtApp();
const opened = ref(false);
const rows = ref<WatchlistFollower[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const error = ref(false);
const scope = computed(() =>
  JSON.stringify([props.listId, user.user.id, user.user.generation, user.user.isLoged]),
);
let revision = 0;
function reset() {
  revision++;
  rows.value = [];
  cursor.value = null;
  loading.value = false;
  error.value = false;
}
async function load(append = false) {
  if (!opened.value || !user.user.isLoged || loading.value || (append && !cursor.value)) return;
  const key = scope.value;
  const generation = ++revision;
  const current = () => opened.value && key === scope.value && generation === revision;
  loading.value = true;
  error.value = false;
  try {
    const page = await nuxt.runWithContext(() =>
      WatchlistFollowService.followers(props.listId, append ? cursor.value! : undefined),
    );
    if (!current()) return;
    rows.value = [...(append ? rows.value : []), ...page.items];
    cursor.value = page.next_cursor;
  } catch {
    if (current()) {
      rows.value = [];
      cursor.value = null;
      error.value = true;
    }
  } finally {
    if (current()) loading.value = false;
  }
}
watch(
  opened,
  (value) => {
    reset();
    if (value) void load();
  },
  { flush: 'sync' },
);
watch(
  scope,
  () => {
    opened.value = false;
    reset();
  },
  { flush: 'sync' },
);
onBeforeUnmount(reset);
</script>

<template>
  <button type="button" class="mm-button" :disabled="disabled" @click="opened = true">
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      aria-hidden="true"
    >
      <circle cx="9" cy="7" r="3" />
      <path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5v1" />
    </svg>
    {{ t('library.followers') }}
  </button>
  <BaseModal v-model="opened" :title="t('library.followers')">
    <div class="tw:grid tw:gap-3" :aria-busy="loading">
      <p v-if="error" role="alert" class="mm-error">{{ t('library.followersError') }}</p>
      <button v-if="error" type="button" class="mm-button" @click="load()">
        {{ t('library.retry') }}
      </button>
      <p v-else-if="loading && !rows.length" role="status" class="mm-muted">
        {{ t('library.followersLoading') }}
      </p>
      <p v-else-if="!rows.length" role="status" class="mm-muted">
        {{ t('library.followersEmpty') }}
      </p>
      <ul
        v-else
        class="tw:grid tw:gap-2 tw:max-h-[55dvh] tw:overflow-y-auto tw:overscroll-contain tw:list-none tw:p-0 tw:m-0"
      >
        <li
          v-for="row in rows"
          :key="row.id"
          class="tw:flex tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:border-[var(--mm-border)] tw:bg-[var(--mm-control-bg)] tw:p-3 tw:min-w-0"
        >
          <AccountAvatar :name="row.name" :avatar-url="row.avatar_url" class="tw:shrink-0" />
          <MiniProfileName
            class="tw:min-w-0 tw:font-medium"
            :label="row.name"
            :reference="{ kind: 'watchlist-follower', listId, id: row.id }"
            within-dialog
          />
        </li>
      </ul>
      <button
        v-if="cursor && !error"
        type="button"
        class="mm-button tw:w-full"
        :disabled="loading"
        @click="load(true)"
      >
        {{ loading ? t('library.followersLoading') : t('library.followersMore') }}
      </button>
    </div>
  </BaseModal>
</template>
