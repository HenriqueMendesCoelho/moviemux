<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import ResourceCoverImage from '~/core/media-cover/ResourceCoverImage.vue';
import CollectionLibraryService from '../services/CollectionLibraryService';
import { collectionPoster } from '../utils/collectionPoster';

const props = defineProps<{ collectionId: string; generation: string; coverImages?: string[] }>();
const root = ref<HTMLElement>();
const images = ref<string[]>([]);
const customReady = ref(false);
const base = String(useRuntimeConfig().public.tmdbImageBase || '');
let observer: IntersectionObserver | undefined;
let controller: AbortController | undefined;
let epoch = 0;

function load() {
  observer?.disconnect();
  controller?.abort();
  controller = new AbortController();
  const current = ++epoch;
  void CollectionLibraryService.browse(
    props.collectionId,
    { sort: 'ADDED_DESC', page: 1, size: 6 },
    controller.signal,
  )
    .then((page) => {
      if (current !== epoch) return;
      images.value = [...new Set(page.items.map((film) => collectionPoster(film.url_image, base)))]
        .filter(Boolean)
        .slice(0, 4);
    })
    .catch(() => {
      /* Covers are decorative; leave the illustrated fallback visible. */
    });
}

function observe() {
  observer?.disconnect();
  controller?.abort();
  epoch++;
  images.value = [];
  if (props.coverImages !== undefined) {
    images.value = [...new Set(props.coverImages.map((value) => collectionPoster(value, base)))]
      .filter(Boolean)
      .slice(0, 4);
    return;
  }
  if (!root.value) return;
  if (typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    },
    { rootMargin: '100px' },
  );
  observer.observe(root.value);
}
onMounted(observe);
watch(() => [props.collectionId, props.generation, props.coverImages], observe);
onBeforeUnmount(() => {
  epoch++;
  observer?.disconnect();
  controller?.abort();
});
</script>

<template>
  <div
    ref="root"
    class="collection-cover"
    :class="{ 'custom-ready': customReady }"
    aria-hidden="true"
  >
    <div class="cover-icon">
      <svg viewBox="0 0 100 80" fill="none">
        <rect
          x="10"
          y="10"
          width="80"
          height="60"
          rx="8"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <rect
          x="18"
          y="22"
          width="64"
          height="36"
          rx="5"
          fill="currentColor"
          fill-opacity=".12"
          stroke="currentColor"
        />
        <path d="M43 31v18l16-9-16-9Z" fill="currentColor" />
        <path
          d="M19 16h5m6 0h5m6 0h5m6 0h5m6 0h5m6 0h5M19 64h5m6 0h5m6 0h5m6 0h5m6 0h5m6 0h5"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </div>
    <div
      v-if="images.length"
      class="cover-posters"
      :class="`poster-count-${images.length}`"
      :style="{ '--poster-count': images.length }"
    >
      <img
        v-for="url in images"
        :key="url"
        :src="url"
        alt=""
        loading="lazy"
        decoding="async"
        @error="images = images.filter((image) => image !== url)"
      />
    </div>
    <ResourceCoverImage
      class="custom-collection-cover"
      kind="collection"
      :resource-id="collectionId"
      lazy
      @ready="customReady = $event"
    />
  </div>
</template>

<style scoped>
.collection-cover {
  flex: 0 0 146px;
  position: relative;
  display: grid;
  place-items: center;
  height: 146px;
  overflow: hidden;
  isolation: isolate;
  color: var(--mm-link);
  background:
    radial-gradient(ellipse at 50% 80%, #00f6ff18, transparent 80%),
    linear-gradient(145deg, var(--mm-raised), var(--mm-bg));
  border-bottom: 1px solid var(--mm-border);
}
.collection-cover.custom-ready {
  flex-basis: auto;
  height: auto;
  aspect-ratio: 16/9;
}
.custom-collection-cover {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}
.cover-icon {
  position: absolute;
  width: 98px;
  opacity: 0.65;
}
.cover-posters {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(var(--poster-count), minmax(0, 1fr));
  gap: 2px;
  background: var(--mm-bg);
}
.cover-posters.poster-count-1 {
  grid-template-columns: 1fr;
}
.cover-posters.poster-count-1 img {
  object-position: center 34%;
}
.cover-posters.poster-count-3 {
  grid-template-columns: 1.35fr 1fr 1fr;
}
.cover-posters::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 55%, rgba(0, 0, 0, 0.45));
  pointer-events: none;
}
.cover-posters img {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--mm-raised);
  object-fit: cover;
  object-position: center 30%;
}
</style>
