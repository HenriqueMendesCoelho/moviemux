<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseMultiSelect from '~/core/components/BaseMultiSelect.vue';
import MovieService from '~/modules/movie/services/MovieService';
import library from '../services/CollectionLibraryService';
import service from '../services/AdminCatalogEditService';
import {
  catalogEditInput,
  catalogTextFields,
  type CatalogEditDetail,
  type CatalogEditInput,
} from '../utils/adminCatalogEditContract';
const props = defineProps<{ rankingId: string; entryId: string }>();
const { t } = useI18n();
const user = useUserStore();
const detail = ref<CatalogEditDetail>();
const draft = ref<CatalogEditInput>();
const allGenres = ref<{ id: number; name: string }[]>([]);
const loading = ref(false),
  saving = ref(false),
  error = ref(false),
  saved = ref(false);
const href = computed(() => `/movies/collections/${props.rankingId}/films/${props.entryId}`);
const options = computed(() => allGenres.value.map((g) => ({ value: g.id, label: g.name })));
const fieldLabels = {
  portuguese_title: 'portugueseTitle',
  english_title: 'englishTitle',
  original_title: 'originalTitle',
  director: 'director',
  url_image: 'posterUrl',
  portuguese_url_trailer: 'dubbedTrailer',
  english_url_trailer: 'subtitledTrailer',
  description: 'synopsis',
  release_date: 'releaseDate',
  imdb_id: 'imdbId',
} as const;
let generation = 0;
let req: AbortController | undefined;
let mounted = false;
async function load() {
  const scope = ++generation;
  req?.abort();
  const signal = (req = new AbortController()).signal;
  loading.value = true;
  error.value = false;
  saved.value = false;
  detail.value = undefined;
  draft.value = undefined;
  try {
    if (!user.isAdmin || !user.user.isLoged) throw new Error('No access');
    const entry = await library.detail(props.rankingId, props.entryId, signal);
    const [result, genres] = await Promise.all([
      service.read(entry.film.movie_id, signal),
      MovieService.getMoviesGenres(),
    ]);
    if (scope !== generation || signal.aborted) return;
    detail.value = result;
    draft.value = {
      ...(Object.fromEntries(catalogTextFields.map((field) => [field, result[field]])) as Record<
        (typeof catalogTextFields)[number],
        string | null
      >),
      runtime: result.runtime,
      genres: result.genres.map((g) => g.id),
    };
    allGenres.value = genres;
  } catch {
    if (scope === generation && !signal.aborted) error.value = true;
  } finally {
    if (scope === generation && !signal.aborted) loading.value = false;
  }
}
async function save() {
  if (!detail.value || !draft.value || saving.value || !user.isAdmin || error.value) return;
  const scope = generation;
  saving.value = true;
  saved.value = false;
  try {
    const normalized = { ...draft.value };
    for (const field of catalogTextFields) normalized[field] = normalized[field]?.trim() || null;
    const result = await service.update(detail.value.id, catalogEditInput(normalized));
    if (scope !== generation) return;
    detail.value = result;
    saved.value = true;
  } catch {
    if (scope === generation) error.value = true;
  } finally {
    if (scope === generation) saving.value = false;
  }
}
watch(
  [() => props.rankingId, () => props.entryId, () => user.user.generation, () => user.user.isLoged],
  () => {
    generation++;
    req?.abort();
    detail.value = undefined;
    draft.value = undefined;
    saving.value = false;
    if (mounted) void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  void load();
});
onBeforeUnmount(() => {
  mounted = false;
  generation++;
  req?.abort();
});
</script>
<template>
  <BaseContainerMain>
    <NuxtLink :to="href" class="mm-contextual-back"
      ><BaseIcon name="chevron-left" />{{ t('rankingDetail.backToFilms') }}</NuxtLink
    >
    <h1>{{ t('rankingDetail.globalEdit') }}</h1>
    <p class="mm-muted">{{ t('rankingDetail.globalEditHelp') }}</p>
    <p v-if="loading" role="status">{{ t('rankingDetail.loading') }}</p>
    <div v-if="error" role="alert">
      <p>{{ t('rankingDetail.globalEditFailed') }}</p>
      <button class="mm-button" :disabled="loading || saving" @click="load">
        {{ t('library.refresh') }}
      </button>
    </div>
    <form v-if="draft && detail" class="mm-global-edit" @submit.prevent="save">
      <label>{{ t('catalog.movie.tmdbId') }}<input :value="detail.tmdb_id" readonly /></label>
      <label
        v-for="key in catalogTextFields"
        :key="key"
        :class="{ 'mm-full': key === 'description' || key === 'url_image' }"
      >
        {{ t('catalog.movie.' + fieldLabels[key]) }}
        <textarea v-if="key === 'description'" v-model="draft[key]" rows="5" />
        <input v-else v-model="draft[key]" :type="key === 'release_date' ? 'date' : 'text'" />
      </label>
      <label
        >{{ t('catalog.movie.runtime')
        }}<input v-model.number="draft.runtime" type="number" min="1" max="999"
      /></label>
      <BaseMultiSelect
        v-model="draft.genres"
        class="mm-full"
        :label="t('catalog.movie.genres')"
        :options="options"
      />
      <div class="mm-full mm-edit-actions">
        <NuxtLink :to="href" class="mm-button">{{ t('library.cancel') }}</NuxtLink>
        <button class="mm-button mm-button-primary" :disabled="saving || error" type="submit">
          {{ saving ? t('library.saving') : t('catalog.movie.save') }}
        </button>
        <p v-if="saved" role="status">{{ t('catalog.movie.movieSaved') }}</p>
      </div>
    </form>
  </BaseContainerMain>
</template>
<style scoped>
.mm-global-edit {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  padding: 24px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 18px;
}
.mm-global-edit label {
  display: grid;
  gap: 8px;
  font-size: 0.9rem;
  min-width: 0;
}
.mm-global-edit input,
.mm-global-edit textarea {
  font: inherit;
  color: var(--mm-text);
  background: var(--mm-bg);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  padding: 10px;
  min-height: 44px;
  width: 100%;
  box-sizing: border-box;
}
.mm-full {
  grid-column: 1/-1;
}
.mm-edit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
@media (max-width: 600px) {
  .mm-global-edit {
    grid-template-columns: 1fr;
    padding: 16px;
  }
}
</style>
