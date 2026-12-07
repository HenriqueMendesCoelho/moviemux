<script setup lang="ts">
import RatingCommentField from '../ranking/components/RatingCommentField.vue';
import { normalizeRatingComment } from '../ranking/utils/ratingComment';
import MediaScorePicker from '~/core/components/MediaScorePicker.vue';
import MediaReviewIdentity from '~/core/components/MediaReviewIdentity.vue';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { tvApi } from './api';
import { isScore, tvUuid, type RatingScope, type ScopedRating, type Review } from './contract';

const props = defineProps<{
  collectionId: string;
  entryId: string;
  scope: RatingScope;
  title: string;
  canRate: boolean;
}>();
const { t } = useI18n();
const user = useUserStore();
const detail = ref<ScopedRating>();
const reviews = ref<Review[]>([]);
const ownScore = ref<number | null>(null);
const commentDraft = ref('');
const commentError = ref(false);
const loading = ref(true);
const busy = ref(false);
const error = ref(false);
const confirm = ref<InstanceType<typeof BaseConfirmDialog>>();
let generation = 0;
let revealEpoch: number | undefined;
let stopWatch: (() => void) | undefined;

function context() {
  return {
    collection: props.collectionId,
    entry: props.entryId,
    scope:
      props.scope.kind === 'series'
        ? ({ kind: 'series' } as const)
        : ({ kind: 'season', seasonId: props.scope.seasonId } as const),
  };
}
function reset() {
  generation++;
  revealEpoch = undefined;
  detail.value = undefined;
  reviews.value = [];
  ownScore.value = null;
  commentDraft.value = '';
  commentError.value = false;
  error.value = false;
  loading.value = true;
  busy.value = false;
}
function valid(epoch: number) {
  return epoch === generation && user.user.isLoged;
}
async function load() {
  reset();
  const epoch = generation;
  const { collection, entry, scope } = context();
  if (
    !user.user.isLoged ||
    !tvUuid.test(collection) ||
    !tvUuid.test(entry) ||
    (scope.kind === 'season' && !tvUuid.test(scope.seasonId))
  ) {
    loading.value = false;
    error.value = true;
    return;
  }
  try {
    const data = await tvApi.scopeRating(collection, entry, scope);
    if (!valid(epoch)) return;
    const matches =
      scope.kind === 'series'
        ? 'entry_id' in data && data.entry_id === entry
        : 'season_id' in data && data.season_id === scope.seasonId;
    if (!matches) throw new Error('Mismatched rating scope');
    if (data.revealed) {
      const result = await tvApi.scopeReviews(collection, entry, scope);
      if (!valid(epoch)) return;
      if (!result.revealed) throw new Error('Inconsistent rating disclosure');
      reviews.value = result.reviews;
    }
    detail.value = data;
    ownScore.value = data.own_score;
    commentDraft.value = data.own_comment ?? '';
  } catch {
    if (valid(epoch)) {
      detail.value = undefined;
      reviews.value = [];
      ownScore.value = null;
      commentDraft.value = '';
      commentError.value = false;
      error.value = true;
    }
  } finally {
    if (valid(epoch)) loading.value = false;
  }
}
async function mutate(work: (ctx: ReturnType<typeof context>) => Promise<unknown>) {
  if (busy.value || loading.value || !detail.value || !user.user.isLoged) return;
  busy.value = true;
  const epoch = generation;
  try {
    await work(context());
    if (valid(epoch)) await load();
  } catch {
    if (valid(epoch)) {
      reset();
      error.value = true;
      loading.value = false;
    }
  } finally {
    if (valid(epoch)) busy.value = false;
  }
}
function save() {
  const score = ownScore.value;
  if (!props.canRate || !isScore(score)) return;
  let comment: string | null | undefined;
  try {
    comment =
      detail.value?.own_comment === undefined
        ? undefined
        : normalizeRatingComment(commentDraft.value);
    commentError.value = false;
  } catch {
    commentError.value = true;
    return;
  }
  void mutate(({ collection, entry, scope }) =>
    comment === undefined
      ? tvApi.scopeRate(collection, entry, scope, score)
      : tvApi.scopeRate(collection, entry, scope, score, comment),
  );
}
function askReveal() {
  if (busy.value || loading.value || !detail.value?.can_reveal || detail.value.revealed) return;
  revealEpoch = generation;
  confirm.value?.show({
    message: t(props.scope.kind === 'series' ? 'tv.confirmSeriesReveal' : 'tv.confirmSeasonReveal'),
  });
}
function reveal() {
  const epoch = revealEpoch;
  revealEpoch = undefined;
  if (epoch !== generation || !detail.value?.can_reveal || detail.value.revealed) return;
  void mutate(({ collection, entry, scope }) => tvApi.scopeReveal(collection, entry, scope));
}
onMounted(() => {
  stopWatch = watch(
    () => [
      props.collectionId,
      props.entryId,
      props.scope.kind,
      props.scope.kind === 'season' ? props.scope.seasonId : '',
      user.user.id,
      user.user.generation,
      user.user.isLoged,
    ],
    () => void load(),
    { immediate: true, flush: 'sync' },
  );
});
onBeforeUnmount(() => {
  stopWatch?.();
  reset();
});
</script>

<template>
  <section
    class="mm-tv-scope-rating mm-panel mm-glass-panel tw:grid tw:gap-4 tw:p-5"
    :data-tv-rating-kind="scope.kind"
  >
    <header class="tw:grid tw:gap-1">
      <h2>{{ title }}</h2>
      <p class="mm-muted">{{ t('tv.independentScore') }}</p>
    </header>
    <BaseSkeleton v-if="loading" shape="block" height="6rem" />
    <div v-else-if="error" role="alert" class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      <p>{{ t('tv.error') }}</p>
      <button type="button" class="mm-button" @click="load">{{ t('tv.retry') }}</button>
    </div>
    <template v-else-if="detail">
      <div v-if="canRate" class="tw:grid tw:gap-2">
        <span>{{ t('tv.ownScore') }} <SelfIdentityBadges :show-name="true" /></span>
        <MediaScorePicker v-model="ownScore" :label="t('tv.ownScore')" :disabled="busy" />
        <RatingCommentField
          v-if="detail.own_comment !== undefined"
          v-model="commentDraft"
          :disabled="busy"
        />
        <p v-if="commentError" role="alert">{{ t('rankingOwnRating.invalidComment') }}</p>
        <button
          type="button"
          class="mm-button mm-button-primary tw:justify-self-start"
          :disabled="busy || ownScore === null"
          @click="save"
        >
          {{ t('tv.save') }}
        </button>
      </div>
      <template v-else>
        <p>{{ t('tv.ownScore') }}: {{ detail.own_score ?? '–' }}</p>
        <p v-if="detail.own_comment" class="tw:whitespace-pre-wrap tw:break-words">
          {{ detail.own_comment }}
        </p>
      </template>
      <template v-if="detail.revealed">
        <strong>{{ t('tv.average') }}: {{ detail.average_rating ?? '–' }}</strong>
        <div
          v-for="(r, i) in reviews"
          :key="i"
          class="tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:gap-2 tw:rounded-lg tw:bg-sky-500/5 tw:p-3"
        >
          <MediaReviewIdentity
            class="mm-tv-review-identity"
            :label="r.display_name"
            :avatar-url="r.avatar_url"
            :badge="r.progression_badge"
          />
          <strong class="tw:shrink-0">{{ r.score }}</strong>
          <p v-if="r.comment" class="tw:col-span-full tw:whitespace-pre-wrap tw:break-words">
            {{ r.comment }}
          </p>
        </div>
      </template>
      <template v-else>
        <p class="mm-muted">{{ t('tv.hidden') }}</p>
        <button
          v-if="detail.can_reveal"
          type="button"
          class="mm-button tw:justify-self-start"
          :disabled="busy"
          @click="askReveal"
        >
          {{ t('tv.reveal') }}
        </button>
      </template>
    </template>
    <BaseConfirmDialog ref="confirm" @ok="reveal" @cancel="revealEpoch = undefined" />
  </section>
</template>
