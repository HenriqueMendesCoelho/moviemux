<script setup lang="ts">
import MediaScorePicker from '~/core/components/MediaScorePicker.vue';
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuntimeConfig } from '#imports';
import { useUserStore } from '~/core/stores/UserStore';
import RatingCommentField from './RatingCommentField.vue';
import { normalizeRatingComment } from '../utils/ratingComment';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { useCollectionEntryChanges } from '../composables/useCollectionEntryChanges';
import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import { collectionPoster } from '../utils/collectionPoster';
import { isValidEntryDescription, ENTRY_DESCRIPTION_LIMIT } from '../utils/entryDescription';
import type { RankingSummary } from '../services/RankingService';
import type { ImportReceipt } from '../services/RankingTmdbPickerService';
import catalogPicker, { CatalogPickerError } from '../services/RankingCatalogPickerService';
import FilmRecoveryDialog from './FilmRecoveryDialog.vue';
import { confirmFilmRecovery } from '../utils/filmRecoveryConfirmation';
import {
  attachQuickFilm,
  exactCatalogFilm,
  mayRate,
  quickCollections,
  QuickAddUnavailable,
  readQuickRating,
  submitQuickRating,
  validQuickFilm,
  type QuickCollectionFilm,
} from '../services/QuickCollectionAddService';

const recoveryDialog = ref<InstanceType<typeof FilmRecoveryDialog>>();
const props = defineProps<{ modelValue: boolean; film: QuickCollectionFilm }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; hide: [] }>();
const { t, locale } = useI18n();
const user = useUserStore();
const changes = useCollectionEntryChanges();
const progression = useProgressionStore();
const config = useRuntimeConfig();
const shown = computed(() => props.modelValue && user.user.isLoged && validQuickFilm(props.film));
const providerEnabled = computed(() => String(config.public.rankingTmdbPickerEnabled) === 'true');
const poster = computed(() =>
  collectionPoster(props.film.poster ?? null, String(config.public.tmdbImageBase ?? ''), 'w154'),
);
const searchId = useId(),
  noteId = useId(),
  groupId = useId(),
  formId = useId(),
  hintId = useId();
const choices = ref<RankingSummary[]>([]);
const dialogBody = ref<HTMLDivElement>();
const destinationList = ref<HTMLDivElement>();
const listOverflow = ref(false);
let listObserver: ResizeObserver | undefined;
const query = ref(''),
  selected = ref(''),
  note = ref('');
const score = ref<number | null>(null);
const ratingComment = ref('');
const selectedComment = ref<string | null>(null);
const loading = ref(false),
  busy = ref(false),
  issue = ref('');
const receipt = ref<ImportReceipt>();
const attachedTo = ref('');
const selectedRating = ref<number | null>(null);
const ratingState = ref<'none' | 'pending' | 'confirmed' | 'failed' | 'occupied' | 'retry'>('none');
const uncertain = ref(false);
const destination = computed(() => choices.value.find((row) => row.ranking_id === selected.value));
const filteredChoices = computed(() =>
  choices.value.filter((row) =>
    (row.name ?? t('rankings.unnamed'))
      .toLocaleLowerCase(locale.value)
      .includes(query.value.trim().toLocaleLowerCase(locale.value)),
  ),
);
const canRate = computed(() => !!destination.value && mayRate(destination.value));
const noteValid = computed(() => isValidEntryDescription(note.value));
const language = computed(() =>
  locale.value === 'pt-BR' ? ('pt-BR' as const) : ('en-US' as const),
);
const resultLink = computed(() =>
  receipt.value && attachedTo.value
    ? `/movies/collections/${attachedTo.value}/films/${receipt.value.entryId}`
    : undefined,
);
let generation = 0;
let request: AbortController | undefined;
function reset() {
  generation++;
  recoveryDialog.value?.cancel();
  request?.abort();
  request = undefined;
  choices.value = [];
  listOverflow.value = false;
  query.value = selected.value = note.value = issue.value = attachedTo.value = '';
  score.value = selectedRating.value = selectedComment.value = null;
  ratingComment.value = '';
  receipt.value = undefined;
  ratingState.value = 'none';
  loading.value = busy.value = uncertain.value = false;
}
function current(start: number, req: AbortController) {
  return generation === start && shown.value && !req.signal.aborted;
}
async function load() {
  if (!shown.value || loading.value || busy.value) return;
  const start = generation;
  request?.abort();
  const req = new AbortController();
  request = req;
  loading.value = true;
  issue.value = '';
  try {
    const rows = await quickCollections(req.signal);
    if (current(start, req))
      choices.value = rows.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', locale.value));
  } catch {
    if (current(start, req)) issue.value = 'loadFailed';
  } finally {
    if (current(start, req)) loading.value = false;
  }
}
watch(
  [shown, () => props.film.tmdbId, () => user.user.id, () => user.user.generation],
  () => {
    reset();
    if (shown.value) void load();
  },
  { immediate: true, flush: 'sync' },
);
watch(query, () => {
  if (selected.value && !filteredChoices.value.some((row) => row.ranking_id === selected.value))
    selected.value = '';
});
function measureList() {
  const list = destinationList.value;
  listOverflow.value = !!list && list.scrollHeight > list.clientHeight + 1;
}
function revealWithin(container: HTMLElement, row: HTMLElement) {
  const viewport = container.getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  const top = viewport.top + container.clientTop + 2;
  const bottom = viewport.top + container.clientTop + container.clientHeight - 2;
  if (bounds.top < top) container.scrollTop += bounds.top - top;
  else if (bounds.bottom > bottom) container.scrollTop += bounds.bottom - bottom;
}
function revealSelection() {
  const list = destinationList.value;
  const row = list?.querySelector<HTMLElement>('.mm-quick-destination.selected');
  if (!list || !row) return;
  revealWithin(list, row);
  if (dialogBody.value) revealWithin(dialogBody.value, row);
}
watch(
  destinationList,
  (list) => {
    listObserver?.disconnect();
    listObserver = undefined;
    if (list && typeof ResizeObserver !== 'undefined') {
      listObserver = new ResizeObserver(measureList);
      listObserver.observe(list);
    }
    measureList();
  },
  { flush: 'post' },
);
watch(
  filteredChoices,
  () => {
    measureList();
    revealSelection();
  },
  { flush: 'post' },
);
watch(selected, () => {
  score.value = null;
  ratingComment.value = '';
  issue.value = '';
  void nextTick(revealSelection);
});
onBeforeUnmount(() => {
  listObserver?.disconnect();
  reset();
});
function close() {
  if (busy.value) return;
  emit('update:modelValue', false);
}
function record(id: string, value: ImportReceipt) {
  receipt.value = value;
  attachedTo.value = id;
  uncertain.value = false;
  changes.record(id, value);
  void progression.refresh();
}
function applyRatingResult(result: 'confirmed' | 'occupied' | 'absent') {
  ratingState.value = result === 'absent' ? 'retry' : result;
  if (result === 'confirmed') void progression.refresh();
}
async function submit() {
  if (!destination.value || busy.value || receipt.value || uncertain.value || !noteValid.value)
    return;
  const id = destination.value.ranking_id;
  const wanted = canRate.value ? score.value : null;
  let comment: string | null = null;
  try {
    if (wanted !== null) comment = normalizeRatingComment(ratingComment.value);
  } catch {
    issue.value = 'invalidRatingComment';
    return;
  }
  selectedRating.value = wanted;
  selectedComment.value = comment;
  const start = generation;
  request?.abort();
  const req = new AbortController();
  request = req;
  busy.value = true;
  issue.value = '';
  try {
    const result = await confirmFilmRecovery(
      () =>
        attachQuickFilm(
          id,
          props.film,
          note.value,
          language.value,
          providerEnabled.value,
          req.signal,
          wanted !== null,
        ),
      () => recoveryDialog.value?.ask() ?? Promise.resolve(false),
      () => current(start, req) && selected.value === id,
      (recovery) => catalogPicker.add(id, recovery.movie_id, undefined, recovery.removal_token),
    );
    if (!current(start, req) || !result) return;
    record(id, result);
    if (result.disposition === 'new' && wanted !== null) {
      ratingState.value = 'pending';
      try {
        const outcome = await submitQuickRating(id, result.entryId, wanted, req.signal, comment);
        if (current(start, req)) applyRatingResult(outcome);
      } catch {
        if (current(start, req)) ratingState.value = 'failed';
      }
    }
  } catch (error) {
    if (!current(start, req)) return;
    if (error instanceof QuickAddUnavailable)
      issue.value = error.kind === 'provider' ? 'providerDisabled' : 'permissionChanged';
    else if (error instanceof CatalogPickerError && error.code === 'ranking.entry_recovery_expired')
      issue.value = 'recoveryExpired';
    else if (
      [400, 401, 403, 404, 409].includes(
        error instanceof CatalogPickerError
          ? (error.status ?? 0)
          : ((error as { response?: { status?: number } })?.response?.status ?? 0),
      )
    )
      issue.value = 'attachFailed';
    else {
      uncertain.value = true;
      attachedTo.value = id;
      issue.value = 'attachUncertain';
    }
  } finally {
    if (current(start, req)) busy.value = false;
  }
}
async function reconcileAttach() {
  if (!uncertain.value || !attachedTo.value || busy.value) return;
  const start = generation,
    id = attachedTo.value;
  request?.abort();
  const req = new AbortController();
  request = req;
  busy.value = true;
  try {
    const match = await exactCatalogFilm(id, props.film, language.value, req.signal);
    if (!current(start, req)) return;
    if (match?.already_added && match.entry_id) {
      record(id, { entryId: match.entry_id, disposition: 'verified' });
      issue.value = '';
    } else issue.value = 'notConfirmed';
  } catch {
    if (current(start, req)) issue.value = 'checkFailed';
  } finally {
    if (current(start, req)) busy.value = false;
  }
}
async function reconcileRating(retry = false) {
  if (
    !receipt.value ||
    receipt.value.disposition !== 'new' ||
    selectedRating.value === null ||
    busy.value ||
    (retry ? ratingState.value !== 'retry' : ratingState.value !== 'failed')
  )
    return;
  const id = attachedTo.value,
    entry = receipt.value.entryId,
    wanted = selectedRating.value;
  const start = generation;
  request?.abort();
  const req = new AbortController();
  request = req;
  busy.value = true;
  try {
    const result = retry
      ? await submitQuickRating(id, entry, wanted, req.signal, selectedComment.value)
      : (await readQuickRating(id, entry, wanted, req.signal, selectedComment.value)).status;
    if (current(start, req)) applyRatingResult(result);
  } catch {
    if (current(start, req)) ratingState.value = 'failed';
  } finally {
    if (current(start, req)) busy.value = false;
  }
}
</script>
<template>
  <BaseModal
    :model-value="shown"
    :title="t('quickCollectionAdd.title')"
    :request-close="close"
    class="mm-quick-collection-add"
    glass
    :persistent="busy"
    @hide="emit('hide')"
  >
    <template v-if="shown">
      <div ref="dialogBody" class="mm-quick-body">
        <header class="mm-quick-film">
          <div class="mm-quick-poster">
            <img v-if="poster" :src="poster" alt="" width="68" height="102" /><BaseIcon
              v-else
              name="grid"
            />
          </div>
          <div>
            <p class="mm-eyebrow">{{ t('quickCollectionAdd.film') }}</p>
            <h3>{{ film.title }}</h3>
            <small v-if="film.year" class="mm-muted">{{ film.year }}</small>
          </div>
        </header>
        <section v-if="receipt" class="mm-quick-result" role="status">
          <strong class="mm-quick-confirmed"
            ><BaseIcon name="check" />{{
              t(
                receipt.disposition === 'new'
                  ? 'quickCollectionAdd.added'
                  : 'quickCollectionAdd.present',
              )
            }}</strong
          >
          <p v-if="receipt.disposition !== 'new' && selectedRating !== null">
            {{ t('quickCollectionAdd.existingRating') }}
          </p>
          <p v-if="ratingState === 'pending'">{{ t('quickCollectionAdd.savingRating') }}</p>
          <p v-else-if="ratingState === 'confirmed'">
            {{ t('quickCollectionAdd.scoreSaved', { score: selectedRating }) }}
          </p>
          <p v-else-if="ratingState === 'failed'" role="alert">
            {{ t('quickCollectionAdd.ratingFailed') }}
          </p>
          <p v-else-if="ratingState === 'occupied'">{{ t('quickCollectionAdd.ratingOccupied') }}</p>
          <p v-else-if="ratingState === 'retry'">{{ t('quickCollectionAdd.ratingAbsent') }}</p>
          <div class="mm-quick-actions">
            <button
              v-if="ratingState === 'failed'"
              type="button"
              class="mm-button"
              :disabled="busy"
              @click="reconcileRating()"
            >
              {{ t('quickCollectionAdd.checkRating') }}
            </button>
            <button
              v-if="ratingState === 'retry'"
              type="button"
              class="mm-button mm-button-primary"
              :disabled="busy"
              @click="reconcileRating(true)"
            >
              {{ t('quickCollectionAdd.retryRating') }}
            </button>
            <NuxtLink
              v-if="resultLink && !busy"
              :to="resultLink"
              class="mm-button mm-button-primary"
              @click="close"
              >{{ t('quickCollectionAdd.viewFilm') }}</NuxtLink
            >
            <button type="button" class="mm-button" :disabled="busy" @click="close">
              {{ t('quickCollectionAdd.done') }}
            </button>
          </div>
        </section>
        <section v-else-if="uncertain" class="mm-quick-result" role="alert">
          <p>{{ t('quickCollectionAdd.' + issue) }}</p>
          <button class="mm-button" type="button" :disabled="busy" @click="reconcileAttach">
            {{ t('quickCollectionAdd.checkCollection') }}
          </button>
        </section>
        <form v-else :id="formId" class="mm-quick-form" @submit.prevent="submit">
          <label :for="searchId">{{ t('quickCollectionAdd.choose') }}</label>
          <input
            :id="searchId"
            v-model="query"
            type="search"
            :placeholder="t('quickCollectionAdd.search')"
            :disabled="loading || busy"
            autocomplete="off"
          />
          <p v-if="loading" role="status">{{ t('components.loading') }}</p>
          <button v-else-if="issue === 'loadFailed'" type="button" class="mm-button" @click="load">
            {{ t('components.retry') }}
          </button>
          <p v-else-if="!filteredChoices.length" class="mm-muted">
            {{ t('quickCollectionAdd.empty') }}
          </p>
          <div
            v-else
            ref="destinationList"
            class="mm-quick-destinations"
            :class="{ 'mm-quick-destinations-scroll': listOverflow }"
            role="group"
            :aria-label="t('quickCollectionAdd.choose')"
            :aria-describedby="listOverflow ? hintId : undefined"
          >
            <label
              v-for="row in filteredChoices"
              :key="row.ranking_id"
              class="mm-quick-destination"
              :class="{ selected: selected === row.ranking_id }"
            >
              <input
                v-model="selected"
                :name="groupId"
                type="radio"
                :value="row.ranking_id"
                :disabled="busy"
                required
              />
              <span>{{ row.name || t('rankings.unnamed') }}</span
              ><BaseIcon v-if="selected === row.ranking_id" name="check" />
            </label>
          </div>
          <p v-if="listOverflow" :id="hintId" class="mm-quick-scroll-hint mm-muted">
            <BaseIcon name="chevron-down" />{{ t('quickCollectionAdd.scrollCollections') }}
          </p>
          <template v-if="destination">
            <fieldset v-if="canRate" class="mm-quick-score" :disabled="busy">
              <legend>{{ t('quickCollectionAdd.optionalScore') }}</legend>
              <p class="mm-muted">{{ t('quickCollectionAdd.scoreHint') }}</p>
              <MediaScorePicker
                v-model="score"
                class="mm-quick-scores"
                :label="t('quickCollectionAdd.optionalScore')"
                :disabled="busy"
                allow-deselect
              />
              <button v-if="score !== null" type="button" class="mm-link" @click="score = null">
                {{ t('quickCollectionAdd.clearScore') }}
              </button>
              <RatingCommentField v-if="score !== null" v-model="ratingComment" :disabled="busy" />
            </fieldset>
            <p v-else class="mm-muted">{{ t('quickCollectionAdd.noRatingPermission') }}</p>
            <label :for="noteId">{{ t('quickCollectionAdd.note') }}</label>
            <textarea
              :id="noteId"
              v-model="note"
              :disabled="busy"
              rows="2"
              :aria-invalid="!noteValid"
              :placeholder="t('quickCollectionAdd.notePlaceholder')"
            />
            <small class="mm-muted"
              >{{ Array.from(note).length }}/{{ ENTRY_DESCRIPTION_LIMIT }}</small
            >
          </template>
          <p v-if="issue" role="alert">{{ t('quickCollectionAdd.' + issue) }}</p>
        </form>
      </div>
      <footer v-if="!receipt && !uncertain" class="mm-quick-actions mm-quick-form-actions">
        <button
          type="submit"
          :form="formId"
          class="mm-button mm-quick-add"
          :aria-label="t(busy ? 'quickCollectionAdd.saving' : 'quickCollectionAdd.add')"
          :disabled="!destination || busy || loading || !noteValid"
        >
          <BaseIcon name="plus" />
          {{ t(busy ? 'quickCollectionAdd.saving' : 'quickCollectionAdd.addShort') }}
        </button>
        <button type="button" class="mm-button mm-quick-cancel" :disabled="busy" @click="close">
          <BaseIcon name="close" />
          {{ t('quickCollectionAdd.cancel') }}
        </button>
      </footer>
    </template>
    <FilmRecoveryDialog ref="recoveryDialog" />
  </BaseModal>
</template>
<style scoped>
.mm-quick-collection-add {
  overflow: hidden;
}
.mm-quick-collection-add :deep(> .mm-modal-content) {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  max-height: calc(90dvh - 2px);
  padding: clamp(16px, 4vw, 24px);
}
.mm-quick-collection-add :deep(> .mm-modal-content > .mm-modal-header) {
  flex: 0 0 auto;
  margin-bottom: 14px;
  flex-wrap: nowrap;
  gap: 8px;
  background: transparent;
}
.mm-quick-collection-add :deep(> .mm-modal-content > .mm-modal-header h2) {
  flex: 1 1 0;
  font-size: clamp(1.15rem, 4.5vw, 1.6rem);
}
.mm-quick-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: -3px;
  padding: 3px;
  scrollbar-width: thin;
}
.mm-quick-film {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 12px;
  margin-bottom: 16px;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  background: var(--mm-control-bg);
}
.mm-quick-film > div:last-child {
  min-width: 0;
}
.mm-quick-film h3 {
  margin: 4px 0;
  overflow-wrap: anywhere;
  font-size: 1.05rem;
}
.mm-quick-poster {
  width: 58px;
  height: 87px;
  flex: 0 0 auto;
  background: var(--mm-raised);
  border-radius: 8px;
  overflow: hidden;
  display: grid;
  place-items: center;
}
.mm-quick-poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mm-quick-form,
.mm-quick-result {
  display: grid;
  gap: 10px;
}
.mm-quick-form label,
.mm-quick-score legend {
  font-weight: 650;
}
.mm-quick-form input[type='search'],
.mm-quick-form textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  background: var(--mm-control-bg);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  color: var(--mm-text);
  padding: 10px 12px;
  font: inherit;
  min-height: 44px;
}
.mm-quick-destinations {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-block-size: 15rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 3px;
  margin: -3px;
  scrollbar-width: thin;
  scrollbar-color: var(--mm-muted) transparent;
}
.mm-quick-destinations-scroll {
  scrollbar-gutter: stable;
}
.mm-quick-scroll-hint {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.8rem;
  margin: 0;
}
.mm-quick-scroll-hint svg {
  width: 14px;
  height: 14px;
}
.mm-quick-destination {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  cursor: pointer;
}
.mm-quick-destination span {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}
.mm-quick-destination.selected {
  border-color: var(--mm-link);
  background: var(--mm-raised);
}
.mm-quick-destination input {
  accent-color: var(--mm-link);
  flex-shrink: 0;
}
.mm-quick-destination svg {
  width: 18px;
  flex-shrink: 0;
  color: var(--mm-link);
}
.mm-quick-score {
  min-width: 0;
  border: 0;
  margin: 4px 0;
  padding: 0;
}
.mm-quick-score p {
  font-size: 0.8rem;
  margin: 4px 0 8px;
}
.mm-quick-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.mm-quick-actions .mm-button {
  min-height: 44px;
  white-space: nowrap;
}
.mm-quick-form-actions {
  flex: 0 0 auto;
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px solid var(--mm-border);
  background: transparent;
}
.mm-quick-form-actions .mm-button {
  justify-content: center;
  gap: 6px;
}
.mm-quick-form-actions .mm-button svg {
  width: 16px;
  height: 16px;
}
.mm-quick-add:not(:disabled) {
  color: light-dark(#24613f, #9ad5af);
  background: rgb(42 152 91 / 12%);
  border-color: rgb(42 152 91 / 32%);
}
.mm-quick-add:not(:disabled):hover {
  background: rgb(42 152 91 / 20%);
}
.mm-quick-cancel:not(:disabled) {
  color: light-dark(#8a3545, #e7a6b0);
  background: rgb(204 69 91 / 12%);
  border-color: rgb(204 69 91 / 30%);
}
.mm-quick-cancel:not(:disabled):hover {
  background: rgb(204 69 91 / 20%);
}
.mm-quick-confirmed {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--mm-link);
}
.mm-quick-confirmed svg {
  width: 20px;
}
@media (max-width: 430px) {
  .mm-quick-actions .mm-button {
    flex: 1 1 auto;
  }
  .mm-quick-form-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .mm-quick-form-actions .mm-button {
    min-width: 0;
    padding-inline: 6px;
    gap: 4px;
    font-size: 0.84rem;
    line-height: 1.2;
  }
}
</style>
