<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseModal from '~/core/components/BaseModal.vue';
import ranking, { type RankingSummary } from '../services/RankingService';
import preferred from '../services/PreferredCollectionService';

const props = defineProps<{ rankingId: string; name: string }>();
const { t, locale } = useI18n();
const user = useUserStore();
const open = ref(false),
  loading = ref(false),
  error = ref(false),
  query = ref('');
const items = ref<RankingSummary[]>([]);
const favorite = ref<string | null>(null);
const visible = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase(locale.value);
  return items.value
    .filter((item) => !needle || (item.name || '').toLocaleLowerCase(locale.value).includes(needle))
    .sort(
      (a, b) =>
        Number(b.ranking_id === favorite.value) - Number(a.ranking_id === favorite.value) ||
        (b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0) -
          (a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0) ||
        (a.name || '').localeCompare(b.name || '', locale.value),
    );
});
let generation = 0;
let request: AbortController | undefined;
function clear() {
  generation++;
  request?.abort();
  items.value = [];
  favorite.value = null;
  query.value = '';
  loading.value = false;
  error.value = false;
}
async function load() {
  clear();
  if (!open.value || !user.user.isLoged) return;
  const scope = generation;
  const req = new AbortController();
  request = req;
  loading.value = true;
  try {
    const preference = preferred.read().catch(() => null);
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 4; page++) {
      const result = await ranking.list(cursor, req.signal, 100);
      if (scope !== generation || req.signal.aborted) return;
      items.value = [
        ...new Map(
          [...items.value, ...result.items].map((item) => [item.ranking_id, item]),
        ).values(),
      ];
      if (!result.next_cursor || seen.has(result.next_cursor)) break;
      seen.add(result.next_cursor);
      cursor = result.next_cursor;
    }
    const preferredId = await preference;
    if (scope === generation && !req.signal.aborted) favorite.value = preferredId;
  } catch {
    if (scope === generation && !req.signal.aborted) error.value = true;
  } finally {
    if (scope === generation && !req.signal.aborted) loading.value = false;
  }
}
watch(open, (value) => {
  if (value) void load();
  else clear();
});
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    open.value = false;
    clear();
  },
  { flush: 'sync' },
);
onBeforeUnmount(clear);
</script>
<template>
  <button
    class="mm-switcher"
    type="button"
    :aria-label="t('rankings.switchCollection')"
    @click="open = true"
  >
    {{ name }} <BaseIcon name="chevron-down" />
  </button>
  <Teleport to="#teleports">
    <BaseModal v-model="open" :title="t('rankings.switchCollection')" class="mm-switcher-dialog">
      <label
        >{{ t('rankings.searchCollections')
        }}<input v-model="query" type="search" class="mm-switch-search"
      /></label>
      <p v-if="loading" role="status">{{ t('rankings.loading') }}</p>
      <div v-if="error" role="alert">
        {{ t('rankings.loadError') }}
        <button class="mm-button" @click="load">{{ t('rankings.retry') }}</button>
      </div>
      <p v-if="!visible.length && !loading && !error">{{ t('rankings.noMatchingCollections') }}</p>
      <ul class="mm-switch-list">
        <li v-for="item in visible" :key="item.ranking_id">
          <NuxtLink
            :to="'/movies/collections/' + item.ranking_id"
            :aria-current="item.ranking_id === rankingId ? 'page' : undefined"
            @click="open = false"
          >
            <span>{{ item.name || t('rankings.unnamed') }}</span>
            <small v-if="item.ranking_id === favorite">{{ t('rankings.favoriteLabel') }}</small>
            <BaseIcon v-if="item.ranking_id === rankingId" name="check" />
          </NuxtLink>
        </li>
      </ul>
      <NuxtLink to="/movies/collections" class="mm-button" @click="open = false">{{
        t('rankings.title')
      }}</NuxtLink>
    </BaseModal>
  </Teleport>
</template>
<style scoped>
.mm-switcher {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: 100%;
  background: transparent;
  border: 0;
  color: var(--mm-text);
  font: inherit;
  text-align: start;
  padding: 6px 0;
  cursor: pointer;
  overflow-wrap: anywhere;
}
@media (max-width: 760px) {
  .mm-switcher {
    min-width: 44px;
    min-height: 44px;
  }
}
.mm-switcher:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
.mm-switcher-dialog {
  font-size: 0.9375rem;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: normal;
}
.mm-switcher-dialog :deep(.mm-modal-header h2) {
  font-size: 1.5rem;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.02em;
}
.mm-switcher-dialog label {
  display: block;
  font-size: 0.875rem;
  font-weight: 500;
}
.mm-switch-search {
  width: 100%;
  min-height: 44px;
  padding: 10px 12px;
  font-size: 0.9375rem;
  font-weight: 400;
  color: var(--mm-text);
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  margin: 8px 0 14px;
  box-sizing: border-box;
}
.mm-switch-list {
  list-style: none;
  margin: 0 0 16px;
  padding: 0;
  max-height: 45dvh;
  overflow: auto;
  display: grid;
  gap: 6px;
}
.mm-switch-list a {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 44px;
  padding: 10px;
  border-radius: 10px;
  text-decoration: none;
  color: inherit;
  font-size: 0.9375rem;
  font-weight: 500;
  line-height: 1.4;
}
.mm-switch-list a:hover,
.mm-switch-list a[aria-current='page'] {
  background: var(--mm-raised);
}
.mm-switch-list a span {
  flex: 1;
  overflow-wrap: anywhere;
}
.mm-switch-list small {
  color: var(--mm-link);
  font-size: 0.75rem;
  font-weight: 500;
  flex-shrink: 0;
}
.mm-switch-list a :deep(svg) {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
}
.mm-switcher-dialog :deep(> .mm-modal-content > .mm-button) {
  min-height: 44px;
  font-size: 0.875rem;
}
</style>
