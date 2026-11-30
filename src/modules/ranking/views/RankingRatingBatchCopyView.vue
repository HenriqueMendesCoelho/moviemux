<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseSelect from '~/core/components/BaseSelect.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { useUserStore } from '~/core/stores/UserStore';
import collections, { type RankingSummary } from '../services/RankingService';
import catalog, {
  entryTitle,
  type RankingEntry,
  type RankingRound,
} from '../services/RankingCatalogService';
import copy, {
  RankingRatingCopyError,
  type RatingCopyBatchPreviewItem,
  type RatingCopyMapping,
} from '../services/RankingRatingCopyService';
import type { RatingCopyPreview } from '../utils/ratingCopyContract';

type Row = { title: string; from: number; to: number; mapping: RatingCopyMapping };
type Prepared = { row: Row; preview: Extract<RatingCopyPreview, { status: 'READY' }> };
const props = defineProps<{ rankingId: string }>();
const { t, locale } = useI18n();
const user = useUserStore();
const sourceId = ref(''),
  movieId = ref(''),
  sourceRound = ref(''),
  destinationRound = ref('');
const destination = shallowRef<RankingSummary | null>(null);
const directory = ref<RankingSummary[]>([]);
const directoryCursor = ref<string | null>(null);
const sourceEntries = ref<RankingEntry[]>([]),
  destinationEntries = ref<RankingEntry[]>([]);
const sourceCursor = ref<string | null>(null),
  destinationCursor = ref<string | null>(null);
const sourceLoaded = ref(false),
  destinationLoaded = ref(false);
const sourceRounds = ref<RankingRound[]>([]),
  destinationRounds = ref<RankingRound[]>([]);
const sourceRoundCursor = ref<number | null>(null),
  destinationRoundCursor = ref<number | null>(null);
const rows = ref<Row[]>([]);
const previews = ref<RatingCopyBatchPreviewItem[]>([]);
const selected = ref<string[]>([]);
const prepared = shallowRef<Prepared[]>([]);
const verified = ref<{ row: Row; score: number | null; available: boolean }[]>([]);
const outcome = ref<Row[]>([]);
const busy = ref(false),
  applying = ref(false),
  authorized = ref(false),
  uncertain = ref(false),
  notice = ref(''),
  copiedCount = ref(0);
let epoch = 0,
  active = false,
  controller: AbortController | undefined,
  expiry: ReturnType<typeof setTimeout> | undefined;
const label = (r: RankingSummary) => r.name || t('rankings.unnamed');
const title = (entry: RankingEntry) => entryTitle(entry, locale.value, t('rankingDetail.untitled'));
const matches = computed(() => {
  const origins = new Map(sourceEntries.value.map((x) => [x.movie_id, x]));
  return destinationEntries.value
    .flatMap((dest) => {
      const source = origins.get(dest.movie_id);
      return source ? [{ id: dest.movie_id, source, dest, label: title(dest) }] : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label, locale.value));
});
const chosen = computed(() => matches.value.find((x) => x.id === movieId.value));
const sourceOptions = computed(() =>
  directory.value.map((x) => ({ value: x.ranking_id, label: label(x) })),
);
const movieOptions = computed(() => matches.value.map((x) => ({ value: x.id, label: x.label })));
const roundOptions = (list: RankingRound[]) =>
  list.map((x) => ({
    value: x.round_id,
    label:
      t('rankingDetail.round', { number: x.number }) + (x.description ? ': ' + x.description : ''),
  }));
const canEdit = computed(
  () => authorized.value && !busy.value && !applying.value && !uncertain.value,
);
const matchingCount = computed(() => previews.value.filter((p) => p.status === 'READY').length);
const ready = computed(
  () => prepared.value.length > 0 && prepared.value.length === selected.value.length,
);
function merge<T>(old: T[], next: T[], key: (value: T) => string) {
  return [...new Map([...old, ...next].map((x) => [key(x), x])).values()];
}
function clearPrepared() {
  if (expiry !== undefined) clearTimeout(expiry);
  expiry = undefined;
  prepared.value = [];
}
function clearPreview() {
  clearPrepared();
  previews.value = [];
  selected.value = [];
  notice.value = '';
  copiedCount.value = 0;
}
function clearRounds() {
  movieId.value = '';
  sourceRound.value = '';
  destinationRound.value = '';
  sourceRounds.value = [];
  destinationRounds.value = [];
  sourceRoundCursor.value = null;
  destinationRoundCursor.value = null;
}
function reset() {
  epoch++;
  controller?.abort();
  controller = undefined;
  authorized.value = false;
  busy.value = false;
  applying.value = false;
  destination.value = null;
  directory.value = [];
  directoryCursor.value = null;
  sourceId.value = '';
  sourceEntries.value = [];
  destinationEntries.value = [];
  sourceCursor.value = null;
  destinationCursor.value = null;
  sourceLoaded.value = false;
  destinationLoaded.value = false;
  clearRounds();
  rows.value = [];
  clearPreview();
  uncertain.value = false;
  outcome.value = [];
  verified.value = [];
}
function errorStatus(error: unknown) {
  if (error instanceof RankingRatingCopyError) return { status: error.status, code: error.code };
  const response = (
    error as { response?: { status?: number; data?: { data?: { code?: string } } } }
  )?.response;
  return { status: response?.status, code: response?.data?.data?.code };
}
function failed(error: unknown) {
  const { status, code } = errorStatus(error);
  if (status === 401 || status === 403 || status === 404) {
    reset();
    notice.value = 'unavailable';
  } else if (
    status === 409 &&
    (code === 'ranking.rating_exists' || code === 'ranking.rating_copy_stale')
  ) {
    clearPreview();
    notice.value = 'stale';
  } else if (status === 503 && code === 'ranking.rating_copy_unavailable') {
    clearPrepared();
    notice.value = 'disabled';
  } else {
    clearPrepared();
    notice.value = 'failed';
  }
}
async function read(fn: (signal: AbortSignal, valid: () => boolean) => Promise<void>) {
  if (!active || busy.value || applying.value || !user.user.isLoged) return;
  const start = epoch;
  const req = new AbortController();
  controller?.abort();
  controller = req;
  const valid = () => active && start === epoch && !req.signal.aborted;
  busy.value = true;
  try {
    await fn(req.signal, valid);
  } catch (error) {
    if (valid()) failed(error);
  } finally {
    if (valid()) busy.value = false;
  }
}
async function loadDirectoryPage(signal: AbortSignal, valid: () => boolean, after?: string) {
  const result = await collections.list(after, signal);
  if (!valid()) return;
  const candidates = result.items.filter(
    (x) => x.ranking_id !== props.rankingId && !x.archived && x.capabilities.includes('READ'),
  );
  directory.value = merge(after ? directory.value : [], candidates, (x) => x.ranking_id);
  directoryCursor.value = result.next_cursor !== after ? result.next_cursor : null;
}
async function init() {
  reset();
  if (!user.user.isLoged || !active) return;
  await read(async (signal, valid) => {
    const summary = await catalog.summary(props.rankingId, signal);
    if (!valid()) return;
    if (
      summary.archived ||
      !summary.capabilities.includes('READ') ||
      !summary.capabilities.includes('RATE_OWN')
    ) {
      notice.value = 'unavailable';
      return;
    }
    destination.value = summary;
    authorized.value = true;
    await loadDirectoryPage(signal, valid);
  });
}
async function loadEntryPage(
  which: 'source' | 'destination',
  signal: AbortSignal,
  valid: () => boolean,
  more = false,
) {
  const cursor = which === 'source' ? sourceCursor : destinationCursor;
  const entries = which === 'source' ? sourceEntries : destinationEntries;
  const loaded = which === 'source' ? sourceLoaded : destinationLoaded;
  const rank = which === 'source' ? sourceId.value : props.rankingId;
  if (!rank || (more && !cursor.value)) return;
  const after = more ? cursor.value || undefined : undefined;
  const page = await catalog.entries(rank, after, signal);
  if (!valid()) return;
  entries.value = merge(more ? entries.value : [], page.items, (x) => x.entry_id);
  cursor.value = page.next_cursor !== after ? page.next_cursor : null;
  loaded.value = true;
}
async function pickSource() {
  if (!canEdit.value || !sourceId.value) return;
  clearRounds();
  rows.value = [];
  clearPreview();
  sourceEntries.value = [];
  sourceCursor.value = null;
  sourceLoaded.value = false;
  await read(async (signal, valid) => {
    const source = await catalog.summary(sourceId.value, signal);
    if (!valid()) return;
    if (
      source.archived ||
      !source.capabilities.includes('READ') ||
      source.ranking_id === props.rankingId
    ) {
      sourceId.value = '';
      notice.value = 'unavailable';
      return;
    }
    await loadEntryPage('source', signal, valid);
    if (valid() && !destinationLoaded.value) await loadEntryPage('destination', signal, valid);
  });
}
async function moreEntries(which: 'source' | 'destination') {
  if (canEdit.value) await read((signal, valid) => loadEntryPage(which, signal, valid, true));
}
async function pickMovie() {
  if (!canEdit.value || !chosen.value) return;
  sourceRound.value = '';
  destinationRound.value = '';
  sourceRounds.value = [];
  destinationRounds.value = [];
  sourceRoundCursor.value = null;
  destinationRoundCursor.value = null;
  const match = chosen.value;
  await read(async (signal, valid) => {
    const [a, b] = await Promise.all([
      catalog.rounds(sourceId.value, match.source.entry_id, undefined, signal),
      catalog.rounds(props.rankingId, match.dest.entry_id, undefined, signal),
    ]);
    if (!valid()) return;
    sourceRounds.value = a.items;
    sourceRoundCursor.value = a.next_cursor;
    destinationRounds.value = b.items;
    destinationRoundCursor.value = b.next_cursor;
  });
}
async function moreRounds(which: 'source' | 'destination') {
  if (!canEdit.value || !chosen.value) return;
  const cursor = which === 'source' ? sourceRoundCursor : destinationRoundCursor;
  const list = which === 'source' ? sourceRounds : destinationRounds;
  const rank = which === 'source' ? sourceId.value : props.rankingId;
  const entry = which === 'source' ? chosen.value.source.entry_id : chosen.value.dest.entry_id;
  const after = cursor.value;
  if (!after) return;
  await read(async (signal, valid) => {
    const page = await catalog.rounds(rank, entry, after, signal);
    if (!valid()) return;
    list.value = merge(list.value, page.items, (x) => x.round_id);
    cursor.value = page.next_cursor !== after ? page.next_cursor : null;
  });
}
function add() {
  const match = chosen.value,
    a = sourceRounds.value.find((x) => x.round_id === sourceRound.value),
    b = destinationRounds.value.find((x) => x.round_id === destinationRound.value);
  if (!canEdit.value || !match || !a || !b || rows.value.length >= 50) return;
  if (rows.value.some((x) => x.mapping.destination_round_id === b.round_id)) {
    notice.value = 'duplicate';
    return;
  }
  clearPreview();
  rows.value.push({
    title: match.label,
    from: a.number,
    to: b.number,
    mapping: {
      source_entry_id: match.source.entry_id,
      source_round_id: a.round_id,
      destination_entry_id: match.dest.entry_id,
      destination_round_id: b.round_id,
    },
  });
  sourceRound.value = '';
  destinationRound.value = '';
}
function remove(index: number) {
  if (canEdit.value) {
    clearPreview();
    rows.value.splice(index, 1);
  }
}
async function previewBatch() {
  if (!canEdit.value || !rows.value.length) return;
  clearPreview();
  await read(async (signal, valid) => {
    const result = await copy.batchPreview(
      props.rankingId,
      sourceId.value,
      rows.value.map((x) => x.mapping),
      signal,
    );
    if (valid()) previews.value = result;
  });
}
function toggle(index: number) {
  if (!canEdit.value || previews.value[index]?.status !== 'READY') return;
  const id = rows.value[index]?.mapping.destination_round_id;
  if (!id) return;
  clearPrepared();
  notice.value = '';
  selected.value = selected.value.includes(id)
    ? selected.value.filter((x) => x !== id)
    : [...selected.value, id];
}
function selectReady() {
  if (!canEdit.value) return;
  clearPrepared();
  notice.value = '';
  selected.value = rows.value
    .filter((_, i) => previews.value[i]?.status === 'READY')
    .map((x) => x.mapping.destination_round_id);
}
async function prepare() {
  if (!canEdit.value || !selected.value.length) return;
  clearPrepared();
  notice.value = '';
  const chosenRows = rows.value.filter((r) =>
    selected.value.includes(r.mapping.destination_round_id),
  );
  await read(async (signal, valid) => {
    const tokens: Prepared[] = [];
    for (let i = 0; i < chosenRows.length; i += 4) {
      const chunk = await Promise.all(
        chosenRows.slice(i, i + 4).map(async (row) => {
          const m = row.mapping;
          const result = await copy.preview(
            {
              rankingId: props.rankingId,
              entryId: m.destination_entry_id,
              roundId: m.destination_round_id,
            },
            { rankingId: sourceId.value, entryId: m.source_entry_id, roundId: m.source_round_id },
            signal,
          );
          return { row, result };
        }),
      );
      if (!valid()) return;
      for (const { row, result } of chunk) {
        if (result.status !== 'READY' || Date.parse(result.expires_at) <= Date.now()) {
          clearPreview();
          notice.value = 'stale';
          return;
        }
        tokens.push({ row, preview: result });
      }
    }
    if (!valid()) return;
    const until = Math.min(...tokens.map((x) => Date.parse(x.preview.expires_at)));
    if (!Number.isFinite(until) || until <= Date.now()) {
      clearPreview();
      notice.value = 'stale';
      return;
    }
    prepared.value = tokens;
    expiry = setTimeout(() => {
      clearPreview();
      notice.value = 'stale';
    }, until - Date.now());
  });
}
async function apply() {
  if (
    !canEdit.value ||
    !ready.value ||
    prepared.value.some((x) => Date.parse(x.preview.expires_at) <= Date.now())
  )
    return;
  const pending = prepared.value,
    start = epoch;
  const targets = pending.map((x) => x.row);
  // Tokens only exist in the private request and local lexical context, never persisted.
  const items = pending.map(({ row, preview }) => ({
    destination_entry_id: row.mapping.destination_entry_id,
    destination_round_id: row.mapping.destination_round_id,
    preview_token: preview.preview_token,
  }));
  clearPrepared();
  applying.value = true;
  notice.value = '';
  try {
    const receipt = await copy.batchApply(props.rankingId, sourceId.value, items);
    if (start !== epoch || !active) return;
    if (receipt.some((v, i) => v.score !== pending[i]?.preview.source_score))
      throw new Error('Unconfirmed receipt');
    copiedCount.value = receipt.length;
    notice.value = 'copiedBatch';
    rows.value = [];
    previews.value = [];
    selected.value = [];
  } catch (error) {
    if (start !== epoch || !active) return;
    const { status, code } = errorStatus(error);
    if (
      status === 401 ||
      status === 403 ||
      status === 404 ||
      (status === 409 &&
        (code === 'ranking.rating_copy_stale' || code === 'ranking.rating_exists')) ||
      (status === 503 && code === 'ranking.rating_copy_unavailable') ||
      status === 400
    ) {
      failed(error);
      clearPrepared();
      previews.value = [];
      selected.value = [];
    } else {
      uncertain.value = true;
      outcome.value = targets;
      verified.value = [];
      notice.value = 'uncertainBatch';
      previews.value = [];
      selected.value = [];
    }
  } finally {
    if (start === epoch && active) applying.value = false;
  }
}
async function verify() {
  if (!uncertain.value) return;
  await read(async (signal, valid) => {
    const results: { row: Row; score: number | null; available: boolean }[] = [];
    for (let i = 0; i < outcome.value.length; i += 4) {
      const chunk = await Promise.all(
        outcome.value.slice(i, i + 4).map(async (row) => {
          try {
            const value = await catalog.ownRating(
              props.rankingId,
              row.mapping.destination_round_id,
              signal,
            );
            return { row, score: value.score, available: true };
          } catch (error) {
            if (errorStatus(error).status === 401) throw error;
            return { row, score: null, available: false };
          }
        }),
      );
      if (!valid()) return;
      results.push(...chunk);
    }
    verified.value = results;
  });
}
function restart() {
  if (
    !canEdit.value &&
    (!uncertain.value || busy.value || applying.value || !verified.value.length)
  )
    return;
  uncertain.value = false;
  outcome.value = [];
  verified.value = [];
  clearPreview();
}
onMounted(() => {
  active = true;
  void init();
});
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    if (active) void init();
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  active = false;
  reset();
});
</script>

<template>
  <BaseContainerMain>
    <div class="tw:mx-auto tw:max-w-6xl tw:space-y-5">
      <NuxtLink
        class="mm-button tw:!inline-flex tw:items-center tw:gap-2"
        :to="'/movies/collections/' + rankingId"
      >
        <BaseIcon name="chevron-left" /> {{ t('rankingRatingCopy.batch.back') }}
      </NuxtLink>
      <header
        class="tw:rounded-mm-panel tw:border tw:border-mm-tint-border tw:bg-mm-glass tw:p-5 tw:backdrop-blur-xl tw:sm:p-7"
      >
        <span class="tw:text-xs tw:font-semibold tw:uppercase tw:tracking-wider tw:text-mm-muted">{{
          t('rankingRatingCopy.batch.eyebrow')
        }}</span>
        <h1
          class="tw:!my-2 tw:!text-2xl tw:!leading-tight tw:font-semibold tw:text-mm-text tw:sm:!text-4xl"
        >
          {{ t('rankingRatingCopy.batch.title') }}
        </h1>
        <p class="tw:mt-2 tw:max-w-3xl tw:text-sm tw:leading-relaxed tw:text-mm-muted">
          {{ t('rankingRatingCopy.batch.intro') }}
        </p>
        <p v-if="destination" class="tw:mt-4 tw:text-sm tw:text-mm-text">
          <strong>{{ t('rankingRatingCopy.batch.destination') }}:</strong> {{ label(destination) }}
        </p>
      </header>
      <p v-if="busy || applying" role="status" class="tw:text-mm-muted">
        {{ t('rankingRatingCopy.working') }}
      </p>
      <p
        v-if="notice"
        :role="notice === 'copiedBatch' ? 'status' : 'alert'"
        class="tw:rounded-mm-control tw:border tw:border-mm-tint-border tw:bg-mm-glass-raised tw:p-3"
      >
        {{ t('rankingRatingCopy.batch.' + notice, { count: copiedCount }) }}
      </p>
      <template v-if="authorized && !uncertain">
        <section
          class="tw:relative tw:z-10 tw:rounded-mm-panel tw:border tw:border-mm-border tw:bg-mm-glass tw:p-5 tw:space-y-4 tw:backdrop-blur-xl"
          :aria-busy="busy"
        >
          <h2 class="tw:text-lg tw:font-semibold">{{ t('rankingRatingCopy.batch.stepOne') }}</h2>
          <BaseSelect
            v-model="sourceId"
            :label="t('rankingRatingCopy.sourceCollection')"
            :options="sourceOptions"
            :disabled="!canEdit"
            @change="pickSource"
          />
          <button
            v-if="directoryCursor"
            type="button"
            class="mm-button"
            :disabled="!canEdit"
            @click="
              read((signal, valid) =>
                loadDirectoryPage(signal, valid, directoryCursor || undefined),
              )
            "
          >
            {{ t('rankings.more') }}
          </button>
          <p v-if="!directory.length && !busy" class="tw:text-sm tw:text-mm-muted">
            {{ t('rankingRatingCopy.empty') }}
          </p>
          <template v-if="sourceLoaded && destinationLoaded">
            <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-sm tw:text-mm-muted">
              <span>{{ t('rankingRatingCopy.batch.matches', { count: matches.length }) }}</span>
              <button
                v-if="sourceCursor"
                type="button"
                class="mm-button"
                :disabled="!canEdit"
                @click="moreEntries('source')"
              >
                {{ t('rankingRatingCopy.batch.moreSource') }}
              </button>
              <button
                v-if="destinationCursor"
                type="button"
                class="mm-button"
                :disabled="!canEdit"
                @click="moreEntries('destination')"
              >
                {{ t('rankingRatingCopy.batch.moreDestination') }}
              </button>
            </div>
            <p v-if="!matches.length" class="tw:text-sm tw:text-mm-muted">
              {{ t('rankingRatingCopy.batch.noMatches') }}
            </p>
            <BaseSelect
              v-else
              v-model="movieId"
              :label="t('rankingRatingCopy.batch.matchFilm')"
              :options="movieOptions"
              :disabled="!canEdit"
              @change="pickMovie"
            />
            <div v-if="chosen" class="tw:grid tw:gap-4 tw:sm:grid-cols-2">
              <div class="tw:space-y-2">
                <BaseSelect
                  v-model="sourceRound"
                  :label="t('rankingRatingCopy.sourceRound')"
                  :options="roundOptions(sourceRounds)"
                  :disabled="!canEdit"
                />
                <button
                  v-if="sourceRoundCursor"
                  type="button"
                  class="mm-button"
                  :disabled="!canEdit"
                  @click="moreRounds('source')"
                >
                  {{ t('rankings.more') }}
                </button>
              </div>
              <div class="tw:space-y-2">
                <BaseSelect
                  v-model="destinationRound"
                  :label="t('rankingRatingCopy.batch.destinationRound')"
                  :options="roundOptions(destinationRounds)"
                  :disabled="!canEdit"
                />
                <button
                  v-if="destinationRoundCursor"
                  type="button"
                  class="mm-button"
                  :disabled="!canEdit"
                  @click="moreRounds('destination')"
                >
                  {{ t('rankings.more') }}
                </button>
              </div>
            </div>
            <button
              type="button"
              class="mm-button mm-button-primary"
              :disabled="!canEdit || !sourceRound || !destinationRound || rows.length >= 50"
              @click="add"
            >
              {{ t('rankingRatingCopy.batch.addMapping') }}
            </button>
          </template>
        </section>
        <section
          class="tw:rounded-mm-panel tw:border tw:border-mm-border tw:bg-mm-glass tw:p-5 tw:space-y-4 tw:backdrop-blur-xl"
          :aria-busy="busy || applying"
        >
          <div class="tw:flex tw:flex-wrap tw:justify-between tw:items-center tw:gap-3">
            <h2 class="tw:text-lg tw:font-semibold">{{ t('rankingRatingCopy.batch.stepTwo') }}</h2>
            <span class="tw:rounded-full tw:bg-mm-tint tw:px-3 tw:py-1 tw:text-sm"
              >{{ rows.length }}/50</span
            >
          </div>
          <p v-if="!rows.length" class="tw:text-sm tw:text-mm-muted">
            {{ t('rankingRatingCopy.batch.emptyMappings') }}
          </p>
          <ul v-else class="tw:space-y-2 tw:list-none tw:p-0">
            <li
              v-for="(row, i) in rows"
              :key="row.mapping.destination_round_id"
              class="rating-batch-row tw:rounded-mm-control tw:border tw:border-mm-border tw:bg-mm-glass-raised tw:p-3 tw:grid tw:grid-cols-1 tw:gap-3 tw:sm:grid-cols-[minmax(0,1fr)_auto] tw:sm:items-center"
            >
              <div class="rating-batch-row-copy tw:min-w-0 tw:w-full">
                <strong class="tw:block tw:break-words">{{ row.title }}</strong>
                <span class="tw:text-sm tw:text-mm-muted">{{
                  t('rankingRatingCopy.batch.roundMap', { from: row.from, to: row.to })
                }}</span>
                <p
                  v-if="previews[i]"
                  class="tw:mt-1 tw:text-sm"
                  :class="
                    previews[i]?.status === 'READY'
                      ? 'rating-batch-ready tw:text-mm-link'
                      : 'tw:text-mm-muted'
                  "
                >
                  {{
                    t('rankingRatingCopy.batch.status_' + previews[i]?.status, {
                      score: previews[i]?.source_score,
                    })
                  }}
                </p>
              </div>
              <div class="tw:flex tw:flex-wrap tw:gap-2 tw:items-center">
                <button
                  v-if="previews[i]?.status === 'READY'"
                  type="button"
                  class="mm-button"
                  :aria-pressed="selected.includes(row.mapping.destination_round_id)"
                  :class="
                    selected.includes(row.mapping.destination_round_id) ? 'mm-button-primary' : ''
                  "
                  :disabled="!canEdit"
                  @click="toggle(i)"
                >
                  {{
                    t(
                      selected.includes(row.mapping.destination_round_id)
                        ? 'rankingRatingCopy.batch.selected'
                        : 'rankingRatingCopy.batch.select',
                    )
                  }}
                </button>
                <button
                  type="button"
                  class="mm-button"
                  :disabled="!canEdit"
                  :aria-label="t('rankingRatingCopy.batch.removeNamed', { title: row.title })"
                  @click="remove(i)"
                >
                  {{ t('rankingRatingCopy.batch.remove') }}
                </button>
              </div>
            </li>
          </ul>
          <div class="tw:flex tw:flex-wrap tw:gap-3">
            <button
              type="button"
              class="mm-button mm-button-primary"
              :disabled="!canEdit || !rows.length"
              @click="previewBatch"
            >
              {{ t('rankingRatingCopy.batch.preview') }}
            </button>
            <button
              v-if="matchingCount"
              type="button"
              class="mm-button"
              :disabled="!canEdit"
              @click="selectReady"
            >
              {{ t('rankingRatingCopy.batch.selectReady', { count: matchingCount }) }}
            </button>
            <button
              v-if="selected.length"
              type="button"
              class="mm-button"
              :disabled="!canEdit"
              @click="prepare"
            >
              {{ t('rankingRatingCopy.batch.prepare', { count: selected.length }) }}
            </button>
          </div>
        </section>
        <section
          v-if="ready"
          class="tw:rounded-mm-panel tw:border tw:border-mm-tint-border tw:bg-mm-glass-raised tw:p-5 tw:space-y-4 tw:backdrop-blur-xl"
          aria-live="polite"
        >
          <h2 class="tw:text-lg tw:font-semibold">{{ t('rankingRatingCopy.batch.stepThree') }}</h2>
          <p class="tw:text-sm tw:text-mm-muted">{{ t('rankingRatingCopy.batch.confirmHint') }}</p>
          <ul class="tw:list-none tw:p-0 tw:space-y-2">
            <li
              v-for="item in prepared"
              :key="item.row.mapping.destination_round_id"
              class="tw:flex tw:gap-3 tw:justify-between tw:items-center tw:border-b tw:border-mm-border tw:pb-2"
            >
              <span
                >{{ item.row.title }} ·
                {{
                  t('rankingRatingCopy.batch.roundMap', { from: item.row.from, to: item.row.to })
                }}</span
              ><strong class="rating-batch-score tw:text-mm-link">{{
                item.preview.source_score
              }}</strong>
            </li>
          </ul>
          <button
            type="button"
            class="mm-button mm-button-primary"
            :disabled="!canEdit"
            @click="apply"
          >
            {{ t('rankingRatingCopy.batch.apply', { count: prepared.length }) }}
          </button>
        </section>
      </template>
      <section
        v-if="uncertain"
        class="tw:rounded-mm-panel tw:border tw:border-mm-border tw:bg-mm-glass tw:p-5 tw:space-y-3"
      >
        <h2 class="tw:text-lg tw:font-semibold">{{ t('rankingRatingCopy.batch.verifyTitle') }}</h2>
        <button type="button" class="mm-button" :disabled="busy" @click="verify">
          {{ t('rankingRatingCopy.batch.verify') }}
        </button>
        <ul class="tw:list-none tw:p-0 tw:space-y-2">
          <li v-for="item in verified" :key="item.row.mapping.destination_round_id">
            {{ item.row.title }} ·
            {{ t('rankingRatingCopy.batch.roundMap', { from: item.row.from, to: item.row.to }) }} ·
            {{
              item.available
                ? item.score === null
                  ? t('rankingRatingCopy.unrated')
                  : t('rankingRatingCopy.current', { score: item.score })
                : t('rankingRatingCopy.unverified')
            }}
          </li>
        </ul>
        <button
          v-if="verified.length"
          type="button"
          class="mm-button"
          :disabled="busy"
          @click="restart"
        >
          {{ t('rankingRatingCopy.batch.restart') }}
        </button>
      </section>
    </div>
  </BaseContainerMain>
</template>
