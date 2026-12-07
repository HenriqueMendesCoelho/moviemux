<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import {
  coverEnabled,
  coverPath,
  publicCoverPath,
  validCoverJpeg,
  type CoverKind,
} from './contract';
import { desktopCoverEligible } from './enhance';

const props = defineProps<{
  kind: CoverKind;
  resourceId: string;
  public?: boolean;
  shareToken?: string | null;
  revision?: string | null;
  lazy?: boolean;
  enhance?: boolean;
}>();
const emit = defineEmits<{ ready: [visible: boolean] }>();
const enabled = coverEnabled(useRuntimeConfig().public.coverImagesEnabled);
const user = enabled && !props.public ? useUserStore() : undefined;
const host = ref<HTMLElement>(),
  src = ref(''),
  enhanced = ref(''),
  enhancementReady = ref(false);
let request: AbortController | undefined,
  observer: IntersectionObserver | undefined,
  worker: Worker | undefined,
  workerTimer: ReturnType<typeof setTimeout> | undefined,
  media: MediaQueryList | undefined,
  currentBytes: Uint8Array | undefined,
  currentBlob: Blob | undefined,
  pendingUrl = '',
  epoch = 0,
  mounted = false,
  active = true;

function cancelEnhancement() {
  worker?.terminate();
  worker = undefined;
  if (workerTimer !== undefined) clearTimeout(workerTimer);
  workerTimer = undefined;
  if (enhanced.value) URL.revokeObjectURL(enhanced.value);
  enhanced.value = '';
  enhancementReady.value = false;
}
function dropImage() {
  cancelEnhancement();
  if (src.value) URL.revokeObjectURL(src.value);
  src.value = '';
  currentBytes = undefined;
  currentBlob = undefined;
  emit('ready', false);
}
function cancelRequest() {
  epoch++;
  request?.abort();
  request = undefined;
  observer?.disconnect();
  observer = undefined;
  if (pendingUrl) URL.revokeObjectURL(pendingUrl);
  pendingUrl = '';
}
function clear() {
  cancelRequest();
  dropImage();
}
function enhancementAllowed() {
  const device = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  return (
    props.enhance &&
    media &&
    desktopCoverEligible({
      desktop: media.matches,
      saveData: device.connection?.saveData,
      deviceMemory: device.deviceMemory,
    })
  );
}
function enhanceOriginal() {
  if (
    !active ||
    !currentBlob ||
    enhanced.value ||
    worker ||
    !enhancementAllowed() ||
    document.visibilityState !== 'visible' ||
    typeof Worker === 'undefined'
  )
    return;
  const blob = currentBlob;
  try {
    const task = new Worker(new URL('./enhance.worker.ts', import.meta.url), { type: 'module' });
    worker = task;
    const finish = (result?: unknown) => {
      if (worker !== task) return;
      task.terminate();
      worker = undefined;
      if (workerTimer !== undefined) clearTimeout(workerTimer);
      workerTimer = undefined;
      if (blob !== currentBlob || !active || !enhancementAllowed()) return;
      if (
        result instanceof Blob &&
        result.type === 'image/png' &&
        result.size > 0 &&
        result.size <= 6 * 1024 * 1024
      )
        enhanced.value = URL.createObjectURL(result);
    };
    task.onmessage = (event) => finish(event.data);
    task.onerror = () => finish();
    workerTimer = setTimeout(() => finish(), 5000);
    task.postMessage(blob);
  } catch {
    cancelEnhancement();
  }
}
function mediaChanged() {
  if (!enhancementAllowed()) cancelEnhancement();
  else enhanceOriginal();
}
async function load() {
  if (
    !mounted ||
    !active ||
    request ||
    !enabled ||
    !props.resourceId ||
    (!props.public && !user?.user.isLoged)
  )
    return;
  const started = epoch,
    controller = new AbortController();
  request = controller;
  let candidate = '';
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
    if (started !== epoch) return;
    if ([401, 403, 404, 410].includes(response.status)) {
      dropImage();
      return;
    }
    if (response.status !== 200 || response.headers.get('content-type') !== 'image/jpeg') return;
    const data = new Uint8Array(await response.arrayBuffer());
    if (started !== epoch || !validCoverJpeg(data)) return;
    if (
      currentBytes &&
      data.length === currentBytes.length &&
      data.every((byte, i) => byte === currentBytes?.[i])
    ) {
      enhanceOriginal();
      return;
    }
    const blob = new Blob([data], { type: 'image/jpeg' });
    candidate = URL.createObjectURL(blob);
    pendingUrl = candidate;
    // Do not replace a valid on-screen cover with an undecodable image.
    if (typeof Image !== 'undefined' && typeof Image.prototype.decode === 'function') {
      const image = new Image();
      image.src = candidate;
      await image.decode();
    }
    if (started !== epoch) return;
    const previous = src.value;
    cancelEnhancement();
    currentBytes = data;
    currentBlob = blob;
    src.value = candidate;
    pendingUrl = '';
    candidate = '';
    if (previous) URL.revokeObjectURL(previous);
    emit('ready', true);
    enhanceOriginal();
  } catch {
    // Transient failures leave the last confirmed same-scope image visible.
  } finally {
    if (candidate && pendingUrl === candidate) {
      URL.revokeObjectURL(candidate);
      pendingUrl = '';
    }
    if (request === controller) request = undefined;
  }
}
function refresh() {
  if (
    !mounted ||
    !active ||
    !enabled ||
    request ||
    observer ||
    document.visibilityState !== 'visible'
  )
    return;
  if (props.lazy && host.value && typeof IntersectionObserver !== 'undefined') {
    const observing = new IntersectionObserver(
      (entries) => {
        if (observer !== observing || !entries.some((entry) => entry.isIntersecting)) return;
        observing.disconnect();
        observer = undefined;
        void load();
      },
      { rootMargin: '100px' },
    );
    observer = observing;
    observing.observe(host.value);
  } else void load();
}
function scopeChanged() {
  clear();
  refresh();
}
function visibilityChanged() {
  if (document.visibilityState === 'visible') refresh();
  else {
    cancelRequest();
    // A confirmed image can remain in memory within the same authorized scope.
    // Cancel only unfinished enhancement, not an already displayed derivative.
    if (worker) cancelEnhancement();
  }
}
function enhancedLoaded(event: Event) {
  if ((event.target as HTMLImageElement).getAttribute('src') === enhanced.value)
    enhancementReady.value = true;
}
function imageFailed(event: Event) {
  const failed = (event.target as HTMLImageElement).getAttribute('src');
  if (enhanced.value && failed === enhanced.value) cancelEnhancement();
  else if (failed === src.value) dropImage();
}
watch(
  () => [
    props.kind,
    props.resourceId,
    props.public,
    props.shareToken,
    props.revision,
    user?.user.generation,
    user?.user.id,
    user?.user.isLoged,
  ],
  scopeChanged,
  { flush: 'sync' },
);
watch(() => props.enhance, mediaChanged);
onMounted(() => {
  mounted = true;
  if (props.enhance && typeof window.matchMedia === 'function') {
    media = window.matchMedia('(min-width: 1024px) and (pointer: fine)');
    media.addEventListener?.('change', mediaChanged);
  }
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', visibilityChanged);
  refresh();
});
onActivated(() => {
  if (!active) {
    active = true;
    refresh();
  }
});
onDeactivated(() => {
  active = false;
  clear();
});
onBeforeUnmount(() => {
  mounted = false;
  media?.removeEventListener?.('change', mediaChanged);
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
    <img v-if="src" :src="src" alt="" decoding="async" draggable="false" @error="imageFailed" />
    <img
      v-if="src && enhanced"
      :src="enhanced"
      alt=""
      decoding="async"
      draggable="false"
      class="mm-cover-enhanced"
      :class="{ 'mm-cover-enhanced-ready': enhancementReady }"
      @load="enhancedLoaded"
      @error="imageFailed"
    />
  </span>
</template>
<style scoped>
.mm-custom-cover {
  display: grid;
  overflow: hidden;
}
.mm-custom-cover img {
  display: block;
  grid-area: 1 / 1;
  width: 100%;
  height: 100%;
  object-fit: contain;
  aspect-ratio: 16/9;
}
.mm-cover-enhanced {
  opacity: 0;
}
.mm-cover-enhanced-ready {
  opacity: 1;
}
</style>
