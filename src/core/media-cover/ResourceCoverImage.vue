<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import {
  coverEnabled,
  coverPath,
  publicCoverPath,
  validCoverJpeg,
  type CoverKind,
} from './contract';

const props = defineProps<{
  kind: CoverKind;
  resourceId: string;
  public?: boolean;
  shareToken?: string | null;
  revision?: string | null;
  lazy?: boolean;
}>();
const emit = defineEmits<{ ready: [visible: boolean] }>();
const enabled = coverEnabled(useRuntimeConfig().public.coverImagesEnabled);
const user = enabled && !props.public ? useUserStore() : undefined,
  host = ref<HTMLElement>(),
  src = ref('');
let request: AbortController | undefined,
  observer: IntersectionObserver | undefined,
  epoch = 0,
  mounted = false;
function clear() {
  epoch++;
  request?.abort();
  observer?.disconnect();
  if (src.value) URL.revokeObjectURL(src.value);
  src.value = '';
  emit('ready', false);
}
async function load() {
  if (!enabled || !props.resourceId || (!props.public && !user?.user.isLoged)) return;
  const started = epoch,
    controller = new AbortController();
  request = controller;
  try {
    const path = props.public
      ? publicCoverPath(props.resourceId, props.shareToken ?? undefined)
      : coverPath(props.kind, props.resourceId, true);
    const response = await fetch('/api' + path, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      credentials: props.public ? 'omit' : 'same-origin',
      referrerPolicy: 'no-referrer',
      headers: {
        accept: 'image/jpeg',
        ...(props.shareToken ? { 'X-MovieMux-Share': props.shareToken } : {}),
      },
      signal: controller.signal,
    });
    if (response.status !== 200 || response.headers.get('content-type') !== 'image/jpeg') return;
    const data = new Uint8Array(await response.arrayBuffer());
    if (started !== epoch || !validCoverJpeg(data)) return;
    src.value = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    emit('ready', true);
  } catch {
    /* Decorative fallback remains visible. */
  }
}
function visibilityChanged() {
  if (document.visibilityState === 'visible') refresh();
  else clear();
}
function refresh() {
  clear();
  if (!mounted || !enabled) return;
  if (props.lazy && host.value && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect();
          void load();
        }
      },
      { rootMargin: '100px' },
    );
    observer.observe(host.value);
  } else void load();
}
watch(
  () => [
    props.resourceId,
    props.public,
    props.shareToken,
    props.revision,
    user?.user.generation,
    user?.user.isLoged,
  ],
  refresh,
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', visibilityChanged);
  refresh();
});
onBeforeUnmount(() => {
  mounted = false;
  window.removeEventListener('pagehide', clear);
  window.removeEventListener('pageshow', refresh);
  document.removeEventListener('visibilitychange', visibilityChanged);
  clear();
});
</script>
<template>
  <span
    ref="host"
    class="mm-custom-cover"
    :class="{ 'mm-custom-cover-ready': Boolean(src) }"
    aria-hidden="true"
  >
    <img v-if="src" :src="src" alt="" decoding="async" draggable="false" @error="clear" />
  </span>
</template>
<style scoped>
.mm-custom-cover {
  display: block;
  overflow: hidden;
}
.mm-custom-cover img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  aspect-ratio: 16/9;
}
</style>
