<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import RatingCommentField from './RatingCommentField.vue';
import { normalizeRatingComment } from '../utils/ratingComment';
import BaseModal from '~/core/components/BaseModal.vue';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import reviewService from '../services/CollectionRoundReviewsService';
import catalog, { type OwnRating } from '../services/RankingCatalogService';
import writeOwnRating, {
  validOwnScore,
  recoverRating,
  type RatingIntent,
} from '../services/RankingOwnRatingService';

const props = defineProps<{
  rankingId: string;
  roundId: string;
  targetLabel: string;
  canRate: boolean;
  reconcile: boolean;
  entryId?: string;
  autoStatus?: boolean;
}>();
const emit = defineEmits<{
  scopeLost: [status: number];
  reconciliation: [required: boolean];
  confirmed: [];
  interaction: [state: 'idle' | 'draft' | 'pending'];
}>();
const { t } = useI18n();
const inputId = useId(),
  messageId = useId();
const own = ref<OwnRating | null>(null);
const mode = ref<RatingIntent | null>(null);
const draft = ref('');
const commentDraft = ref('');
const identity = ref<InstanceType<typeof SelfIdentityBadges>>();
const pending = ref(false);
const archived = ref(false);
const feedback = ref('');
const statusKnown = ref(false);
const recoverableUntil = ref<string | null>(null);
const recoveryConfirm = ref(false);
const canRestore = computed(() =>
  Boolean(recoverableUntil.value && Date.parse(recoverableUntil.value) > Date.now()),
);
async function changeRecovery(mode: 'remove' | 'restore') {
  if (!props.canRate || props.reconcile || pending.value || archived.value) return;
  const started = epoch;
  pending.value = true;
  recoveryConfirm.value = false;
  emit('reconciliation', true);
  try {
    const result = await recoverRating(props.rankingId, props.roundId, mode);
    if (started !== epoch) return;
    if (mode === 'remove' && 'recoverableUntil' in result) {
      recoverableUntil.value = result.recoverableUntil ?? null;
      own.value = null;
      feedback.value = 'removed';
    } else if (mode === 'restore' && 'score' in result) {
      own.value = {
        round_id: props.roundId,
        score: result.score ?? null,
        comment: result.comment ?? null,
      };
      recoverableUntil.value = null;
      feedback.value = 'restored';
    } else throw new Error('Unconfirmed recovery');
    emit('reconciliation', false);
    emit('confirmed');
  } catch (e) {
    if (started !== epoch) return;
    const status = details(e)?.status;
    if (scopeLoss(status)) {
      emit('reconciliation', false);
      emit('scopeLost', status);
    } else {
      own.value = null;
      recoverableUntil.value = null;
      feedback.value = 'uncertain';
    }
  } finally {
    if (started === epoch) pending.value = false;
  }
}
const modalOpen = computed({
  get: () => Boolean(mode.value),
  set: (value: boolean) => {
    if (!value && !pending.value) void dismiss();
  },
});
watch(
  () => (pending.value ? 'pending' : mode.value || recoveryConfirm.value ? 'draft' : 'idle'),
  (state) => emit('interaction', state),
  { flush: 'sync' },
);
const field = ref<HTMLInputElement>();
const readButton = ref<HTMLButtonElement>();
let action: HTMLElement | undefined;
let epoch = 0;
let controller: AbortController | undefined;
function reset() {
  epoch++;
  controller?.abort();
  pending.value = false;
  own.value = null;
  statusKnown.value = false;
  recoverableUntil.value = null;
  recoveryConfirm.value = false;
  mode.value = null;
  draft.value = '';
  commentDraft.value = '';
  archived.value = false;
  feedback.value = '';
}
watch(() => [props.rankingId, props.roundId], reset, { flush: 'sync' });
watch(
  () => props.canRate,
  (value) => {
    if (!value) mode.value = null;
  },
);
onMounted(() => {
  if (props.autoStatus && props.entryId) void read();
});
onBeforeUnmount(reset);
const details = (e: unknown) =>
  (e as { response?: { status?: number; data?: { data?: { code?: string } } } })?.response;
function scopeLoss(status: number | undefined): status is number {
  return status === 401 || status === 403 || status === 404;
}
async function read() {
  if (pending.value) return;
  const started = epoch;
  controller = new AbortController();
  pending.value = true;
  feedback.value = '';
  mode.value = null;
  try {
    if (props.autoStatus && props.entryId) {
      const value = await reviewService.own(
        { rankingId: props.rankingId, entryId: props.entryId, roundId: props.roundId },
        controller.signal,
      );
      if (started !== epoch) return;
      own.value = value.present
        ? { round_id: props.roundId, score: value.score, comment: value.comment ?? null }
        : null;
      statusKnown.value = true;
      recoverableUntil.value = value.recoverableUntil ?? null;
    } else {
      const value = await catalog.ownRating(props.rankingId, props.roundId, controller.signal);
      if (started !== epoch) return;
      own.value = value;
    }
    emit('reconciliation', false);
  } catch (e) {
    if (started !== epoch) return;
    own.value = null;
    const status = details(e)?.status;
    if (scopeLoss(status)) emit('scopeLost', status);
    else feedback.value = props.reconcile ? 'uncertain' : 'loadError';
  } finally {
    if (started === epoch) pending.value = false;
  }
}
async function edit(intent: RatingIntent, event: MouseEvent) {
  if (
    !props.canRate ||
    archived.value ||
    props.reconcile ||
    pending.value ||
    (intent === 'edit' && !own.value)
  )
    return;
  action = event.currentTarget as HTMLElement;
  mode.value = intent;
  feedback.value = '';
  draft.value =
    intent === 'edit' && validOwnScore(own.value?.score) ? String(own.value?.score) : '';
  commentDraft.value = intent === 'edit' ? (own.value?.comment ?? '') : '';
  await nextTick();
  field.value?.focus();
}
async function dismiss() {
  if (pending.value) return;
  mode.value = null;
  feedback.value = '';
  draft.value = '';
  commentDraft.value = '';
  await nextTick();
  (action?.isConnected ? action : readButton.value)?.focus();
}
async function save() {
  if (!mode.value || !props.canRate || archived.value || props.reconcile || pending.value) return;
  if (!/^(?:[0-9]|10)$/.test(draft.value)) {
    feedback.value = 'invalid';
    field.value?.focus();
    return;
  }
  let comment: string | null;
  try {
    comment = normalizeRatingComment(commentDraft.value);
  } catch {
    feedback.value = 'invalidComment';
    return;
  }
  const started = epoch,
    intent = mode.value;
  pending.value = true;
  feedback.value = '';
  emit('reconciliation', true);
  try {
    const value = await writeOwnRating(
      props.rankingId,
      props.roundId,
      intent,
      Number(draft.value),
      comment,
    );
    if (started !== epoch) return;
    own.value = value;
    recoverableUntil.value = null;
    statusKnown.value = true;
    mode.value = null;
    draft.value = '';
    commentDraft.value = '';
    emit('reconciliation', false);
    emit('confirmed');
    void identity.value?.refresh?.();
    feedback.value = 'saved';
  } catch (e) {
    if (started !== epoch) return;
    const response = details(e),
      status = response?.status,
      code = response?.data?.data?.code;
    if (scopeLoss(status)) {
      emit('reconciliation', false);
      emit('scopeLost', status);
    } else if (status === 400 && code === 'ranking.invalid_rating') {
      emit('reconciliation', false);
      feedback.value = 'invalid';
    } else if (status === 409 && code === 'ranking.archived_read_only') {
      emit('reconciliation', false);
      archived.value = true;
      mode.value = null;
      feedback.value = 'archived';
    } else {
      own.value = null;
      mode.value = null;
      feedback.value =
        status === 409 && code === 'ranking.rating_exists' ? 'duplicate' : 'uncertain';
    }
  } finally {
    if (started === epoch) {
      pending.value = false;
      await nextTick();
      if (started === epoch) {
        if (mode.value) field.value?.focus();
        else readButton.value?.focus();
      }
    }
  }
}
</script>
<template>
  <div class="mm-own-rating" :aria-busy="pending">
    <p v-if="own">
      {{ t('rankingDetail.ownScore') }}:
      {{ own.score === null ? t('rankingDetail.noNumericScore') : own.score }}
    </p>
    <p v-if="own?.comment" class="mm-own-comment">{{ own.comment }}</p>
    <div class="mm-own-actions">
      <button
        v-if="!autoStatus || reconcile || !statusKnown"
        ref="readButton"
        type="button"
        class="mm-button"
        :disabled="pending || Boolean(mode)"
        @click="read"
      >
        {{ t(reconcile ? 'rankingOwnRating.check' : 'rankingDetail.own') }}
      </button>
      <button
        v-if="canRate && !reconcile && !archived && !mode && (!autoStatus || statusKnown)"
        type="button"
        class="mm-button mm-button-primary"
        :disabled="pending"
        @click="edit(own ? 'edit' : 'create', $event)"
      >
        {{ t(own ? 'rankingOwnRating.edit' : 'rankingOwnRating.add') }}
      </button>
      <button
        v-if="autoStatus && own && canRate && !reconcile && !archived && !mode"
        class="mm-button mm-own-remove"
        :disabled="pending"
        type="button"
        @click="recoveryConfirm = true"
      >
        {{ t('rankingOwnRating.remove') }}
      </button>
      <button
        v-if="autoStatus && canRestore && canRate && !reconcile && !archived && !mode"
        class="mm-button"
        :disabled="pending"
        type="button"
        @click="changeRecovery('restore')"
      >
        {{ t('rankingOwnRating.restore') }}
      </button>
    </div>
    <p v-if="canRestore && recoverableUntil">
      {{
        t('rankingOwnRating.recoveryUntil', { date: new Date(recoverableUntil).toLocaleString() })
      }}
    </p>
    <BaseModal
      v-model="recoveryConfirm"
      strong
      :title="t('rankingOwnRating.remove')"
      :persistent="pending"
    >
      <p>{{ t('rankingOwnRating.removeWarning') }}</p>
      <div class="mm-own-actions">
        <button class="mm-button" type="button" @click="recoveryConfirm = false">
          {{ t('library.cancel') }}
        </button>
        <button
          class="mm-button mm-own-remove"
          type="button"
          :disabled="pending"
          @click="changeRecovery('remove')"
        >
          {{ t('rankingOwnRating.remove') }}
        </button>
      </div>
    </BaseModal>
    <component
      :is="autoStatus ? BaseModal : 'div'"
      v-if="mode"
      v-bind="
        autoStatus
          ? { modelValue: modalOpen, title: t('catalog.movie.yourRating'), persistent: pending }
          : {}
      "
      @update:model-value="modalOpen = $event"
    >
      <form
        class="mm-own-form"
        @submit.prevent="save"
        @keydown.esc.prevent.stop="dismiss"
        novalidate
      >
        <SelfIdentityBadges ref="identity" class="mm-own-identity" show-name />
        <p>{{ targetLabel }}</p>
        <label :for="inputId">{{ t('rankingOwnRating.score') }}</label>
        <div
          v-if="autoStatus"
          class="mm-score-options"
          role="group"
          :aria-label="t('rankingOwnRating.score')"
        >
          <button
            v-for="score in 11"
            :key="score"
            type="button"
            class="mm-score-option"
            :aria-pressed="draft === String(score - 1)"
            :disabled="pending"
            @click="draft = String(score - 1)"
          >
            {{ score - 1 }}
          </button>
        </div>
        <input
          :id="inputId"
          ref="field"
          v-model="draft"
          class="mm-own-input"
          type="text"
          :min="0"
          :max="10"
          :step="1"
          inputmode="numeric"
          autocomplete="off"
          :disabled="pending"
          :aria-invalid="feedback === 'invalid'"
          :aria-describedby="feedback === 'invalid' ? messageId : undefined"
        />
        <RatingCommentField v-model="commentDraft" :disabled="pending" />
        <div class="mm-own-actions">
          <button type="submit" class="mm-button mm-button-primary" :disabled="pending">
            {{ t(mode === 'create' ? 'rankingOwnRating.create' : 'rankingOwnRating.save') }}
          </button>
          <button type="button" class="mm-button" :disabled="pending" @click="dismiss">
            {{ t('rankingOwnRating.cancel') }}
          </button>
        </div>
      </form>
    </component>
    <p v-if="pending" role="status">{{ t('rankingDetail.loading') }}</p>
    <p
      v-else-if="feedback || reconcile"
      :id="messageId"
      :role="['saved', 'removed', 'restored'].includes(feedback) ? 'status' : 'alert'"
    >
      {{ t(`rankingOwnRating.${feedback || 'uncertain'}`) }}
    </p>
  </div>
</template>
<style scoped>
.mm-own-comment {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--mm-text);
  margin: 8px 0 12px;
}
.mm-own-identity {
  font-weight: 650;
}

.mm-score-options {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}
.mm-score-option {
  min-height: 44px;
  padding: 8px;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  background: var(--mm-raised);
  color: var(--mm-text);
  font-weight: 700;
  cursor: pointer;
}
.mm-score-option[aria-pressed='true'] {
  color: var(--mm-link);
  border-color: var(--mm-link);
  background: var(--mm-surface);
}
@media (max-width: 420px) {
  .mm-score-options {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.mm-own-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.mm-own-form {
  display: grid;
  gap: 10px;
  margin-top: 12px;
}
.mm-own-form p {
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-own-input {
  width: min(100%, 12rem);
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--mm-border);
  background: var(--mm-surface);
  color: var(--mm-text);
}
.mm-own-input:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
</style>
