<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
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
  } catch {
    if (valid(epoch)) {
      detail.value = undefined;
      reviews.value = [];
      ownScore.value = null;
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
  void mutate(({ collection, entry, scope }) => tvApi.scopeRate(collection, entry, scope, score));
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
        <div class="tw:flex tw:flex-wrap tw:gap-2">
          <button
            v-for="score in 11"
            :key="score"
            type="button"
            class="mm-button tw:min-w-10"
            :class="{ 'mm-button-primary': ownScore === score - 1 }"
            :aria-pressed="ownScore === score - 1"
            :disabled="busy"
            @click="ownScore = score - 1"
          >
            {{ score - 1 }}
          </button>
        </div>
        <button
          type="button"
          class="mm-button mm-button-primary tw:justify-self-start"
          :disabled="busy || ownScore === null"
          @click="save"
        >
          {{ t('tv.save') }}
        </button>
      </div>
      <p v-else>{{ t('tv.ownScore') }}: {{ detail.own_score ?? '–' }}</p>
      <template v-if="detail.revealed">
        <strong>{{ t('tv.average') }}: {{ detail.average_rating ?? '–' }}</strong>
        <div
          v-for="(r, i) in reviews"
          :key="i"
          class="tw:flex tw:justify-between tw:rounded-lg tw:bg-sky-500/5 tw:p-3"
        >
          <span
            class="mm-tv-review-identity tw:flex tw:min-w-0 tw:flex-wrap tw:items-center tw:gap-1"
          >
            <AccountAvatar
              class="mm-inline-avatar"
              :name="r.display_name"
              :avatar-url="r.avatar_url"
            />
            <span class="tw:min-w-0 tw:break-words">{{ r.display_name }}</span>
            <AccountIdentityBadges :badge="r.progression_badge" />
          </span>
          <strong class="tw:shrink-0">{{ r.score }}</strong>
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

<style scoped>
.mm-inline-avatar {
  width: 28px;
  height: 28px;
  vertical-align: middle;
  font-size: 0.7rem;
  margin-inline-end: 4px;
}
</style>
