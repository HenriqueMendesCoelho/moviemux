<template>
  <div class="mm-watchlist-menu">
    <p v-if="!watchlists?.length">{{ t('catalog.createList') }}</p>
    <button
      v-for="list in watchlists"
      :key="list.id"
      type="button"
      class="mm-button"
      :disabled="disableList(list)"
      :aria-busy="Boolean(pendingMembership[list.id])"
      @click="emit('addMovie', list.id)"
    >
      <span class="mm-watchlist-name">{{ list.name }}</span>
      <span v-if="alreadyAdded(list)" class="mm-watchlist-added"
        >✓ {{ t('catalog.alreadyAdded') }}</span
      >
      <span v-else-if="list.movies_wishlists?.length >= 100" class="mm-watchlist-added">{{
        t('catalog.listFull')
      }}</span>
      <span v-else-if="pendingMembership[list.id]" class="mm-watchlist-added">{{
        t('catalog.savingToList')
      }}</span>
    </button>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { useUserStore } from 'src/core/stores/UserStore';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';
import type { MovieResultResponseTmdb } from 'src/core/types/movie/MovieType';
const props = defineProps<{
  movie: MovieResultResponseTmdb['results'][number] | number;
  watchlists: WatchlistType[];
  disabled?: boolean;
  pendingMembership?: Record<string, boolean>;
}>();
const user = useUserStore();
const pendingMembership = computed(() => props.pendingMembership ?? {});
const emit = defineEmits<{ addMovie: [id: string] }>();
function alreadyAdded(list: WatchlistType) {
  const id = typeof props.movie === 'number' ? props.movie : props.movie.id;
  return list.movies_wishlists?.some((movie) => movie.tmdb_id === id);
}
function disableList(list: WatchlistType) {
  return (
    props.disabled ||
    pendingMembership.value[list.id] ||
    !user.user.isLoged ||
    list.user.id !== user.user.id ||
    alreadyAdded(list) ||
    list.movies_wishlists?.length >= 100
  );
}
</script>
<style scoped>
.mm-watchlist-menu {
  display: flex;
  gap: 0.5rem;
  flex-direction: column;
}
.mm-watchlist-menu button {
  text-align: left;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  min-height: 44px;
  gap: 4px 8px;
}
.mm-watchlist-name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-watchlist-added {
  white-space: nowrap;
  flex: 0 0 auto;
  font-size: 0.75rem;
  color: var(--mm-muted);
}
</style>
