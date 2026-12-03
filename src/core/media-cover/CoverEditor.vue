<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { AVATAR_ACCEPT, validateAvatarFile } from '../../modules/profile/avatar/contract';
import { createAvatarPreview } from '../../modules/profile/avatar/preview';
import {
  COVER_HEIGHT,
  COVER_WIDTH,
  coverEnabled,
  type CoverKind,
  type CoverState,
} from './contract';
import { drawCoverCrop, exportCoverCrop, initialCoverCrop } from './crop';
import { CoverService } from './service';
import ResourceCoverImage from './ResourceCoverImage.vue';

const props = defineProps<{ kind: CoverKind; resourceId: string; disabled?: boolean }>();
const emit = defineEmits<{ changed: []; interaction: [state: 'idle' | 'draft' | 'pending'] }>();
const { t } = useI18n(),
  user = useUserStore();
const enabled = coverEnabled(useRuntimeConfig().public.coverImagesEnabled);
const state = shallowRef<CoverState>(),
  image = shallowRef<ImageBitmap>(),
  canvas = ref<HTMLCanvasElement>(),
  crop = ref(initialCoverCrop());
const input = ref<HTMLInputElement>(),
  busy = ref(false),
  loading = ref(false),
  message = ref(''),
  error = ref(''),
  uncertain = ref(false),
  confirmRemove = ref(false);
const interaction = computed(() => (busy.value ? 'pending' : image.value ? 'draft' : 'idle'));
watch(interaction, (value) => emit('interaction', value), { flush: 'sync' });
let epoch = 0,
  mounted = false,
  request: AbortController | undefined;
function clearImage() {
  drag = undefined;
  image.value?.close();
  image.value = undefined;
  crop.value = initialCoverCrop();
  if (input.value) input.value.value = '';
}
function clear() {
  epoch++;
  request?.abort();
  clearImage();
  state.value = undefined;
  busy.value = loading.value = uncertain.value = confirmRemove.value = false;
  message.value = error.value = '';
}
async function load() {
  if (!enabled || !user.user.isLoged || !props.resourceId || busy.value) return;
  const started = epoch;
  request?.abort();
  const controller = new AbortController();
  request = controller;
  loading.value = true;
  error.value = '';
  try {
    const result = await CoverService.get(props.kind, props.resourceId, controller.signal);
    if (started === epoch) {
      state.value = result;
      uncertain.value = false;
    }
  } catch {
    if (started === epoch) {
      state.value = undefined;
      error.value = 'loadError';
    }
  } finally {
    if (started === epoch) loading.value = false;
  }
}
watch(
  () => [props.kind, props.resourceId, user.user.generation, user.user.isLoged],
  () => {
    clear();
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
  clear();
});
watch(
  [image, canvas, crop],
  () => {
    if (image.value && canvas.value) drawCoverCrop(canvas.value, image.value, crop.value);
  },
  { flush: 'post', deep: true },
);
const canEdit = computed(
  () =>
    state.value?.enabled &&
    state.value.editable &&
    !busy.value &&
    !props.disabled &&
    !uncertain.value,
);
async function choose(event: Event) {
  if (!canEdit.value) return;
  const file = (event.target as HTMLInputElement).files?.[0];
  clearImage();
  message.value = error.value = '';
  if (!file) return;
  const check = validateAvatarFile(file);
  if ('error' in check) {
    error.value = check.error === 'size' ? 'invalidSize' : 'invalidImage';
    return;
  }
  const started = ++epoch;
  busy.value = true;
  try {
    const result = await createAvatarPreview(file);
    if (started !== epoch) {
      if (result.kind === 'ready') result.image.close();
      return;
    }
    if (result.kind === 'ready') image.value = result.image;
    else error.value = 'invalidImage';
  } finally {
    if (started === epoch) busy.value = false;
  }
}
async function mutate(remove = false) {
  if (!canEdit.value || (!remove && !image.value) || (remove && !state.value?.version)) return;
  const started = ++epoch,
    previous = state.value?.version;
  busy.value = true;
  error.value = message.value = '';
  confirmRemove.value = false;
  try {
    let result: CoverState;
    if (remove) result = await CoverService.remove(props.kind, props.resourceId);
    else {
      const cropped = await exportCoverCrop(image.value!, crop.value);
      if (started !== epoch) return;
      if (!cropped) {
        error.value = 'invalidImage';
        return;
      }
      result = await CoverService.save(props.kind, props.resourceId, cropped);
    }
    if (started !== epoch) return;
    state.value = result;
    clearImage();
    message.value = remove ? 'removed' : 'saved';
    emit('changed');
  } catch {
    if (started !== epoch) return;
    // Never automatically repeat an uncertain write. Reconcile current authoritative pointer.
    try {
      const reconciled = await CoverService.get(props.kind, props.resourceId);
      if (started !== epoch) return;
      state.value = reconciled;
      if (state.value.version !== previous) emit('changed');
      clearImage();
      error.value = 'reconciled';
    } catch {
      if (started === epoch) {
        uncertain.value = true;
        error.value = 'uncertain';
      }
    }
  } finally {
    if (started === epoch) busy.value = false;
  }
}
const clamp = (n: number) => Math.min(1, Math.max(-1, n));
let drag: { id: number; x: number; y: number } | undefined;
function move(dx: number, dy: number) {
  if (canEdit.value && image.value)
    crop.value = { ...crop.value, x: clamp(crop.value.x + dx), y: clamp(crop.value.y + dy) };
}
function pointerDown(event: PointerEvent) {
  if (!canEdit.value || !image.value || !event.isPrimary) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function pointerMove(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId || !canEdit.value) return;
  const r = (event.currentTarget as HTMLElement).getBoundingClientRect();
  if (!r.width || !r.height) return;
  crop.value = {
    ...crop.value,
    x: clamp(crop.value.x - ((event.clientX - drag.x) * 2) / r.width),
    y: clamp(crop.value.y - ((event.clientY - drag.y) * 2) / r.height),
  };
  drag = { id: drag.id, x: event.clientX, y: event.clientY };
}
</script>
<template>
  <section v-if="enabled" class="mm-cover-editor" :aria-busy="busy || loading">
    <h2>{{ t('covers.title') }}</h2>
    <p>{{ t('covers.hint') }}</p>
    <p v-if="loading" role="status">{{ t('covers.loading') }}</p>
    <p v-else-if="state && !state.editable" role="status">
      {{ t(state.enabled ? 'covers.readOnly' : 'covers.disabled') }}
    </p>
    <template v-if="state?.editable">
      <div v-if="image" class="mm-cover-crop">
        <canvas
          ref="canvas"
          :width="COVER_WIDTH"
          :height="COVER_HEIGHT"
          :aria-label="t('covers.cropPreview')"
          tabindex="0"
          @pointerdown="pointerDown"
          @pointermove="pointerMove"
          @pointerup="drag = undefined"
          @pointercancel="drag = undefined"
          @keydown.left.prevent="move(-0.1, 0)"
          @keydown.right.prevent="move(0.1, 0)"
          @keydown.up.prevent="move(0, -0.1)"
          @keydown.down.prevent="move(0, 0.1)"
        />
        <div class="mm-cover-sliders">
          <label
            >{{ t('covers.zoom')
            }}<input
              v-model.number="crop.zoom"
              type="range"
              min="1"
              max="3"
              step="0.05"
              :disabled="!canEdit"
          /></label>
          <label
            >{{ t('covers.horizontal')
            }}<input
              v-model.number="crop.x"
              type="range"
              min="-1"
              max="1"
              step="0.05"
              :disabled="!canEdit"
          /></label>
          <label
            >{{ t('covers.vertical')
            }}<input
              v-model.number="crop.y"
              type="range"
              min="-1"
              max="1"
              step="0.05"
              :disabled="!canEdit"
          /></label>
        </div>
      </div>
      <ResourceCoverImage
        v-else-if="state.version"
        :kind="kind"
        :resource-id="resourceId"
        :revision="state.version"
        class="mm-cover-existing"
      />
      <label class="mm-cover-choose mm-button" :aria-disabled="!canEdit">
        <BaseIcon name="plus" />{{ t(state.version ? 'covers.replace' : 'covers.choose') }}
        <input
          ref="input"
          class="mm-sr-only"
          type="file"
          :accept="AVATAR_ACCEPT"
          :disabled="!canEdit"
          @change="choose"
        />
      </label>
      <div class="mm-cover-actions">
        <button
          v-if="image"
          type="button"
          class="mm-button mm-button-primary"
          :disabled="!canEdit"
          @click="mutate()"
        >
          {{ t('covers.save') }}
        </button>
        <button v-if="image" type="button" class="mm-button" :disabled="busy" @click="clearImage">
          {{ t('covers.cancel') }}
        </button>
        <button
          v-else-if="state.version && !confirmRemove"
          type="button"
          class="mm-button mm-cover-remove"
          :disabled="!canEdit"
          @click="confirmRemove = true"
        >
          {{ t('covers.remove') }}
        </button>
      </div>
      <div
        v-if="confirmRemove"
        class="mm-cover-actions"
        role="group"
        :aria-label="t('covers.confirmRemove')"
      >
        <p>{{ t('covers.confirmRemove') }}</p>
        <button
          type="button"
          class="mm-button mm-cover-remove"
          :disabled="!canEdit"
          @click="mutate(true)"
        >
          {{ t('covers.remove') }}
        </button>
        <button type="button" class="mm-button" @click="confirmRemove = false">
          {{ t('covers.cancel') }}
        </button>
      </div>
    </template>
    <p v-if="busy" role="status">{{ t('covers.saving') }}</p>
    <p v-if="message" role="status">{{ t('covers.' + message) }}</p>
    <p v-if="error" role="alert">{{ t('covers.' + error) }}</p>
    <button v-if="uncertain || error === 'loadError'" type="button" class="mm-button" @click="load">
      {{ t('covers.retry') }}
    </button>
  </section>
</template>
<style scoped>
.mm-cover-editor {
  min-width: 0;
  max-width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.mm-cover-editor h2,
.mm-cover-editor p {
  margin: 0;
}
.mm-cover-editor p {
  color: var(--mm-muted);
  line-height: 1.45;
}
.mm-cover-crop,
.mm-cover-existing {
  width: 100%;
  max-width: 640px;
  min-width: 0;
}
.mm-cover-crop canvas,
.mm-cover-existing {
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  box-sizing: border-box;
  aspect-ratio: 16/9;
  touch-action: none;
}
.mm-cover-sliders {
  display: grid;
  gap: 8px;
  margin-top: 12px;
}
.mm-cover-sliders label {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  min-width: 0;
  overflow-wrap: anywhere;
  align-items: center;
  gap: 12px;
  font-size: 0.85rem;
}
.mm-cover-sliders input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  accent-color: var(--mm-link);
}
.mm-cover-choose {
  justify-self: start;
  min-height: 44px;
  max-width: 100%;
  white-space: normal;
  position: relative;
  cursor: pointer;
  gap: 8px;
}
.mm-cover-choose:focus-within {
  outline: 2px solid var(--mm-link);
  outline-offset: 2px;
}
.mm-cover-choose[aria-disabled='true'] {
  opacity: 0.5;
  cursor: default;
}
.mm-cover-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.mm-cover-actions button {
  min-height: 44px;
}
.mm-cover-remove {
  color: var(--mm-danger-text, var(--mm-danger));
  border-color: color-mix(in srgb, var(--mm-danger) 35%, transparent);
}
</style>
