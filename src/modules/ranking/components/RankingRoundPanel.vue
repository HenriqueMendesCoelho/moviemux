<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import type { RankingRound } from '../services/RankingCatalogService';
import service, {
  type RoundAggregate,
  type RoundDisclosure,
  type RoundScope,
} from '../services/RankingRoundService';
import { formatRatingMean } from '../utils/formatRatingMean';
import RankingOwnRating from './RankingOwnRating.vue';
import RankingRatingCopy from './RankingRatingCopy.vue';
import CollectionRoundReviewTable from './CollectionRoundReviewTable.vue';
import CollectionRoundParticipants from './CollectionRoundParticipants.vue';
import RankingManualReveal from './RankingManualReveal.vue';

const props = defineProps<{
  rankingId: string;
  entryId: string;
  entryTitle: string;
  round: RankingRound;
  canRate: boolean;
  reconcile: boolean;
  movieId?: string;
  copyEnabled?: boolean;
  fullFilm?: boolean;
  autoOpen?: boolean;
  hideRoundHeader?: boolean;
  pollingRevision?: number;
}>();
const emit = defineEmits<{
  transitioned: [scope: RoundScope];
  concealed: [scope: RoundScope, revealed: false | null];
  scopeLost: [status: number];
  ownScopeLost: [status: number];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
  reconciliation: [required: boolean];
  confirmed: [];
}>();
const user = useUserStore();
const { t, locale } = useI18n();
const roundId = useId(),
  regionId = useId();
const opened = ref(false),
  opening = ref(false),
  aggregating = ref(false);
const initialAggregate = ref(false);
const feedback = ref(''),
  aggregateError = ref(false);
const projection = ref<RoundDisclosure | null>(null),
  aggregate = ref<RoundAggregate | null>(null);
const toggle = ref<HTMLButtonElement>();
const interaction = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
const closeHint = ref(false);
const reviewRevision = ref(0);
const ownInteraction = ref<'idle' | 'draft' | 'pending'>('idle');
const copyInteraction = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
const revealInteraction = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
watch(
  [ownInteraction, copyInteraction, revealInteraction],
  ([own, copy, reveal]) => {
    markInteraction(
      own === 'pending' || copy === 'pending' || reveal === 'pending'
        ? 'pending'
        : copy === 'uncertain' || reveal === 'uncertain'
          ? 'uncertain'
          : own === 'draft' || copy === 'draft' || reveal === 'draft'
            ? 'draft'
            : 'idle',
    );
  },
  { flush: 'sync' },
);
function markInteraction(state: 'idle' | 'draft' | 'pending' | 'uncertain') {
  if (!opened.value && state !== 'idle') return;
  interaction.value = state;
  closeHint.value = false;
  emit('interaction', state);
}
let known = props.round.revealed;
let epoch = 0,
  aggregateEpoch = 0;
let detailRequest: AbortController | undefined, aggregateRequest: AbortController | undefined;
const label = computed(() => t('rankingDetail.round', { number: props.round.number }));
function scope(): RoundScope {
  return { rankingId: props.rankingId, entryId: props.entryId, roundId: props.round.round_id };
}
function clear() {
  epoch++;
  aggregateEpoch++;
  detailRequest?.abort();
  aggregateRequest?.abort();
  opened.value = false;
  ownInteraction.value = 'idle';
  copyInteraction.value = 'idle';
  revealInteraction.value = 'idle';
  markInteraction('idle');
  opening.value = false;
  aggregating.value = false;
  initialAggregate.value = false;
  projection.value = null;
  aggregate.value = null;
  feedback.value = '';
  aggregateError.value = false;
}
watch(
  [
    () => props.rankingId,
    () => props.entryId,
    () => props.round.round_id,
    () => user.user.generation,
    () => user.user.isLoged,
  ],
  () => {
    clear();
    known = props.round.revealed;
  },
  { flush: 'sync' },
);
watch(
  () => props.round.revealed,
  (value) => {
    if (opened.value && projection.value?.revealed === true && value !== true)
      conceal(value, false);
    else if (!opened.value && known !== true) known = value;
  },
);
onMounted(() => {
  if (props.autoOpen && props.fullFilm) void open();
});
onBeforeUnmount(clear);
function conceal(value: false | null, notify = true) {
  const wasRevealed = projection.value?.revealed === true;
  aggregateEpoch++;
  aggregateRequest?.abort();
  aggregating.value = false;
  initialAggregate.value = false;
  aggregate.value = null;
  known = value;
  if (projection.value) projection.value = { ...projection.value, revealed: value };
  if (wasRevealed && notify) emit('concealed', scope(), value);
}
function statusOf(e: unknown) {
  return (e as { response?: { status?: number } })?.response?.status;
}
function denied(status: number | undefined): status is number {
  return status === 401 || status === 403 || status === 404;
}
async function close() {
  if (interaction.value !== 'idle') {
    closeHint.value = true;
    return;
  }
  clear();
  await nextTick();
  toggle.value?.focus();
}
watch(
  () => props.pollingRevision,
  () => {
    if (opened.value && interaction.value === 'idle' && !props.reconcile) {
      void refreshAggregate(true);
      reviewRevision.value++;
    }
  },
);
async function refreshAggregate(readOnlyPoll = false) {
  if (!opened.value || (!readOnlyPoll && projection.value?.revealed !== true) || !user.user.isLoged)
    return;
  const started = epoch,
    request = ++aggregateEpoch,
    current = scope();
  aggregateRequest?.abort();
  aggregateRequest = new AbortController();
  initialAggregate.value =
    !readOnlyPoll && aggregate.value === null && projection.value?.revealed === true;
  aggregating.value = true;
  try {
    const value = await service.aggregate(current, aggregateRequest.signal);
    if (started !== epoch || request !== aggregateEpoch) return;
    if (value.round_id !== current.roundId) {
      aggregateError.value = true;
      return;
    }
    aggregateError.value = false;
    if (value.revealed !== true) {
      conceal(value.revealed);
      if (!readOnlyPoll) aggregateError.value = true;
      return;
    }
    if (projection.value && projection.value.revealed !== true) {
      projection.value = { ...projection.value, revealed: true };
      known = true;
      emit('transitioned', current);
    }
    aggregate.value = value;
  } catch (e) {
    if (started !== epoch || request !== aggregateEpoch) return;
    const status = statusOf(e);
    if (denied(status)) {
      clear();
      feedback.value = 'unavailable';
      emit('scopeLost', status);
    } else aggregateError.value = true;
  } finally {
    if (started === epoch && request === aggregateEpoch) {
      aggregating.value = false;
      initialAggregate.value = false;
    }
  }
}
async function open() {
  if (opened.value || opening.value || !user.user.isLoged) return;
  const started = ++epoch,
    current = scope(),
    expectedNumber = props.round.number;
  detailRequest = new AbortController();
  opening.value = true;
  feedback.value = '';
  try {
    const result = await service.enter(current, detailRequest.signal);
    if (started !== epoch) return;
    if (result.round_id !== current.roundId || result.round_number !== expectedNumber) {
      feedback.value = 'unavailable';
      return;
    }
    const transitioned = known === false && result.revealed === true;
    known = result.revealed;
    projection.value = result;
    opened.value = true;
    if (transitioned) emit('transitioned', current);
    if (result.revealed === true) void refreshAggregate();
  } catch (e) {
    if (started !== epoch) return;
    projection.value = null;
    aggregate.value = null;
    const status = statusOf(e);
    feedback.value = denied(status) ? 'unavailable' : 'openError';
    if (denied(status)) emit('scopeLost', status);
  } finally {
    if (started === epoch) opening.value = false;
  }
}
function ownScopeLost(status: number) {
  clear();
  feedback.value = 'unavailable';
  emit('ownScopeLost', status);
}
function manuallyRevealed(current: RoundScope) {
  if (
    !projection.value ||
    current.rankingId !== props.rankingId ||
    current.entryId !== props.entryId ||
    current.roundId !== props.round.round_id
  )
    return;
  projection.value = { ...projection.value, revealed: true };
  known = true;
  emit('transitioned', current);
  confirmed();
}
function confirmed() {
  reviewRevision.value++;
  emit('confirmed');
  void refreshAggregate();
}
</script>
<template>
  <article class="mm-ranking-round" :aria-labelledby="roundId">
    <h3 :id="roundId" :class="{ 'mm-sr-only': hideRoundHeader }">{{ label }}</h3>
    <button
      v-if="!hideRoundHeader || !opened"
      ref="toggle"
      type="button"
      class="mm-button"
      :aria-expanded="opened"
      :aria-controls="regionId"
      :aria-describedby="roundId"
      :disabled="opening"
      @click="opened ? close() : open()"
    >
      {{ t(opened ? 'rankingRoundPanel.close' : 'rankingRoundPanel.open') }}
    </button>
    <p v-if="closeHint" role="status">
      {{
        t(interaction === 'pending' ? 'rankingRoundPanel.busy' : 'rankingRoundPanel.finishDraft')
      }}
    </p>
    <p v-if="opening" role="status">{{ t('rankingDetail.loading') }}</p>
    <p v-if="feedback" role="alert">{{ t(`rankingRoundPanel.${feedback}`) }}</p>
    <div :id="regionId" class="mm-round-content" :hidden="!opened">
      <template v-if="opened && projection">
        <div :class="{ 'mm-round-summary': fullFilm }">
          <p v-if="round.description" class="mm-round-description">{{ round.description }}</p>
          <p class="mm-round-status" :class="{ 'mm-round-revealed': projection.revealed === true }">
            {{
              t(
                projection.revealed === true
                  ? 'rankingDetail.revealed'
                  : projection.revealed === false
                    ? 'rankingDetail.hidden'
                    : 'rankingDetail.unknownReveal',
              )
            }}
          </p>
          <RankingManualReveal
            :scope="scope()"
            :round-number="round.number"
            :eligible="round.can_reveal === true"
            :hidden="projection.revealed === false"
            :blocked="ownInteraction !== 'idle' || copyInteraction !== 'idle' || reconcile"
            @interaction="revealInteraction = $event"
            @revealed="manuallyRevealed"
            @scope-lost="ownScopeLost"
          />
          <p v-if="aggregating" :class="{ 'mm-sr-only': !initialAggregate }" role="status">
            {{ t('rankingDetail.loading') }}
          </p>
          <div v-if="aggregateError" role="alert">
            <p>{{ t('rankingRoundPanel.aggregateError') }}</p>
            <button type="button" class="mm-button" @click="refreshAggregate(true)">
              {{ t('rankingDetail.retry') }}
            </button>
          </div>
          <template v-if="aggregate?.revealed === true">
            <p v-if="aggregate.votes === 0n">{{ t('rankingRoundPanel.noVotes') }}</p>
            <p v-else class="mm-round-average">
              {{ t('rankingRoundPanel.mean') }}:
              <strong>{{ formatRatingMean(aggregate.total, aggregate.votes, locale) }}</strong>
              <span class="mm-sr-only"
                >{{ t('rankingDetail.exactRatio') }} {{ aggregate.total.toString() }} /
                {{ aggregate.votes.toString() }}</span
              >
            </p>
          </template>
          <RankingOwnRating
            v-if="
              copyInteraction === 'idle' &&
              revealInteraction !== 'pending' &&
              revealInteraction !== 'uncertain'
            "
            :ranking-id="rankingId"
            :entry-id="entryId"
            :auto-status="fullFilm"
            :round-id="round.round_id"
            :target-label="`${entryTitle} · ${label}`"
            :can-rate="canRate"
            :reconcile="reconcile"
            @scope-lost="ownScopeLost"
            @interaction="ownInteraction = $event"
            @reconciliation="emit('reconciliation', $event)"
            @confirmed="confirmed"
          />
        </div>
        <CollectionRoundParticipants
          v-if="fullFilm && projection.revealed === false"
          :scope="scope()"
          :revision="reviewRevision"
          @scope-lost="ownScopeLost"
        />
        <CollectionRoundReviewTable
          v-if="fullFilm && projection.revealed === true"
          :scope="scope()"
          :revision="reviewRevision"
          @scope-lost="ownScopeLost"
          @concealed="conceal"
        />
        <RankingRatingCopy
          v-if="copyEnabled && canRate && movieId && !reconcile"
          :destination="scope()"
          :movie-id="movieId"
          :blocked="ownInteraction !== 'idle' || revealInteraction !== 'idle'"
          @interaction="copyInteraction = $event"
          @scope-lost="ownScopeLost"
          @confirmed="confirmed"
        />
      </template>
    </div>
  </article>
</template>
<style scoped>
.mm-ranking-round {
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-ranking-round h3 {
  margin: 0 0 8px;
}
.mm-round-content {
  margin-top: 12px;
  min-width: 0;
}
.mm-round-content[hidden] {
  display: none;
}
.mm-round-description {
  white-space: pre-wrap;
}
.mm-round-summary {
  display: grid;
  gap: 12px;
  margin-bottom: 20px;
  padding: 18px 20px;
  border: 1px solid var(--mm-border);
  border-radius: 16px;
  background: linear-gradient(135deg, var(--mm-tint), transparent 75%), var(--mm-glass);
  box-shadow: var(--mm-shadow-panel);
}
.mm-round-summary > p {
  margin: 0;
}
.mm-round-summary .mm-round-status {
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--mm-border);
  color: var(--mm-muted);
  font-size: 0.875rem;
  font-weight: 600;
}
.mm-round-summary .mm-round-revealed {
  color: var(--mm-link);
  border-color: var(--mm-link);
}
.mm-round-summary .mm-round-average strong {
  color: var(--mm-link);
  font-size: 1.25rem;
}
.mm-round-summary :deep(.mm-own-rating > p) {
  margin: 0 0 12px;
}
@media (max-width: 500px) {
  .mm-round-summary {
    padding: 14px;
  }
}
</style>
