<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { useUserStore } from '~/core/stores/UserStore';
import service from '../services/DiscordBackfillService';
import {
  discordBackfillBatches,
  discordBackfillModes,
  eligibleDiscordBackfill,
  type DiscordBackfillItem,
  type DiscordBackfillMode,
  type DiscordBackfillOutcome,
} from '../utils/discordBackfillContract';

const props = defineProps<{ rankingId: string; entryId?: string; disabled?: boolean }>();
const emit = defineEmits<{ pending: [value: boolean] }>();
const { t } = useI18n();
const user = useUserStore();
type DisplayOutcome =
  DiscordBackfillOutcome | 'SUBMISSION_REJECTED' | 'SUBMISSION_UNCERTAIN' | 'NOT_SUBMITTED';
const opened = ref(false);
const loading = ref(false);
const writing = ref(false);
const confirming = ref(false);
const previewed = ref(false);
const revision = ref<string | null>(null);
const enabled = ref(false);
const nextAfter = ref<string | null>(null);
const items = ref<DiscordBackfillItem[]>([]);
const selected = ref(new Set<string>());
const outcomes = ref(new Map<string, DisplayOutcome>());
const query = ref('');
const mode = ref<DiscordBackfillMode>('SEND_MISSING');
const previewError = ref('');
const submissionError = ref('');
const submittedCount = ref(0);
const submissionTotal = ref(0);
const completed = ref(false);
let epoch = 0;
let readAbort: AbortController | undefined;

const key = (suffix: string) => `rankingIntegrations.history.${suffix}`;
const normalized = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
const shown = computed(() => {
  const search = normalized(query.value.trim());
  return search
    ? items.value.filter((item) => normalized(item.title).includes(search))
    : items.value;
});
const eligibleShown = computed(() =>
  shown.value.filter((item) => eligibleDiscordBackfill(item.status, mode.value)),
);
const canEdit = computed(
  () =>
    enabled.value &&
    !!revision.value &&
    !loading.value &&
    !writing.value &&
    !confirming.value &&
    !completed.value &&
    !previewError.value,
);
const canSubmit = computed(() => canEdit.value && selected.value.size > 0);
const grouped = computed(() => {
  const values = [...outcomes.value.values()];
  return {
    queued: values.filter((x) => x === 'QUEUED' || x === 'ALREADY_QUEUED').length,
    synced: values.filter((x) => x === 'ALREADY_SYNCED').length,
    concealed: values.filter((x) => x === 'CONCEALED_ACCEPTED').length,
    attention: values.filter((x) =>
      [
        'EXHAUSTED',
        'UNCERTAIN',
        'NOT_ELIGIBLE',
        'SUBMISSION_REJECTED',
        'SUBMISSION_UNCERTAIN',
        'NOT_SUBMITTED',
      ].includes(x),
    ).length,
  };
});
watch(writing, (value) => emit('pending', value), { flush: 'sync' });

function clear() {
  epoch++;
  readAbort?.abort();
  readAbort = undefined;
  loading.value = false;
  writing.value = false;
  confirming.value = false;
  previewed.value = false;
  revision.value = null;
  enabled.value = false;
  nextAfter.value = null;
  items.value = [];
  selected.value = new Set();
  outcomes.value = new Map();
  query.value = '';
  mode.value = 'SEND_MISSING';
  previewError.value = '';
  submissionError.value = '';
  submittedCount.value = 0;
  submissionTotal.value = 0;
  completed.value = false;
}
watch(
  [() => props.rankingId, () => props.entryId, () => user.user.generation, () => user.user.isLoged],
  () => {
    opened.value = false;
    clear();
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  opened.value = false;
  clear();
  emit('pending', false);
});
function close() {
  if (writing.value) return;
  opened.value = false;
  clear();
}
function changeOpen(value: boolean) {
  if (!value) close();
}
function open() {
  if (props.disabled || !user.user.isLoged || opened.value) return;
  clear();
  opened.value = true;
  void loadPages(false);
}
function status(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}
function current(started: number, request?: AbortController) {
  return started === epoch && opened.value && user.user.isLoged && !request?.signal.aborted;
}
async function loadPages(all: boolean, selectAfter = false) {
  if (!opened.value || loading.value || writing.value || confirming.value || completed.value)
    return;
  if (previewed.value && nextAfter.value === null) {
    if (selectAfter) selectVisible();
    return;
  }
  const started = epoch;
  const target = props.rankingId;
  const filter = props.entryId;
  const request = new AbortController();
  readAbort?.abort();
  readAbort = request;
  loading.value = true;
  previewError.value = '';
  try {
    do {
      const page = await service.preview(
        target,
        {
          limit: 50,
          ...(nextAfter.value ? { after: nextAfter.value } : {}),
          ...(filter ? { entryId: filter } : {}),
        },
        request.signal,
      );
      if (!current(started, request)) return;
      if (previewed.value && page.revision !== revision.value) {
        selected.value = new Set();
        items.value = [];
        enabled.value = false;
        nextAfter.value = null;
        previewError.value = 'destinationChanged';
        return;
      }
      if (previewed.value && page.dispatchEnabled !== enabled.value) {
        selected.value = new Set();
        items.value = [];
        enabled.value = false;
        nextAfter.value = null;
        previewError.value = 'destinationChanged';
        return;
      }
      previewed.value = true;
      revision.value = page.revision;
      enabled.value = page.dispatchEnabled;
      const known = new Set(items.value.map((item) => item.roundId));
      if (page.items.some((item) => known.has(item.roundId)))
        throw new Error('Duplicate history item');
      items.value = [...items.value, ...page.items];
      nextAfter.value = page.nextAfter;
      if (!page.revision || !page.dispatchEnabled) break;
    } while (all && nextAfter.value);
    if (
      selectAfter &&
      current(started, request) &&
      !previewError.value &&
      !nextAfter.value &&
      enabled.value
    )
      selectVisible();
  } catch (error) {
    if (!current(started, request)) return;
    const code = status(error);
    if (code === 401 || code === 403 || code === 404) {
      items.value = [];
      selected.value = new Set();
      revision.value = null;
      enabled.value = false;
      nextAfter.value = null;
      previewError.value = 'denied';
    } else previewError.value = 'readFailed';
  } finally {
    if (current(started, request)) loading.value = false;
  }
}
function selectVisible() {
  selected.value = new Set([...selected.value, ...eligibleShown.value.map((item) => item.roundId)]);
}
function selectAll() {
  if (!canEdit.value) return;
  if (nextAfter.value) void loadPages(true, true);
  else selectVisible();
}
function toggle(item: DiscordBackfillItem) {
  if (!canEdit.value || !eligibleDiscordBackfill(item.status, mode.value)) return;
  const copy = new Set(selected.value);
  if (copy.has(item.roundId)) copy.delete(item.roundId);
  else copy.add(item.roundId);
  selected.value = copy;
}
function setMode(value: DiscordBackfillMode) {
  if (!canEdit.value || value === mode.value) return;
  mode.value = value;
  selected.value = new Set();
}
function review() {
  if (canSubmit.value) confirming.value = true;
}
function reload() {
  if (writing.value || loading.value) return;
  const keepMode = mode.value;
  clear();
  mode.value = keepMode;
  void loadPages(false);
}
async function submit() {
  if (
    !confirming.value ||
    !enabled.value ||
    !revision.value ||
    !selected.value.size ||
    writing.value ||
    loading.value ||
    !opened.value ||
    props.disabled ||
    !user.user.isLoged
  )
    return;
  const started = epoch;
  const target = props.rankingId;
  const activeRevision = revision.value;
  const activeMode = mode.value;
  const ids = items.value
    .filter(
      (item) =>
        selected.value.has(item.roundId) && eligibleDiscordBackfill(item.status, activeMode),
    )
    .map((item) => item.roundId);
  const batches = discordBackfillBatches(ids);
  if (!batches.length || ids.length !== selected.value.size) {
    confirming.value = false;
    previewError.value = 'destinationChanged';
    return;
  }
  confirming.value = false;
  submissionTotal.value = ids.length;
  submittedCount.value = 0;
  outcomes.value = new Map();
  submissionError.value = '';
  writing.value = true;
  try {
    for (const [index, roundIds] of batches.entries()) {
      if (!current(started)) return;
      if (props.disabled) {
        const next = new Map(outcomes.value);
        for (const remaining of batches.slice(index).flat()) next.set(remaining, 'NOT_SUBMITTED');
        outcomes.value = next;
        submissionError.value = 'submissionStopped';
        break;
      }
      try {
        const result = await service.submit(target, {
          revision: activeRevision,
          mode: activeMode,
          roundIds,
        });
        if (!current(started)) return;
        const next = new Map(outcomes.value);
        for (const item of result.items) next.set(item.roundId, item.status);
        outcomes.value = next;
        submittedCount.value += roundIds.length;
      } catch (error) {
        if (!current(started)) return;
        const code = status(error);
        const rejected = code !== undefined && [400, 401, 403, 404, 409, 422, 429].includes(code);
        const next = new Map(outcomes.value);
        for (const id of roundIds)
          next.set(id, rejected ? 'SUBMISSION_REJECTED' : 'SUBMISSION_UNCERTAIN');
        for (const remaining of batches.slice(index + 1).flat())
          next.set(remaining, 'NOT_SUBMITTED');
        outcomes.value = next;
        submissionError.value = rejected ? 'submissionRejected' : 'submissionUncertain';
        break;
      }
    }
  } finally {
    if (current(started)) {
      writing.value = false;
      completed.value = true;
    }
  }
}
</script>

<template>
  <button
    type="button"
    class="mm-button mm-discord-history-trigger"
    :disabled="disabled"
    @click="open"
  >
    <BaseIcon name="share" />{{ t(key(entryId ? 'filmAction' : 'bulkAction')) }}
  </button>
  <BaseModal
    :model-value="opened"
    :title="t(key(entryId ? 'filmTitle' : 'bulkTitle'))"
    :persistent="writing"
    :request-close="close"
    strong
    wide
    @update:model-value="changeOpen"
  >
    <section class="mm-discord-history" :aria-busy="loading || writing">
      <p class="mm-history-help">{{ t(key('help')) }}</p>
      <p v-if="loading && !previewed" role="status" class="mm-history-help">
        {{ t(key('loading')) }}
      </p>
      <div v-if="previewError" role="alert" class="mm-history-alert">
        <p>{{ t(key(previewError)) }}</p>
        <button type="button" class="mm-button" :disabled="loading" @click="reload">
          <BaseIcon name="refresh" />{{ t(key('reload')) }}
        </button>
      </div>
      <template v-if="previewed && !previewError">
        <div v-if="revision === null" class="mm-history-alert" role="status">
          {{ t(key('notConfigured')) }}
        </div>
        <div v-else-if="!enabled" class="mm-history-alert" role="status">
          {{ t(key('dispatchDisabled')) }}
        </div>
        <template v-else>
          <div class="mm-history-mode" role="group" :aria-label="t(key('modeLabel'))">
            <button
              v-for="value in discordBackfillModes"
              :key="value"
              type="button"
              class="mm-button"
              :class="{ 'mm-history-mode-active': mode === value }"
              :aria-pressed="mode === value"
              :disabled="!canEdit"
              @click="setMode(value)"
            >
              <BaseIcon :name="value === 'SEND_MISSING' ? 'share' : 'refresh'" />
              {{ t(key('modes.' + value)) }}
            </button>
          </div>
          <p class="mm-history-help">{{ t(key('modeHelp.' + mode)) }}</p>
          <div class="mm-history-controls">
            <label class="mm-history-search">
              <span class="mm-sr-only">{{ t(key('search')) }}</span>
              <BaseIcon name="search" />
              <input
                v-model="query"
                type="search"
                class="mm-input"
                :placeholder="t(key('search'))"
                :disabled="loading || writing || confirming"
              />
            </label>
            <button
              v-if="query.trim() && nextAfter && !completed"
              type="button"
              class="mm-button"
              :disabled="loading || !canEdit"
              @click="loadPages(true)"
            >
              {{ t(key('searchAll')) }}
            </button>
            <button
              v-if="!completed"
              type="button"
              class="mm-button mm-history-select"
              :disabled="!canEdit || (!eligibleShown.length && !nextAfter)"
              @click="selectAll"
            >
              <BaseIcon name="check" />{{ t(key(query.trim() ? 'selectResults' : 'selectAll')) }}
            </button>
            <button
              v-if="!completed"
              type="button"
              class="mm-button"
              :disabled="!canEdit || !selected.size"
              @click="selected = new Set()"
            >
              {{ t(key('clear')) }}
            </button>
          </div>
          <div class="mm-history-summary" role="status">
            <span>{{ t(key('loaded'), { count: items.length }) }}</span>
            <span v-if="!completed">{{ t(key('selected'), { count: selected.size }) }}</span>
            <span v-if="loading">{{ t(key('loading')) }}</span>
          </div>
          <div class="mm-history-list" :aria-label="t(key('listLabel'))">
            <p v-if="!shown.length && !loading" class="mm-history-help">{{ t(key('empty')) }}</p>
            <button
              v-for="item in shown"
              :key="item.roundId"
              type="button"
              role="checkbox"
              class="mm-history-row"
              :class="{ 'mm-history-row-selected': selected.has(item.roundId) }"
              :aria-checked="selected.has(item.roundId)"
              :disabled="!canEdit || !eligibleDiscordBackfill(item.status, mode)"
              @click="toggle(item)"
            >
              <span class="mm-history-mark" aria-hidden="true"
                ><BaseIcon v-if="selected.has(item.roundId)" name="check"
              /></span>
              <span class="mm-history-film">
                <strong>{{ item.title }}</strong>
                <small>{{ t(key('round'), { number: item.roundNumber }) }}</small>
              </span>
              <span
                class="mm-history-status"
                :data-status="outcomes.get(item.roundId) || item.status"
              >
                {{
                  t(
                    key(
                      outcomes.has(item.roundId)
                        ? 'outcomes.' + outcomes.get(item.roundId)
                        : 'statuses.' + item.status,
                    ),
                  )
                }}
              </span>
            </button>
          </div>
          <button
            v-if="nextAfter && !completed"
            type="button"
            class="mm-button mm-history-more"
            :disabled="loading || !canEdit"
            @click="loadPages(false)"
          >
            {{ t(key('loadMore')) }}
          </button>
          <section
            v-if="confirming"
            class="mm-history-confirm"
            role="region"
            :aria-label="t(key('confirmTitle'))"
          >
            <h3>{{ t(key('confirmTitle')) }}</h3>
            <p>
              {{ t(key('confirmInfo'), { count: selected.size, mode: t(key('modes.' + mode)) }) }}
            </p>
            <p>{{ t(key('audience')) }}</p>
            <div class="mm-history-actions">
              <button type="button" class="mm-button" @click="confirming = false">
                {{ t(key('cancel')) }}
              </button>
              <button
                type="button"
                class="mm-button mm-button-primary"
                :disabled="disabled"
                @click="submit"
              >
                {{ t(key('confirmQueue')) }}
              </button>
            </div>
          </section>
          <div v-else-if="writing" class="mm-history-confirm" role="status">
            <p>{{ t(key('progress'), { done: submittedCount, total: submissionTotal }) }}</p>
            <progress :value="submittedCount" :max="submissionTotal" />
          </div>
          <section v-else-if="completed" class="mm-history-confirm" aria-live="polite">
            <h3>{{ t(key('resultTitle')) }}</h3>
            <p v-if="submissionError" class="mm-history-alert" role="alert">
              {{ t(key(submissionError)) }}
            </p>
            <p>{{ t(key('resultCounts'), grouped) }}</p>
            <p class="mm-history-help">{{ t(key('notDelivered')) }}</p>
            <button type="button" class="mm-button" @click="reload">
              <BaseIcon name="refresh" />{{ t(key('reload')) }}
            </button>
          </section>
          <div v-else class="mm-history-actions">
            <button type="button" class="mm-button" @click="close">{{ t(key('cancel')) }}</button>
            <button
              type="button"
              class="mm-button mm-button-primary"
              :disabled="!canSubmit"
              @click="review"
            >
              <BaseIcon name="share" />{{ t(key('review')) }}
            </button>
          </div>
        </template>
      </template>
    </section>
  </BaseModal>
</template>

<style scoped>
.mm-discord-history-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
}
.mm-discord-history {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.mm-history-help {
  color: var(--mm-muted);
  margin: 0;
  line-height: 1.55;
}
.mm-history-mode,
.mm-history-controls,
.mm-history-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: stretch;
}
.mm-history-mode > button,
.mm-history-controls > button,
.mm-history-actions > button {
  min-height: 44px;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 7px;
}
.mm-history-mode > button {
  flex: 1 1 150px;
}
.mm-history-mode-active {
  color: var(--mm-link);
  border-color: var(--mm-tint-border);
  background: var(--mm-tint);
}
.mm-history-search {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 220px;
  min-height: 46px;
  padding: 0 12px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius, 12px);
  background: var(--mm-control-bg, var(--mm-surface));
}
.mm-history-search:focus-within {
  outline: var(--mm-focus-width, 2px) solid var(--mm-focus-ring, var(--mm-link));
  outline-offset: var(--mm-focus-offset, 2px);
}
.mm-history-search > svg {
  flex: 0 0 20px;
  color: var(--mm-muted);
}
label.mm-history-search > input.mm-input[type='search'] {
  min-height: 44px;
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  outline: none;
  box-shadow: none;
}
.mm-history-select {
  color: var(--mm-success-text, var(--mm-link));
}
.mm-history-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  color: var(--mm-muted);
  font-size: 0.86rem;
}
.mm-history-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: min(42dvh, 430px);
  overflow-y: auto;
  padding: 2px 5px 2px 2px;
  scrollbar-gutter: stable;
  min-width: 0;
}
.mm-history-row {
  flex: none;
  display: grid;
  grid-template-columns: 23px minmax(0, 1fr) minmax(90px, auto);
  gap: 10px;
  align-items: center;
  text-align: left;
  width: 100%;
  min-height: 50px;
  padding: 10px 12px;
  border: 1px solid var(--mm-border);
  border-radius: 13px;
  background: var(--mm-control-bg, var(--mm-surface));
  color: var(--mm-text);
}
.mm-history-row:not(:disabled) {
  cursor: pointer;
}
.mm-history-row:not(:disabled):hover,
.mm-history-row-selected {
  border-color: var(--mm-link);
  background: var(--mm-tint);
}
.mm-history-row:disabled {
  cursor: default;
}
.mm-history-row:focus-visible {
  outline: 2px solid var(--mm-link);
  outline-offset: -2px;
}
.mm-history-mark {
  width: 21px;
  height: 21px;
  border: 1px solid var(--mm-border);
  border-radius: 6px;
  display: grid;
  place-items: center;
}
.mm-history-row-selected .mm-history-mark {
  color: var(--mm-link);
  border-color: var(--mm-link);
}
.mm-history-film {
  display: grid;
  gap: 3px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-history-film small {
  color: var(--mm-muted);
}
.mm-history-status {
  padding: 5px 8px;
  border: 1px solid var(--mm-border);
  border-radius: 999px;
  background: var(--mm-tint, var(--mm-surface));
  color: var(--mm-muted);
  font-size: 0.78rem;
  font-weight: 600;
  text-align: center;
  overflow-wrap: anywhere;
}
.mm-history-status[data-status='SYNCED'],
.mm-history-status[data-status='ALREADY_SYNCED'] {
  color: var(--mm-success-text, var(--mm-link));
}
.mm-history-status[data-status='EXHAUSTED'],
.mm-history-status[data-status='UNCERTAIN'],
.mm-history-status[data-status='SUBMISSION_UNCERTAIN'],
.mm-history-status[data-status='SUBMISSION_REJECTED'] {
  color: var(--mm-danger-text);
}
.mm-history-more {
  justify-self: center;
  min-height: 44px;
}
.mm-history-confirm {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--mm-border);
  border-radius: 15px;
  background: var(--mm-tint, var(--mm-surface));
}
.mm-history-confirm h3,
.mm-history-confirm p {
  margin: 0;
}
.mm-history-confirm progress {
  width: 100%;
  accent-color: var(--mm-link);
}
.mm-history-alert {
  color: var(--mm-danger-text);
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  padding: 10px;
  overflow-wrap: anywhere;
}
.mm-history-alert p {
  margin: 0 0 8px;
}
.mm-history-actions {
  justify-content: flex-end;
}
@media (max-width: 520px) {
  .mm-history-mode > button {
    flex-basis: 100%;
  }
  .mm-history-controls > button,
  .mm-history-actions > button {
    flex: 1 1 auto;
  }
  .mm-history-row {
    grid-template-columns: 21px minmax(0, 1fr);
    gap: 4px 9px;
  }
  .mm-history-status {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
