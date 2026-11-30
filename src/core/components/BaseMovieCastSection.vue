<template>
  <section v-if="validId && user.user.isLoged" class="mm-film-cast" :aria-busy="loading">
    <header class="mm-film-cast-header">
      <h3>
        {{ t('components.cast') }} <small v-if="credits">{{ n(credits.cast.length) }}</small>
      </h3>
      <button
        v-if="credits && (credits.cast.length || credits.crew.length)"
        type="button"
        class="mm-button mm-cast-full"
        @click="showFull = true"
      >
        {{ t('components.viewCast') }}
        <BaseIcon name="chevron-right" />
      </button>
    </header>
    <p v-if="loading" role="status" class="mm-muted">{{ t('components.loadingCast') }}</p>
    <div v-else-if="error" class="mm-cast-preview-status" role="alert">
      <p>{{ t('components.castError') }}</p>
      <button type="button" class="mm-button" @click="load">{{ t('components.retry') }}</button>
    </div>
    <div v-else-if="credits?.cast.length" class="mm-cast-preview-grid">
      <figure v-for="(person, index) in credits.cast.slice(0, 6)" :key="person.name + ':' + index">
        <BasePersonPortrait :src="image(person.profile_path)" :name="person.name" />
        <figcaption>
          <strong>{{ person.name }}</strong>
          <small>{{ person.character || t('components.characterUnknown') }}</small>
        </figcaption>
      </figure>
    </div>
    <p v-else-if="credits" class="mm-muted">{{ t('components.noCast') }}</p>
    <BaseDialogCast v-if="showFull && validId" v-model="showFull" :movie-id="validId" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuntimeConfig } from '#imports';
import KitService from 'src/core/services/KitService';
import { useUserStore } from 'src/core/stores/UserStore';
import { tmdbImageUrl } from 'src/modules/movie/utils/MovieStateUtils';
import type { Credits } from 'src/core/types/movie/MovieType';
import BaseDialogCast from './BaseDialogCast.vue';
import BaseIcon from './BaseIcon.vue';
import BasePersonPortrait from './BasePersonPortrait.vue';
const props = defineProps<{ tmdbId?: number | null }>();
const { t, n } = useI18n();
const user = useUserStore();
const imageBase = String(useRuntimeConfig().public.tmdbImageBase || '').replace(/\/$/, '');
const validId = computed(() =>
  typeof props.tmdbId === 'number' && Number.isSafeInteger(props.tmdbId) && props.tmdbId > 0
    ? props.tmdbId
    : undefined,
);
const credits = ref<Credits>();
const loading = ref(false);
const error = ref(false);
const showFull = ref(false);
let generation = 0;
let mounted = false;
function clear() {
  generation++;
  credits.value = undefined;
  loading.value = false;
  error.value = false;
  showFull.value = false;
}
function validNames(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((person) => person && typeof person.name === 'string' && person.name.trim())
  );
}
async function load() {
  const id = validId.value;
  const actor = user.user.generation;
  if (!mounted || !id || !user.user.isLoged || loading.value) return;
  const request = ++generation;
  loading.value = true;
  error.value = false;
  const current = () =>
    mounted &&
    request === generation &&
    validId.value === id &&
    user.user.isLoged &&
    user.user.generation === actor;
  try {
    const result = await KitService.getMovieCredits(id);
    if (!result || !validNames(result.cast) || !validNames(result.crew))
      throw new Error('Invalid credits');
    if (current()) credits.value = result;
  } catch {
    if (current()) error.value = true;
  } finally {
    if (current()) loading.value = false;
  }
}
function image(path?: string | null) {
  return typeof path === 'string' && path ? tmdbImageUrl(imageBase, path, 'w185') : undefined;
}
watch(
  [validId, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  void load();
});
onBeforeUnmount(() => {
  mounted = false;
  clear();
});
</script>

<style scoped>
.mm-film-cast {
  min-width: 0;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 16px;
  padding: clamp(12px, 3vw, 20px);
  margin-top: 1rem;
}
.mm-film-cast-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}
.mm-film-cast-header h3 {
  margin: 0;
  font-size: 1.15rem;
}
.mm-film-cast-header small {
  color: var(--mm-muted);
  font-size: 0.75rem;
  margin-inline-start: 6px;
}
.mm-cast-full {
  min-height: 44px;
  max-width: 100%;
  gap: 6px;
  color: var(--mm-link);
}
.mm-cast-preview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 85px), 1fr));
  gap: 12px;
}
.mm-cast-preview-grid figure {
  min-width: 0;
  margin: 0;
}
.mm-cast-preview-grid figcaption {
  display: grid;
  gap: 3px;
  margin-top: 8px;
  overflow-wrap: anywhere;
  font-size: 0.86rem;
}
.mm-cast-preview-grid small {
  color: var(--mm-muted);
  font-size: 0.75rem;
}
.mm-cast-preview-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.mm-cast-preview-status p {
  margin: 0;
}
@media (min-width: 1000px) {
  .mm-cast-preview-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
</style>
