<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PublicCollectionService, {
  type PublicCollectionSummary,
} from '../services/PublicCollectionService';
import ResourceCoverImage from '~/core/media-cover/ResourceCoverImage.vue';
import BaseToolbarSearch from '~/core/components/BaseToolbarSearch.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import LanguageSelector from '~/core/i18n/LanguageSelector.vue';

const { t } = useI18n();
const draft = ref('');
const query = ref('');
const items = ref<PublicCollectionSummary[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const failed = ref(false);
let epoch = 0;
let controller: AbortController | undefined;
function clear() {
  epoch++;
  controller?.abort();
  items.value = [];
  cursor.value = null;
  loading.value = false;
  failed.value = false;
}
async function load(more = false) {
  if (loading.value || (more && !cursor.value)) return;
  if (!more) clear();
  const started = epoch;
  const request = new AbortController();
  controller = request;
  const after = more ? cursor.value : null;
  loading.value = true;
  failed.value = false;
  try {
    const page = await PublicCollectionService.directory(query.value, after, request.signal);
    if (started !== epoch || request.signal.aborted) return;
    items.value = more ? [...items.value, ...page.items] : page.items;
    cursor.value = page.next_cursor;
  } catch {
    if (started === epoch && !request.signal.aborted) failed.value = true;
  } finally {
    if (started === epoch) loading.value = false;
  }
}
function search() {
  query.value = draft.value.trim();
  clear();
  void load();
}
function clearSearch() {
  draft.value = '';
  search();
}
function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) {
    clear();
    void load();
  }
}
onMounted(() => {
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', onPageShow);
  void load();
});
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', clear);
  window.removeEventListener('pageshow', onPageShow);
  clear();
});
</script>
<template>
  <main class="mm-public-directory" :aria-busy="loading">
    <header class="mm-public-directory-header">
      <div>
        <NuxtLink to="/movies/collections" no-prefetch class="mm-contextual-back"
          ><BaseIcon name="chevron-left" />{{ t('publicCollection.back') }}</NuxtLink
        >
        <h1>{{ t('publicCollection.discoverTitle') }}</h1>
        <p>{{ t('publicCollection.discoverHint') }}</p>
      </div>
      <LanguageSelector />
    </header>
    <form class="mm-browse-toolbar" @submit.prevent="search">
      <BaseToolbarSearch
        id="public-directory-search"
        :label="t('publicCollection.search')"
        :has-value="!!draft"
        :clear-label="t('catalog.clearSearch')"
        @clear="clearSearch"
      >
        <input
          id="public-directory-search"
          v-model="draft"
          class="mm-toolbar-search-input"
          type="search"
          maxlength="100"
          :placeholder="t('publicCollection.search')"
        />
      </BaseToolbarSearch>
      <button type="submit" class="mm-button mm-button-primary">
        {{ t('publicCollection.searchAction') }}
      </button>
    </form>
    <p v-if="loading" role="status">{{ t('publicCollection.loading') }}</p>
    <p v-if="failed" role="alert">
      {{ t('publicCollection.loadError') }}
      <button class="mm-button" type="button" @click="load(Boolean(items.length && cursor))">
        {{ t('publicCollection.retry') }}
      </button>
    </p>
    <p v-if="!loading && !failed && !items.length" class="mm-muted">
      {{ t('publicCollection.discoverEmpty') }}
    </p>
    <ul class="mm-public-directory-list">
      <li v-for="item in items" :key="item.ranking_id" class="mm-glass-panel">
        <div>
          <ResourceCoverImage
            kind="collection"
            :resource-id="item.ranking_id"
            public
            class="mm-public-directory-cover"
          />
          <BaseIcon name="grid" />
          <h2>{{ item.ranking_name || t('publicCollection.unnamed') }}</h2>
        </div>
        <NuxtLink
          :to="`/public/movies/collections/${item.ranking_id}`"
          class="mm-button"
          no-prefetch
          >{{ t('publicCollection.view') }}</NuxtLink
        >
        <NuxtLink
          :to="`/movies/collections/${item.ranking_id}/join`"
          class="mm-button mm-button-primary"
          no-prefetch
          >{{ t('publicCollection.join') }}</NuxtLink
        >
      </li>
    </ul>
    <button
      v-if="cursor && !failed"
      type="button"
      class="mm-button"
      :disabled="loading"
      @click="load(true)"
    >
      {{ t('publicCollection.more') }}
    </button>
  </main>
</template>
<style scoped>
.mm-public-directory-cover:not(.mm-custom-cover-ready) {
  display: none;
}
.mm-public-directory-cover:deep(img) {
  max-width: 110px;
  border-radius: 8px;
}
.mm-public-directory {
  width: min(100% - 32px, 1020px);
  min-height: 100dvh;
  margin: 0 auto;
  padding: clamp(24px, 5vw, 68px) 0;
}
.mm-public-directory-header {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: flex-start;
  margin-bottom: 24px;
}
.mm-public-directory-header h1 {
  margin: 12px 0 0;
}
.mm-public-directory-header p {
  color: var(--mm-muted);
  line-height: 1.6;
}
.mm-public-directory-list {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 12px;
}
.mm-public-directory-list li {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid var(--mm-border);
  min-width: 0;
}
.mm-public-directory-list li div {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--mm-link);
}
.mm-public-directory-list li a {
  min-height: 44px;
  justify-content: center;
  white-space: nowrap;
}
.mm-public-directory-list h2 {
  margin: 0;
  font-size: 1rem;
  color: var(--mm-text);
  overflow-wrap: anywhere;
}
@media (max-width: 600px) {
  .mm-public-directory-header {
    flex-direction: column-reverse;
  }
  .mm-public-directory-list li {
    flex-wrap: wrap;
  }
  .mm-public-directory-list li div {
    flex: 1 1 100%;
  }
  .mm-public-directory-list li a {
    flex: 1 1 0;
  }
}
@media (max-width: 420px) {
  .mm-public-directory-list li a {
    flex: 1 1 100%;
  }
}
</style>
