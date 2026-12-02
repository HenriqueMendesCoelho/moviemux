<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { AVATAR_ACCEPT, validateAvatarFile } from './contract';
import { useOwnAvatarStore } from './store';
import {
  createAvatarPreview,
  cropGeometry,
  defaultAvatarCrop,
  drawAvatarCrop,
  exportAvatarCrop,
} from './preview';
const { t } = useI18n(),
  user = useUserStore(),
  avatar = useOwnAvatarStore();
const selected = shallowRef<File>(),
  image = shallowRef<ImageBitmap>(),
  canvas = ref<HTMLCanvasElement>(),
  crop = ref(defaultAvatarCrop());
const encoding = ref(false),
  previewing = ref(false),
  message = ref(''),
  failure = ref('');
const input = ref<HTMLInputElement>(),
  confirm = ref<InstanceType<typeof BaseConfirmDialog>>();
const canSave = computed(() =>
  Boolean(
    avatar.data?.enabled &&
    selected.value &&
    image.value &&
    !encoding.value &&
    !previewing.value &&
    !avatar.writing &&
    !avatar.uncertain,
  ),
);
let epoch = 0,
  confirmationEpoch = -1;
function releasePreview() {
  image.value?.close();
  image.value = undefined;
  crop.value = defaultAvatarCrop();
  drag = undefined;
}
function clearSelection(resetInput = true) {
  epoch++;
  releasePreview();
  selected.value = undefined;
  encoding.value = false;
  previewing.value = false;
  if (resetInput && input.value) input.value.value = '';
}
function reset() {
  clearSelection();
  message.value = failure.value = '';
}
watch(() => [user.user.generation, user.user.id, user.user.isLoged], reset, { flush: 'sync' });
onMounted(() => void avatar.ensure());
onBeforeUnmount(reset);
async function choose(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  clearSelection(false);
  message.value = failure.value = '';
  if (!file) return;
  const validated = validateAvatarFile(file);
  if ('error' in validated) {
    if (input.value) input.value.value = '';
    failure.value =
      validated.error === 'size' ? 'profileAvatar.invalidSize' : 'profileAvatar.invalidType';
    return;
  }
  selected.value = file;
  previewing.value = true;
  const started = epoch;
  const result = await createAvatarPreview(file);
  if (started !== epoch) {
    if (result.kind === 'ready') result.image.close();
    return;
  }
  previewing.value = false;
  if (result.kind === 'dimensions') {
    clearSelection();
    failure.value = 'profileAvatar.invalidDimensions';
    return;
  }
  if (result.kind === 'ready') image.value = result.image;
  else {
    failure.value = 'profileAvatar.previewUnavailableHelp';
  }
}
function outcome(result: Awaited<ReturnType<typeof avatar.upload>>, reason: 'save' | 'remove') {
  if (result === 'stale' || result === 'blocked') return;
  if (result === 'confirmed') {
    clearSelection();
    message.value = reason === 'save' ? 'profileAvatar.saved' : 'profileAvatar.removed';
    failure.value = '';
  } else if (result === 'reconciled') {
    clearSelection();
    failure.value = 'profileAvatar.reconciled';
  } else if (result === 'uncertain') failure.value = 'profileAvatar.uncertain';
  else {
    clearSelection();
    failure.value =
      result === 'size'
        ? 'profileAvatar.invalidSize'
        : result === 'rate'
          ? 'profileAvatar.rateLimit'
          : 'profileAvatar.invalidImage';
  }
}
watch(
  [canvas, image, crop],
  () => {
    if (canvas.value && image.value) drawAvatarCrop(canvas.value, image.value, crop.value);
  },
  { flush: 'post', deep: true },
);
const clamp = (value: number) => Math.max(-1, Math.min(1, value));
function move(dx: number, dy: number) {
  if (!image.value || encoding.value || avatar.writing || avatar.uncertain) return;
  crop.value = { ...crop.value, x: clamp(crop.value.x + dx), y: clamp(crop.value.y + dy) };
}
let drag: { id: number; x: number; y: number } | undefined;
function startDrag(event: PointerEvent) {
  if (!image.value || encoding.value || avatar.writing || avatar.uncertain || !event.isPrimary)
    return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function dragCrop(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId || !image.value) return;
  const { size } = cropGeometry(image.value.width, image.value.height, crop.value);
  const width = (event.currentTarget as HTMLElement).getBoundingClientRect().width;
  const dx = ((drag.x - event.clientX) * size) / width;
  const dy = ((drag.y - event.clientY) * size) / width;
  move(
    image.value.width > size ? (2 * dx) / (image.value.width - size) : 0,
    image.value.height > size ? (2 * dy) / (image.value.height - size) : 0,
  );
  drag.x = event.clientX;
  drag.y = event.clientY;
}
function endDrag() {
  drag = undefined;
}
function cropKeys(event: KeyboardEvent) {
  const keys: Record<string, [number, number]> = {
    ArrowLeft: [-0.1, 0],
    ArrowRight: [0.1, 0],
    ArrowUp: [0, -0.1],
    ArrowDown: [0, 0.1],
  };
  const delta = keys[event.key];
  if (delta) {
    event.preventDefault();
    move(...delta);
  }
}
async function save() {
  if (!canSave.value || !image.value) return;
  const started = epoch;
  message.value = failure.value = '';
  encoding.value = true;
  const file = await exportAvatarCrop(image.value, { ...crop.value });
  if (started !== epoch) return;
  encoding.value = false;
  if (!file) {
    failure.value = 'profileAvatar.cropFailed';
    return;
  }
  const result = await avatar.upload(file, 'image/jpeg');
  if (started === epoch) outcome(result, 'save');
}
async function remove() {
  if (confirmationEpoch !== epoch) return;
  const started = epoch;
  message.value = failure.value = '';
  const result = await avatar.remove();
  if (started === epoch) outcome(result, 'remove');
}
function askRemove() {
  if (avatar.avatarUrl && !avatar.writing && !avatar.uncertain) {
    confirmationEpoch = epoch;
    void confirm.value?.show({
      title: t('profileAvatar.remove'),
      message: t('profileAvatar.removeConfirm'),
    });
  }
}
async function refresh() {
  await avatar.load();
  if (!avatar.error) {
    clearSelection();
    failure.value = '';
    message.value = 'profileAvatar.reconciled';
  }
}
</script>
<template>
  <section class="mm-profile-avatar" :aria-busy="avatar.loading || avatar.writing">
    <div class="mm-avatar-panel-heading">
      <AccountAvatar
        class="mm-profile-avatar-current"
        :name="user.user.name"
        :avatar-url="avatar.avatarUrl"
      />
      <div>
        <h2>{{ t('profileAvatar.title') }}</h2>
        <p class="mm-muted">{{ t('profileAvatar.intro') }}</p>
      </div>
    </div>
    <p v-if="avatar.loading && !avatar.data" role="status" class="mm-muted">
      {{ t('profileAvatar.loading') }}
    </p>
    <p v-else-if="avatar.data && !avatar.data.enabled" class="mm-muted">
      {{ t('profileAvatar.disabled') }}
    </p>
    <div v-if="avatar.error && !avatar.data" class="mm-actions">
      <p role="alert" class="mm-muted">{{ t('profileAvatar.loadFailed') }}</p>
      <button type="button" class="mm-button" @click="refresh">
        {{ t('profileAvatar.refresh') }}
      </button>
    </div>
    <template v-if="avatar.data?.enabled">
      <form class="mm-avatar-form" @submit.prevent="save">
        <label class="mm-avatar-field">
          <strong>{{ t('profileAvatar.choose') }}</strong>
          <small class="mm-muted" id="avatar-file-help">{{ t('profileAvatar.fileHelp') }}</small>
          <span class="mm-input mm-avatar-file">
            <input
              ref="input"
              class="mm-avatar-file-input"
              type="file"
              :accept="AVATAR_ACCEPT"
              :aria-label="t('profileAvatar.choose')"
              aria-describedby="avatar-file-help"
              :disabled="encoding || avatar.writing || avatar.uncertain"
              @change="choose"
            />
            <span class="mm-button mm-button-ghost mm-avatar-file-label" aria-hidden="true">{{
              t('profileAvatar.chooseFile')
            }}</span>
            <span class="mm-avatar-file-name mm-muted" aria-hidden="true">{{
              selected?.name || t('profileAvatar.noFile')
            }}</span>
          </span>
        </label>
        <div v-if="selected" class="mm-avatar-preview-row">
          <div v-if="image" class="mm-avatar-crop-editor">
            <div class="mm-avatar-crop-stage">
              <canvas
                ref="canvas"
                class="mm-avatar-preview mm-avatar-crop-canvas"
                width="256"
                height="256"
                tabindex="0"
                role="img"
                :aria-label="t('profileAvatar.preview')"
                aria-describedby="avatar-crop-hint"
                @pointerdown="startDrag"
                @pointermove="dragCrop"
                @pointerup="endDrag"
                @pointercancel="endDrag"
                @lostpointercapture="endDrag"
                @keydown="cropKeys"
              />
            </div>
            <div class="mm-avatar-preview-copy">
              <strong>{{ t('profileAvatar.preview') }}</strong>
              <small id="avatar-crop-hint" class="mm-muted">{{
                t('profileAvatar.cropHint')
              }}</small>
              <label class="mm-avatar-zoom">
                <span
                  >{{ t('profileAvatar.zoom') }} <strong>{{ crop.zoom.toFixed(1) }}×</strong></span
                >
                <input
                  v-model.number="crop.zoom"
                  type="range"
                  min="1"
                  max="3"
                  step="0.1"
                  :disabled="encoding || avatar.writing || avatar.uncertain"
                />
              </label>
              <div class="mm-avatar-adjust" :aria-label="t('profileAvatar.position')">
                <button
                  type="button"
                  class="mm-button"
                  :aria-label="t('profileAvatar.left')"
                  :disabled="encoding || avatar.writing || avatar.uncertain"
                  @click="move(-0.1, 0)"
                >
                  ←
                </button>
                <button
                  type="button"
                  class="mm-button"
                  :aria-label="t('profileAvatar.up')"
                  :disabled="encoding || avatar.writing || avatar.uncertain"
                  @click="move(0, -0.1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="mm-button"
                  :aria-label="t('profileAvatar.down')"
                  :disabled="encoding || avatar.writing || avatar.uncertain"
                  @click="move(0, 0.1)"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="mm-button"
                  :aria-label="t('profileAvatar.right')"
                  :disabled="encoding || avatar.writing || avatar.uncertain"
                  @click="move(0.1, 0)"
                >
                  →
                </button>
              </div>
              <button
                type="button"
                class="mm-button mm-avatar-reset"
                :disabled="encoding || avatar.writing || avatar.uncertain"
                @click="crop = defaultAvatarCrop()"
              >
                {{ t('profileAvatar.resetCrop') }}
              </button>
            </div>
          </div>
          <p v-else class="mm-muted" role="status">
            {{
              t(previewing ? 'profileAvatar.previewLoading' : 'profileAvatar.previewUnavailable')
            }}
          </p>
        </div>
        <p v-if="failure" role="alert" class="mm-error">{{ t(failure) }}</p>
        <p v-if="message" role="status" class="mm-muted">{{ t(message) }}</p>
        <div class="mm-actions mm-avatar-actions">
          <button type="submit" class="mm-button mm-button-primary" :disabled="!canSave">
            {{ t(encoding || avatar.writing ? 'profileAvatar.saving' : 'profileAvatar.save') }}
          </button>
          <button
            v-if="selected"
            type="button"
            class="mm-button"
            :disabled="encoding || avatar.writing"
            @click="reset"
          >
            {{ t('profileAvatar.cancel') }}
          </button>
          <button
            v-if="avatar.avatarUrl"
            type="button"
            class="mm-button mm-button-ghost"
            :disabled="encoding || avatar.writing || avatar.uncertain"
            @click="askRemove"
          >
            {{ t('profileAvatar.remove') }}
          </button>
          <button
            v-if="avatar.uncertain || avatar.error"
            type="button"
            class="mm-button"
            :disabled="avatar.writing || avatar.loading"
            @click="refresh"
          >
            {{ t('profileAvatar.refresh') }}
          </button>
        </div>
      </form>
      <BaseConfirmDialog :key="user.user.generation" ref="confirm" @ok="remove" />
    </template>
  </section>
</template>
<style scoped>
.mm-profile-avatar {
  padding-bottom: 1.5rem;
  margin-bottom: 1.5rem;
  border-bottom: 1px solid var(--mm-border);
  min-width: 0;
}
.mm-avatar-panel-heading {
  display: flex;
  gap: 1rem;
  align-items: center;
  margin-bottom: 1.15rem;
}
.mm-avatar-panel-heading > div {
  min-width: 0;
}
.mm-avatar-panel-heading h2 {
  margin: 0 0 0.25rem;
  font-size: clamp(1.15rem, 2vw, 1.5rem);
}
.mm-avatar-panel-heading p {
  margin: 0;
}
.mm-profile-avatar-current,
.mm-avatar-preview {
  width: 84px;
  height: 84px;
  border-radius: 16px;
  flex: 0 0 84px;
  font-size: 1.6rem;
}
.mm-avatar-form,
.mm-avatar-field {
  display: grid;
  gap: 0.6rem;
  min-width: 0;
}
.mm-avatar-file {
  width: 100%;
  max-width: 520px;
  overflow: hidden;
  padding: 0.5rem;
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 44px;
}
.mm-avatar-file:focus-within {
  outline: 2px solid var(--mm-link);
  outline-offset: 2px;
}
.mm-avatar-file-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.mm-avatar-file-input:disabled {
  cursor: not-allowed;
}
.mm-avatar-file-label {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0.4rem 0.65rem;
}
.mm-avatar-file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8rem;
}
.mm-avatar-preview-row {
  display: flex;
  gap: 0.8rem;
  align-items: center;
  padding: 0.75rem;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius);
  background: var(--mm-tint);
}
.mm-avatar-crop-editor {
  display: grid;
  grid-template-columns: minmax(0, 256px) minmax(0, 1fr);
  gap: 1rem;
  width: 100%;
  align-items: center;
}
.mm-avatar-crop-stage {
  min-width: 0;
  display: grid;
  place-items: center;
}
.mm-avatar-preview.mm-avatar-crop-canvas {
  display: block;
  width: min(100%, 256px);
  height: auto;
  aspect-ratio: 1;
  border-radius: 50%;
  outline: 1px solid var(--mm-border);
  touch-action: none;
  cursor: grab;
}
.mm-avatar-crop-canvas:active {
  cursor: grabbing;
}
.mm-avatar-crop-canvas:focus-visible {
  outline: 2px solid var(--mm-link);
  outline-offset: 3px;
}
.mm-avatar-zoom {
  display: grid;
  gap: 0.25rem;
  margin: 0.35rem 0;
}
.mm-avatar-zoom > span {
  display: flex;
  justify-content: space-between;
}
.mm-avatar-zoom input {
  width: 100%;
  min-height: 44px;
  accent-color: var(--mm-link);
}
.mm-avatar-adjust {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.mm-avatar-adjust button {
  min-height: 44px;
  min-width: 44px;
  padding: 0.3rem;
}
.mm-avatar-reset {
  min-height: 44px;
  justify-self: start;
}
@media (max-width: 700px) {
  .mm-avatar-crop-editor {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.8rem;
  }
}
.mm-avatar-preview-copy {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}
.mm-avatar-actions {
  flex-wrap: wrap;
}
@media (max-width: 400px) {
  .mm-avatar-panel-heading {
    gap: 0.7rem;
  }
  .mm-profile-avatar-current {
    width: 64px;
    height: 64px;
    flex-basis: 64px;
  }
}
</style>
