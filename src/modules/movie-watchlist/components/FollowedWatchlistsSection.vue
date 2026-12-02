<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseIcon from 'src/core/components/BaseIcon.vue';
import { useUserStore } from 'src/core/stores/UserStore';
import { WatchlistFollowService } from '../services/WatchlistFollowService';
import type { FollowedWatchlist } from '../follow-contract';
const { t } = useI18n();
const nuxt = useNuxtApp();
const user = useUserStore();
const items = ref<FollowedWatchlist[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const error = ref(false);
const account = computed(() =>
  JSON.stringify([user.user.id, user.user.generation, user.user.isLoged]),
);
let generation = 0;
let mounted = false;
async function load(append = false) {
  if (!mounted || !user.user.isLoged || (append && (loading.value || !cursor.value))) return;
  const scope = account.value;
  const version = ++generation;
  const after = append ? cursor.value! : undefined;
  loading.value = true;
  error.value = false;
  if (!append) {
    items.value = [];
    cursor.value = null;
  }
  const current = () => mounted && scope === account.value && version === generation;
  try {
    const page = await nuxt.runWithContext(() => WatchlistFollowService.page(after));
    if (!current()) return;
    const existing = append ? items.value : [];
    const seen = new Set(existing.map((row) => row.id));
    items.value = [...existing, ...page.items.filter((row) => !seen.has(row.id))];
    cursor.value = page.next_cursor;
  } catch {
    if (current()) {
      items.value = [];
      cursor.value = null;
      error.value = true;
    }
  } finally {
    if (current()) loading.value = false;
  }
}
function refreshOnFocus() {
  if (document.visibilityState === 'visible') void load();
}
onMounted(() => {
  mounted = true;
  void load();
  window.addEventListener('focus', refreshOnFocus);
  document.addEventListener('visibilitychange', refreshOnFocus);
});
onBeforeUnmount(() => {
  mounted = false;
  generation++;
  window.removeEventListener('focus', refreshOnFocus);
  document.removeEventListener('visibilitychange', refreshOnFocus);
});
watch(account, () => {
  generation++;
  items.value = [];
  cursor.value = null;
  error.value = false;
  loading.value = false;
  void load();
});
</script>
<template>
  <section class="mm-followed-section" :aria-label="t('library.followedLists')">
    <div v-if="items.length" class="mm-followed-grid">
      <article v-for="item in items" :key="item.id" class="mm-followed-card">
        <div class="mm-followed-icon"><BaseIcon name="grid" /></div>
        <div class="mm-followed-content">
          <h2>
            <router-link :to="{ name: 'movie-watchlist-id', params: { id: item.id } }">{{
              item.name
            }}</router-link>
          </h2>
          <p>
            {{ t('library.followedOwner', { name: item.owner_name }) }} ·
            {{ t('library.movieCount', item.movie_count) }}
          </p>
          <span class="mm-followed-state"
            ><BaseIcon :name="item.muted ? 'eye-off' : 'check'" />{{
              t(item.muted ? 'library.followMuted' : 'library.followNotifications')
            }}</span
          >
        </div>
        <router-link
          :to="{ name: 'movie-watchlist-id', params: { id: item.id } }"
          class="mm-followed-link"
          :aria-label="t('library.openNamedList', { name: item.name })"
          ><BaseIcon name="chevron-right"
        /></router-link>
      </article>
    </div>
    <p v-if="loading" role="status" class="mm-followed-note">{{ t('library.followedLoading') }}</p>
    <p v-else-if="error" role="alert" class="mm-followed-note">
      {{ t('library.followedFailed') }}
      <button type="button" class="mm-button" @click="load()">{{ t('library.retry') }}</button>
    </p>
    <p v-else-if="!items.length" class="mm-followed-note">{{ t('library.noFollowedLists') }}</p>
    <button
      v-if="cursor"
      type="button"
      class="mm-button mm-followed-more"
      :disabled="loading"
      @click="load(true)"
    >
      {{ t('library.followedMore') }}
    </button>
  </section>
</template>
<style scoped>
.mm-followed-section {
  margin-top: 24px;
}
.mm-followed-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 12px;
}
.mm-followed-card {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  background: linear-gradient(145deg, var(--mm-tint), transparent 75%), var(--mm-glass);
  box-shadow: var(--mm-shadow-panel);
}
.mm-followed-icon,
.mm-followed-link {
  min-height: 44px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--mm-tint);
  color: var(--mm-text);
}
.mm-followed-link:hover {
  background: var(--mm-raised);
}
.mm-followed-content {
  min-width: 0;
}
.mm-followed-content h2 {
  font-size: 1rem;
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-followed-content h2 a {
  color: inherit;
  text-decoration: none;
}
.mm-followed-content p,
.mm-followed-note {
  color: var(--mm-muted);
  font-size: 0.85rem;
  margin: 6px 0 0;
  overflow-wrap: anywhere;
}
.mm-followed-state {
  display: flex;
  gap: 5px;
  align-items: center;
  font-size: 0.73rem;
  color: var(--mm-muted);
  margin-top: 8px;
}
.mm-followed-state svg {
  width: 14px;
  height: 14px;
}
.mm-followed-more {
  margin-top: 16px;
  min-height: 44px;
}
</style>
