<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { useUserStore } from '~/core/stores/UserStore';
import service, { type CollectionVisibility } from '../services/RankingVisibilityService';

const props = defineProps<{ rankingId: string; blockWrite?: boolean }>();
const emit = defineEmits<{
  settings: [value: CollectionVisibility | null];
  changed: [];
  scopeLost: [status: number];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
}>();
const { t } = useI18n();
const user = useUserStore();
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const scopeEpoch = ref(0);
const knownOwner = ref(false);
const current = ref<CollectionVisibility | null>(null);
const draft = ref<CollectionVisibility | null>(null);
const unknownTarget = ref<CollectionVisibility | null>(null);
const checking = ref(false);
const writing = ref(false);
const sharePending = ref(false);
const shareUncertain = ref(false);
const rotateDraft = ref(false);
const shareFeedback = ref('');
const feedback = ref<'saved' | 'unknown' | 'unverified' | 'verified' | 'different' | ''>('');

const interaction = computed(() => {
  if (writing.value || sharePending.value) return 'pending';
  if (unknownTarget.value !== null || shareUncertain.value) return 'uncertain';
  if (draft.value !== null || rotateDraft.value) return 'draft';
  return 'idle';
});
watch(interaction, (state) => emit('interaction', state), { flush: 'sync' });

let mounted = false;
let readRequest: AbortController | undefined;
function authority(value: CollectionVisibility | null) {
  current.value = value;
  emit('settings', value);
}
function reset() {
  scopeEpoch.value++;
  readRequest?.abort();
  authority(null);
  knownOwner.value = false;
  draft.value = null;
  unknownTarget.value = null;
  writing.value = false;
  checking.value = false;
  feedback.value = '';
  sharePending.value = false;
  shareUncertain.value = false;
  rotateDraft.value = false;
  shareFeedback.value = '';
}
function lose(status: number) {
  const owned = knownOwner.value;
  reset();
  if (owned) emit('scopeLost', status);
}
function httpStatus(error: unknown) {
  return (error as { response?: { status?: number } } | undefined)?.response?.status;
}
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    reset();
    if (mounted) void read();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  void read();
});
onBeforeUnmount(() => {
  mounted = false;
  reset();
});

async function read() {
  if (!user.user.isLoged || writing.value || checking.value || draft.value !== null) return;
  const epoch = scopeEpoch.value;
  const intended = unknownTarget.value;
  readRequest = new AbortController();
  checking.value = true;
  try {
    const value = await service.settings(props.rankingId, readRequest.signal);
    if (epoch !== scopeEpoch.value) return;
    knownOwner.value = true;
    authority(value);
    unknownTarget.value = null;
    feedback.value = intended === null ? '' : value === intended ? 'verified' : 'different';
    if (intended !== null) emit('changed');
  } catch (error) {
    if (epoch !== scopeEpoch.value) return;
    const status = httpStatus(error);
    if (status === 401 || status === 403 || status === 404) lose(status);
    else if (intended !== null) feedback.value = 'unverified';
  } finally {
    if (epoch === scopeEpoch.value) checking.value = false;
  }
}
function openConfirmation(target: CollectionVisibility) {
  if (
    !dialog.value ||
    !knownOwner.value ||
    current.value === null ||
    draft.value !== null ||
    rotateDraft.value ||
    sharePending.value ||
    shareUncertain.value ||
    target === current.value ||
    props.blockWrite ||
    checking.value ||
    writing.value ||
    unknownTarget.value !== null ||
    !user.user.isLoged
  )
    return;
  draft.value = target;
  feedback.value = '';
  void dialog.value.show({
    title: () =>
      t(
        target === 'PUBLIC'
          ? 'rankingVisibility.makePublic'
          : target === 'UNLISTED'
            ? 'rankingVisibility.makeUnlisted'
            : 'rankingVisibility.makePrivate',
      ),
    message: () =>
      t(
        target === 'PUBLIC'
          ? 'rankingVisibility.publicDisclosure'
          : target === 'UNLISTED'
            ? 'rankingVisibility.unlistedDisclosure'
            : 'rankingVisibility.privateDisclosure',
      ),
    ok: () => t('rankingVisibility.confirmSave'),
    focus: 'cancel',
    persistent: false,
  });
}
function cancel() {
  draft.value = null;
  rotateDraft.value = false;
}
async function save() {
  if (rotateDraft.value) {
    await rotateShare();
    return;
  }
  const target = draft.value;
  if (!target || !knownOwner.value || current.value === null || writing.value || checking.value)
    return;
  if (props.blockWrite || !user.user.isLoged) {
    cancel();
    return;
  }
  const epoch = scopeEpoch.value;
  writing.value = true;
  cancel();
  try {
    const value = await service.save(props.rankingId, target);
    if (epoch !== scopeEpoch.value) return;
    authority(value);
    shareFeedback.value = '';
    feedback.value = 'saved';
    emit('changed');
  } catch (error) {
    if (epoch !== scopeEpoch.value) return;
    const status = httpStatus(error);
    if (status === 401 || status === 403 || status === 404) lose(status);
    else {
      authority(null);
      unknownTarget.value = target;
      feedback.value = 'unknown';
    }
  } finally {
    if (epoch === scopeEpoch.value) writing.value = false;
  }
}
function shareAllowed() {
  return (
    knownOwner.value &&
    current.value === 'UNLISTED' &&
    user.user.isLoged &&
    !props.blockWrite &&
    !writing.value &&
    !checking.value &&
    !sharePending.value &&
    draft.value === null &&
    unknownTarget.value === null
  );
}
async function copyShare() {
  if (!shareAllowed() || rotateDraft.value || shareUncertain.value) return;
  const epoch = scopeEpoch.value;
  sharePending.value = true;
  shareFeedback.value = '';
  const request = new AbortController();
  readRequest = request;
  try {
    const token = await service.share(props.rankingId, request.signal);
    if (epoch !== scopeEpoch.value || request.signal.aborted) return;
    await navigator.clipboard.writeText(
      new URL('/movies/collections/shared#' + token, window.location.origin).href,
    );
    if (epoch === scopeEpoch.value) shareFeedback.value = 'shareCopied';
  } catch (error) {
    if (epoch !== scopeEpoch.value) return;
    const status = httpStatus(error);
    if (status === 401 || status === 403 || status === 404) lose(status);
    else shareFeedback.value = 'shareError';
  } finally {
    if (epoch === scopeEpoch.value) sharePending.value = false;
  }
}
function confirmRotate() {
  if (!shareAllowed() || rotateDraft.value || shareUncertain.value || !dialog.value) return;
  rotateDraft.value = true;
  shareFeedback.value = '';
  void dialog.value.show({
    title: () => t('rankingVisibility.rotateTitle'),
    message: () => t('rankingVisibility.rotateHint'),
    ok: () => t('rankingVisibility.rotate'),
    focus: 'cancel',
    persistent: false,
  });
}
async function rotateShare() {
  if (!shareAllowed() || !rotateDraft.value) {
    cancel();
    return;
  }
  const epoch = scopeEpoch.value;
  sharePending.value = true;
  cancel();
  try {
    await service.rotateShare(props.rankingId);
    if (epoch === scopeEpoch.value) shareFeedback.value = 'shareRotated';
  } catch (error) {
    if (epoch !== scopeEpoch.value) return;
    const status = httpStatus(error);
    if (status === 401 || status === 403 || status === 404) lose(status);
    else {
      shareUncertain.value = true;
      shareFeedback.value = 'rotateUnknown';
    }
  } finally {
    if (epoch === scopeEpoch.value) sharePending.value = false;
  }
}
async function checkShare() {
  if (!shareAllowed() || !shareUncertain.value) return;
  const epoch = scopeEpoch.value;
  sharePending.value = true;
  const request = new AbortController();
  readRequest = request;
  try {
    await service.share(props.rankingId, request.signal);
    if (epoch === scopeEpoch.value && !request.signal.aborted) {
      shareUncertain.value = false;
      shareFeedback.value = 'shareChecked';
    }
  } catch (error) {
    if (epoch !== scopeEpoch.value) return;
    const status = httpStatus(error);
    if (status === 401 || status === 403 || status === 404) lose(status);
    else shareFeedback.value = 'rotateUnknown';
  } finally {
    if (epoch === scopeEpoch.value) sharePending.value = false;
  }
}
</script>
<template>
  <section
    v-if="knownOwner"
    class="mm-visibility-settings"
    :aria-busy="writing || checking || sharePending"
  >
    <h2>{{ t('rankingVisibility.title') }}</h2>
    <p>{{ t('rankingVisibility.hint') }}</p>
    <template v-if="current !== null">
      <p class="mm-visibility-current">
        {{
          t(
            current === 'PUBLIC'
              ? 'rankingVisibility.public'
              : current === 'UNLISTED'
                ? 'rankingVisibility.unlisted'
                : 'rankingVisibility.private',
          )
        }}
      </p>
      <div class="mm-visibility-actions">
        <button
          v-for="option in (['PRIVATE', 'UNLISTED', 'PUBLIC'] as const).filter(
            (option) => option !== current,
          )"
          :key="option"
          type="button"
          class="mm-button"
          :disabled="blockWrite || writing || checking || sharePending || shareUncertain"
          @click="openConfirmation(option)"
        >
          {{
            t(
              option === 'PUBLIC'
                ? 'rankingVisibility.makePublic'
                : option === 'UNLISTED'
                  ? 'rankingVisibility.makeUnlisted'
                  : 'rankingVisibility.makePrivate',
            )
          }}
        </button>
      </div>
      <div v-if="current === 'UNLISTED'" class="mm-unlisted-share">
        <h3>{{ t('rankingVisibility.shareTitle') }}</h3>
        <p>{{ t('rankingVisibility.shareHint') }}</p>
        <div class="mm-visibility-actions">
          <button
            v-if="!shareUncertain"
            type="button"
            class="mm-button mm-button-primary"
            :disabled="blockWrite || sharePending || writing || checking"
            @click="copyShare"
          >
            {{ t('rankingVisibility.copyShare') }}
          </button>
          <button
            v-if="!shareUncertain"
            type="button"
            class="mm-button"
            :disabled="blockWrite || sharePending || writing || checking"
            @click="confirmRotate"
          >
            {{ t('rankingVisibility.rotate') }}
          </button>
          <button
            v-else
            type="button"
            class="mm-button"
            :disabled="blockWrite || sharePending || writing || checking"
            @click="checkShare"
          >
            {{ t('rankingVisibility.checkShare') }}
          </button>
        </div>
        <p v-if="shareFeedback" role="status">{{ t('rankingVisibility.' + shareFeedback) }}</p>
      </div>
      <BaseConfirmDialog :key="scopeEpoch" ref="dialog" @ok="save" @cancel="cancel" />
    </template>
    <p
      v-if="feedback"
      :role="feedback === 'unknown' || feedback === 'unverified' ? 'alert' : 'status'"
    >
      {{ t(`rankingVisibility.${feedback}`) }}
    </p>
    <button
      v-if="unknownTarget !== null"
      type="button"
      class="mm-button"
      :disabled="checking || writing"
      @click="read"
    >
      {{ t('rankingVisibility.check') }}
    </button>
  </section>
</template>
<style scoped>
.mm-visibility-settings {
  min-width: 0;
  overflow-wrap: anywhere;
  padding: 16px;
  border: 1px solid var(--mm-border);
  border-radius: 16px;
  background: var(--mm-surface);
}
.mm-visibility-settings h2 {
  margin-top: 0;
}
.mm-visibility-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.mm-visibility-current {
  color: var(--mm-link);
  font-weight: 600;
}
.mm-unlisted-share {
  margin-top: 16px;
  background: var(--mm-tint, var(--mm-surface));
  border: 1px solid var(--mm-tint-border, var(--mm-border));
  border-radius: var(--mm-control-radius, 12px);
  padding: 14px;
}
.mm-unlisted-share h3 {
  margin: 0;
  font-size: 1rem;
}
.mm-unlisted-share p {
  color: var(--mm-muted);
}
@media (max-width: 520px) {
  .mm-visibility-actions > button {
    flex: 1 1 100%;
  }
}
</style>
