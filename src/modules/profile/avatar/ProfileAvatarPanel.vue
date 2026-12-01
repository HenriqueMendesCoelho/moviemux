<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { AVATAR_ACCEPT, validateAvatarFile, type AvatarMime } from './contract';
import { useOwnAvatarStore } from './store';
import { createAvatarPreview } from './preview';
const { t } = useI18n(),
  user = useUserStore(),
  avatar = useOwnAvatarStore();
const selected = shallowRef<File>(),
  mime = ref<AvatarMime>(),
  previewUrl = ref<string>();
const previewing = ref(false),
  previewMissing = ref(false),
  message = ref(''),
  failure = ref('');
const input = ref<HTMLInputElement>(),
  confirm = ref<InstanceType<typeof BaseConfirmDialog>>();
const canSave = computed(() =>
  Boolean(
    avatar.data?.enabled &&
    selected.value &&
    mime.value &&
    !previewing.value &&
    !avatar.writing &&
    !avatar.uncertain,
  ),
);
let epoch = 0,
  confirmationEpoch = -1;
function releasePreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = undefined;
}
function clearSelection(resetInput = true) {
  epoch++;
  releasePreview();
  selected.value = undefined;
  mime.value = undefined;
  previewing.value = previewMissing.value = false;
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
  mime.value = validated.mime;
  previewing.value = true;
  const started = epoch;
  const result = await createAvatarPreview(file);
  if (started !== epoch) return;
  previewing.value = false;
  if (result.kind === 'dimensions') {
    clearSelection();
    failure.value = 'profileAvatar.invalidDimensions';
    return;
  }
  if (result.kind === 'ready') previewUrl.value = URL.createObjectURL(result.blob);
  else previewMissing.value = true;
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
async function save() {
  if (!canSave.value || !selected.value || !mime.value) return;
  const started = epoch;
  message.value = failure.value = '';
  const result = await avatar.upload(selected.value, mime.value);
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
              :disabled="avatar.writing || avatar.uncertain"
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
          <div v-if="previewUrl" class="mm-avatar-preview">
            <img :src="previewUrl" :alt="t('profileAvatar.preview')" />
          </div>
          <div v-else class="mm-avatar-preview mm-muted">
            {{
              t(previewing ? 'profileAvatar.previewLoading' : 'profileAvatar.previewUnavailable')
            }}
          </div>
          <div class="mm-avatar-preview-copy">
            <strong>{{ t('profileAvatar.preview') }}</strong>
            <small class="mm-muted">{{
              previewMissing
                ? t('profileAvatar.previewUnavailableHelp')
                : t('profileAvatar.cropHint')
            }}</small>
          </div>
        </div>
        <p v-if="failure" role="alert" class="mm-error">{{ t(failure) }}</p>
        <p v-if="message" role="status" class="mm-muted">{{ t(message) }}</p>
        <div class="mm-actions mm-avatar-actions">
          <button type="submit" class="mm-button mm-button-primary" :disabled="!canSave">
            {{ t(avatar.writing ? 'profileAvatar.saving' : 'profileAvatar.save') }}
          </button>
          <button
            v-if="selected"
            type="button"
            class="mm-button"
            :disabled="avatar.writing"
            @click="reset"
          >
            {{ t('profileAvatar.cancel') }}
          </button>
          <button
            v-if="avatar.avatarUrl"
            type="button"
            class="mm-button mm-button-ghost"
            :disabled="avatar.writing || avatar.uncertain"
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
.mm-avatar-preview {
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--mm-border);
  font-size: 0.72rem;
  text-align: center;
  padding: 0.25rem;
}
.mm-avatar-preview:has(img) {
  padding: 0;
}
.mm-avatar-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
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
  .mm-profile-avatar-current,
  .mm-avatar-preview {
    width: 64px;
    height: 64px;
    flex-basis: 64px;
  }
}
</style>
