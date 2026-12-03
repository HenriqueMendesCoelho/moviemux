<script setup lang="ts">
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseSelect from '~/core/components/BaseSelect.vue';
import type { RoundScope } from '../services/RankingRoundService';
import service from '../services/CollectionRoundReviewsService';
import type { Review, ReviewOrder } from '../utils/collectionRoundReviewsContract';
import { retryInitialReviewRead, waitForReviewRecovery } from '../utils/reviewReadRecovery';
const props = defineProps<{ scope: RoundScope; revision: number }>();
const emit = defineEmits<{ scopeLost: [status: number]; concealed: [revealed: false | null] }>();
const { t, n, locale } = useI18n();
const user = useUserStore();
const items = ref<Review[]>([]),
  total = ref(0),
  page = ref(1),
  pageSize = ref('5'),
  order = ref<ReviewOrder>('NAME_ASC'),
  loading = ref(false),
  error = ref(false),
  initialized = ref(false);
// A logical initial read may be superseded by a same-scope revision. Only a
// dispatched recovery or a terminal result consumes its bounded automatic retry.
let initialReadFinished = false;
let initialRetryUsed = false;
let generation = 0,
  request: AbortController | undefined;
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Number(pageSize.value))));
const options = computed(() => [
  { value: 'NAME_ASC', label: t('catalog.movie.nameAsc') },
  { value: 'NAME_DESC', label: t('catalog.movie.nameDesc') },
  { value: 'SCORE_DESC', label: t('catalog.movie.highestRating') },
  { value: 'UPDATED_DESC', label: t('catalog.movie.mostRecent') },
]);
function label(r: Review) {
  return r.deleted
    ? t('rankingDetail.deletedReviewer', { code: r.public_code })
    : r.display_name || t('rankingDetail.anonymousReviewer', { code: r.public_code });
}
function dateTooltip(r: Review) {
  const format = (value: string) =>
    new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    );
  return (
    t('rankingDetail.reviewCreated', { date: format(r.created_at) }) +
    (r.updated_at ? ' · ' + t('rankingDetail.reviewUpdated', { date: format(r.updated_at) }) : '')
  );
}
function date(r: Review) {
  const value = r.updated_at || r.created_at;
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }).format(new Date(value));
}
function clear() {
  generation++;
  request?.abort();
  items.value = [];
  total.value = 0;
  page.value = 1;
  loading.value = false;
  error.value = false;
  initialized.value = false;
  initialReadFinished = false;
  initialRetryUsed = false;
}
async function load() {
  const started = generation;
  request?.abort();
  const req = new AbortController();
  request = req;
  loading.value = true;
  const mayRecover = !initialReadFinished && !initialRetryUsed && !initialized.value;
  const currentScope = { ...props.scope };
  const query = { page: page.value, size: Number(pageSize.value), sort: order.value };
  const read = () => service.page(currentScope, query, req.signal);
  try {
    let result;
    try {
      result = await read();
    } catch (err) {
      if (!mayRecover || !retryInitialReviewRead(err) || req.signal.aborted) throw err;
      if (
        !(await waitForReviewRecovery(req.signal)) ||
        started !== generation ||
        req.signal.aborted
      )
        return;
      initialRetryUsed = true;
      result = await read();
    }
    if (started !== generation || req.signal.aborted) return;
    initialReadFinished = true;
    if (result.revealed !== true) {
      clear();
      emit('concealed', result.revealed);
      return;
    }
    error.value = false;
    initialized.value = true;
    items.value = result.items;
    total.value = result.total;
    if (page.value > pageCount.value) {
      page.value = pageCount.value;
      await load();
    }
  } catch (err) {
    if (started !== generation || req.signal.aborted) return;
    initialReadFinished = true;
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404) {
      clear();
      emit('scopeLost', status);
    } else error.value = true;
  } finally {
    if (started === generation && !req.signal.aborted) loading.value = false;
  }
}
function chooseFilter() {
  page.value = 1;
  void load();
}
function movePage(offset: number) {
  if (loading.value || page.value + offset < 1 || page.value + offset > pageCount.value) return;
  page.value += offset;
  void load();
}
watch(
  [
    () => props.scope.rankingId,
    () => props.scope.entryId,
    () => props.scope.roundId,
    () => user.user.generation,
    () => user.user.isLoged,
  ],
  () => {
    clear();
    if (user.user.isLoged) void load();
  },
  { immediate: true, flush: 'sync' },
);
watch(
  () => props.revision,
  () => {
    if (user.user.isLoged) void load();
  },
);
onBeforeUnmount(clear);
</script>
<template>
  <section class="mm-reviews mm-glass-panel" :aria-busy="loading">
    <header class="mm-review-header">
      <div class="mm-review-heading">
        <h2>
          {{ t('catalog.movie.reviews') }} <span class="mm-review-count">{{ n(total) }}</span>
        </h2>
        <p>{{ t('catalog.movie.reviewHelp') }}</p>
      </div>
      <button
        type="button"
        class="mm-button mm-review-refresh"
        :aria-label="t('catalog.movie.refreshRatings')"
        :title="t('catalog.movie.refreshRatings')"
        :disabled="loading"
        @click="load"
      >
        <BaseIcon name="refresh" />
      </button>
    </header>
    <p v-if="error" role="alert" class="mm-error">
      {{ t('rankingDetail.loadError') }}
      <button class="mm-button" @click="load">{{ t('rankingDetail.retry') }}</button>
    </p>
    <div v-if="loading && !initialized" class="mm-review-skeleton" aria-hidden="true">
      <div v-for="i in 3" :key="i"><i /><span /><b /></div>
    </div>
    <p v-else-if="initialized && !items.length && !error" class="mm-empty">
      {{ t('catalog.movie.firstReviewHelp') }}
    </p>
    <template v-if="total">
      <div v-if="total > 1" class="mm-review-controls">
        <BaseSelect
          v-model="order"
          :label="t('catalog.movie.sort')"
          :options="options"
          @change="chooseFilter"
        />
        <BaseSelect
          v-if="total > 5"
          v-model="pageSize"
          :label="t('catalog.movie.perPage')"
          :options="[
            { value: '5', label: '5' },
            { value: '10', label: '10' },
          ]"
          @change="chooseFilter"
        />
      </div>
      <table v-if="items.length" class="mm-rating-table mm-data-table">
        <thead>
          <tr>
            <th>{{ t('catalog.movie.person') }}</th>
            <th>{{ t('catalog.movie.rating') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="rating in items"
            :key="rating.public_code"
            :class="{ 'mm-own-review': rating.own }"
          >
            <td>
              <div class="mm-review-person">
                <AccountAvatar
                  class="mm-review-avatar"
                  :name="label(rating)"
                  :avatar-url="rating.avatar_url"
                />
                <div class="mm-review-identity">
                  <div class="mm-review-name">
                    {{ label(rating) }}
                    <AccountIdentityBadges
                      v-if="rating.display_name && !rating.deleted"
                      :badge="rating.progression_badge"
                    />
                    <span v-if="rating.own" class="mm-person-label">{{
                      t('catalog.movie.you')
                    }}</span>
                  </div>
                  <small :title="dateTooltip(rating)" :aria-label="dateTooltip(rating)">{{
                    date(rating)
                  }}</small>
                </div>
              </div>
              <p v-if="rating.comment" class="mm-review-comment">{{ rating.comment }}</p>
            </td>
            <td>
              <span
                v-if="rating.score !== null"
                class="mm-review-score"
                :class="{ 'mm-perfect': rating.score === 10 }"
                >{{ n(rating.score) }}</span
              ><small v-else>{{ t('rankingDetail.noNumericScore') }}</small>
            </td>
          </tr>
        </tbody>
      </table>
      <nav v-if="pageCount > 1" class="mm-pagination" :aria-label="t('catalog.movie.ratingPages')">
        <span>{{
          t('catalog.movie.pagination', {
            start: n((page - 1) * Number(pageSize) + 1),
            end: n(Math.min(page * Number(pageSize), total)),
            total: n(total),
          })
        }}</span>
        <div>
          <button
            type="button"
            class="mm-button"
            :aria-label="t('catalog.movie.previousPage')"
            :disabled="loading || page === 1"
            @click="movePage(-1)"
          >
            <BaseIcon name="chevron-left" />
          </button>
          <button
            type="button"
            class="mm-button"
            :aria-label="t('catalog.movie.nextPage')"
            :disabled="loading || page === pageCount"
            @click="movePage(1)"
          >
            <BaseIcon name="chevron-right" />
          </button>
        </div>
      </nav>
    </template>
  </section>
</template>
<style scoped>
.mm-review-comment {
  margin: 8px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: 60ch;
  font-size: 0.9rem;
  color: var(--mm-text);
}
.mm-reviews {
  padding: 24px;
  border: 1px solid var(--mm-border);
  border-radius: 20px;
  box-shadow: var(--mm-shadow-panel);
  margin-top: 22px;
}
.mm-review-header {
  display: flex;
  justify-content: space-between;
  align-items: start;
  gap: 14px;
  flex-wrap: wrap;
}
.mm-review-heading h2 {
  margin: 0;
}
.mm-review-count {
  font-size: 0.6em;
  color: var(--mm-muted);
}
.mm-review-heading p {
  color: var(--mm-muted);
  font-size: 0.875rem;
  line-height: 1.5;
  margin: 8px 0;
}
.mm-review-refresh {
  min-width: 44px;
  min-height: 44px;
  display: grid;
  place-items: center;
  padding: 8px;
}
.mm-review-controls {
  padding: 16px 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(80px, 110px);
  gap: 12px;
  max-width: 420px;
}
.mm-rating-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0 8px;
  table-layout: fixed;
}
.mm-rating-table th,
.mm-rating-table td {
  text-align: start;
  padding: 14px 10px;
  overflow-wrap: anywhere;
}
.mm-rating-table th {
  font-size: 0.75rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--mm-muted);
}
.mm-rating-table th:last-child,
.mm-rating-table td:last-child {
  width: 24%;
  text-align: center;
}
.mm-review-person {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mm-review-avatar {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  background: color-mix(in srgb, var(--mm-link) 10%, var(--mm-raised));
  color: var(--mm-link);
  font-size: 0.8rem;
  font-weight: 700;
}
.mm-review-identity {
  min-width: 0;
}
.mm-review-identity small {
  color: var(--mm-muted);
  font-size: 0.72rem;
  display: block;
  margin-top: 3px;
}
.mm-own-review .mm-review-avatar {
  border-color: var(--mm-link);
}
.mm-review-name {
  font-weight: 600;
}
.mm-person-label {
  display: inline-block;
  margin-inline: 6px;
  padding: 2px 6px;
  border: 1px solid var(--mm-link);
  border-radius: 999px;
  color: var(--mm-link);
  font-size: 0.68rem;
}
.mm-review-score {
  font-weight: 800;
  font-size: 1rem;
  display: inline-flex;
  min-width: 46px;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  background: var(--mm-raised);
  color: var(--mm-text);
}
.mm-review-score.mm-perfect {
  color: var(--mm-link);
  background: color-mix(in srgb, var(--mm-link) 12%, var(--mm-raised));
  border-color: var(--mm-link);
}
.mm-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin: 16px 0 0;
  color: var(--mm-muted);
  font-size: 0.8rem;
  flex-wrap: wrap;
}
.mm-pagination > div {
  display: flex;
  gap: 8px;
}
.mm-review-skeleton {
  display: grid;
  gap: 12px;
  padding: 12px 0;
}
.mm-review-skeleton > div {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mm-review-skeleton i,
.mm-review-skeleton span,
.mm-review-skeleton b {
  background: var(--mm-raised);
  display: block;
  border-radius: 8px;
}
.mm-review-skeleton i {
  width: 38px;
  height: 38px;
  border-radius: 50%;
}
.mm-review-skeleton span {
  height: 14px;
  flex: 1;
}
.mm-review-skeleton b {
  height: 30px;
  width: 36px;
}
@media (max-width: 520px) {
  .mm-reviews {
    padding: 16px;
  }
  .mm-rating-table {
    display: block;
  }
  .mm-rating-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .mm-rating-table tbody {
    display: grid;
    gap: 10px;
  }
  .mm-rating-table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--mm-border);
    border-radius: 12px;
    padding: 10px;
  }
  .mm-rating-table.mm-data-table > tbody > tr > td {
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    min-width: 0;
    width: auto;
  }
  .mm-rating-table tr {
    background: var(--mm-bg);
  }
  .mm-rating-table tr.mm-own-review {
    border-color: var(--mm-link);
    background: var(--mm-raised);
  }
  .mm-review-name {
    overflow-wrap: anywhere;
  }
  .mm-review-avatar {
    width: 32px;
    height: 32px;
  }
  .mm-review-controls {
    grid-template-columns: minmax(0, 1fr) 85px;
  }
  .mm-person-label {
    margin-inline: 2px;
  }
}
</style>
