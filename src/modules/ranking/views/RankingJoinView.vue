<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import joinOpenRanking, {
  canonicalJoinId,
  canonicalShareToken,
  visitorAdmission,
  requestAdmission,
  joinSharedRanking,
  type VisitorAdmission,
} from '../services/RankingJoinService';
import catalog from '../services/RankingCatalogService';
import type { RankingSummary } from '../services/RankingService';

const props = defineProps<{ rankingId: unknown; shareToken?: string; embedded?: boolean }>();
const { t } = useI18n();
const user = useUserStore();
const rankingId = computed(() => canonicalJoinId(props.rankingId));
const share = computed(() => (props.embedded ? canonicalShareToken(props.shareToken) : undefined));
const admission = ref<VisitorAdmission | null>(null);
const sessionChecked = ref(false);
let mounted = false;
const phase = ref<
  'ready' | 'joining' | 'checking' | 'reconcile' | 'retry' | 'unavailable' | 'joined'
>('ready');
const authorized = ref<RankingSummary | null>(null);
const feedback = ref('');
let epoch = 0;
let request: AbortController | undefined;
let membershipConfirmed = false;
function reset() {
  epoch++;
  request?.abort();
  phase.value = 'ready';
  admission.value = null;
  authorized.value = null;
  feedback.value = '';
  membershipConfirmed = false;
}
watch(
  [rankingId, share, () => user.user.generation, () => user.user.isLoged],
  () => {
    reset();
    if (mounted && user.user.isLoged && (!props.embedded || sessionChecked.value))
      void readAdmission();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  if (!props.embedded && user.user.isLoged) void readAdmission();
});
onBeforeUnmount(() => {
  mounted = false;
  reset();
});

function problem(e: unknown) {
  const response = (e as { response?: { status?: number; data?: { data?: { code?: string } } } })
    ?.response;
  return { status: response?.status, code: response?.data?.data?.code };
}
function unavailable(status?: number, label?: string) {
  phase.value = 'unavailable';
  authorized.value = null;
  feedback.value = label || (status === 401 ? 'sessionExpired' : 'unavailable');
}
async function verify(id: string, started: number, readMembership: boolean) {
  if (started !== epoch) return;
  phase.value = 'checking';
  feedback.value = '';
  request?.abort();
  const current = new AbortController();
  request = current;
  try {
    if (readMembership && !membershipConfirmed) {
      let access;
      try {
        access = await catalog.access(id, current.signal);
      } catch (error) {
        if (started !== epoch) return;
        const { status, code } = problem(error);
        if (status === 404 && code === 'ranking.not_found') {
          // Scope denial does not establish absence or whether the previous request committed.
          phase.value = 'retry';
          feedback.value = 'cannotConfirm';
          return;
        }
        throw error;
      }
      if (started !== epoch) return;
      if (access.ranking_id !== id || !access.capabilities.includes('READ')) {
        phase.value = 'reconcile';
        feedback.value = 'cannotConfirm';
        return;
      }
      membershipConfirmed = true;
    }
    const summary = await catalog.summary(id, current.signal);
    if (started !== epoch) return;
    if (summary.ranking_id !== id || !summary.capabilities.includes('READ')) {
      phase.value = 'reconcile';
      feedback.value = 'accessUnavailable';
      return;
    }
    authorized.value = summary;
    phase.value = 'joined';
  } catch (error) {
    if (started !== epoch) return;
    const { status } = problem(error);
    if (status === 401 || status === 403) {
      unavailable(status);
      return;
    }
    phase.value = 'reconcile';
    feedback.value = membershipConfirmed ? 'accessUnavailable' : 'checkError';
  }
}
async function readAdmission(afterWrite = false) {
  const id = rankingId.value;
  if (!id || !user.user.isLoged || (props.embedded && !share.value)) return;
  const started = epoch;
  phase.value = 'checking';
  request?.abort();
  const current = new AbortController();
  request = current;
  try {
    const state = await visitorAdmission(id, current.signal, share.value || undefined);
    if (started !== epoch || current.signal.aborted) return;
    admission.value = state;
    if (state.state === 'MEMBER') {
      membershipConfirmed = true;
      await verify(id, started, false);
    } else if (afterWrite && state.state === 'NONE') {
      phase.value = 'reconcile';
      feedback.value = 'requestUncertain';
    } else {
      phase.value = 'ready';
      feedback.value = '';
    }
  } catch (error) {
    if (started !== epoch || current.signal.aborted) return;
    const { status } = problem(error);
    admission.value = null;
    if ([401, 403, 404].includes(status || 0)) unavailable(status);
    else {
      phase.value = 'reconcile';
      feedback.value = 'checkError';
    }
  }
}
async function checkSession() {
  if (!props.embedded || phase.value === 'checking' || !share.value) return;
  phase.value = 'checking';
  try {
    await user.fetchSession();
  } catch {
    phase.value = 'reconcile';
    feedback.value = 'checkError';
    return;
  }
  sessionChecked.value = true;
  if (!mounted) return;
  if (user.user.isLoged) await readAdmission();
  else phase.value = 'ready';
}
async function requestAccess() {
  const id = rankingId.value;
  if (
    !id ||
    !user.user.isLoged ||
    phase.value !== 'ready' ||
    admission.value?.admission !== 'APPROVAL' ||
    admission.value.state !== 'NONE'
  )
    return;
  const started = epoch;
  phase.value = 'joining';
  feedback.value = '';
  try {
    await requestAdmission(id, share.value || undefined);
  } catch (error) {
    if (started !== epoch) return;
    const { status, code } = problem(error);
    if ([401, 403, 404].includes(status || 0)) {
      unavailable(status);
      return;
    }
    if (status === 409 && code === 'ranking.waitlist_full') {
      phase.value = 'ready';
      feedback.value = 'waitlistFull';
      return;
    }
    phase.value = 'reconcile';
    feedback.value = 'requestUncertain';
    return;
  }
  if (started === epoch) await readAdmission(true);
}
async function join() {
  const id = rankingId.value;
  if (
    !id ||
    !user.user.isLoged ||
    membershipConfirmed ||
    admission.value?.admission !== 'OPEN' ||
    admission.value.state === 'MEMBER' ||
    !(phase.value === 'ready' || phase.value === 'retry')
  )
    return;
  const started = epoch;
  feedback.value = '';
  phase.value = 'joining';
  try {
    if (props.embedded) {
      if (!share.value) return;
      await joinSharedRanking(share.value);
    } else await joinOpenRanking(id);
  } catch (error) {
    if (started !== epoch) return;
    const { status, code } = problem(error);
    if (status === 401 || status === 403 || status === 404) {
      unavailable(status);
      return;
    }
    if (status === 400 && code === 'ranking.invalid_join') {
      unavailable(status, 'invalid');
      return;
    }
    if (status === 409 && code === 'ranking.membership_limit_reached') {
      phase.value = 'retry';
      feedback.value = 'membershipLimitReached';
      return;
    }
    phase.value = 'reconcile';
    feedback.value = 'uncertain';
    return;
  }
  if (started !== epoch) return;
  membershipConfirmed = true;
  await verify(id, started, false);
}
async function recheck() {
  const id = rankingId.value;
  if (!id || !user.user.isLoged || !['reconcile', 'ready'].includes(phase.value)) return;
  if (admission.value?.admission === 'OPEN' && phase.value === 'reconcile' && !props.embedded)
    await verify(id, epoch, true);
  else await readAdmission();
}
</script>
<template>
  <component :is="embedded ? 'div' : BaseContainerMain">
    <section
      class="mm-join-ranking"
      :class="{ 'mm-join-ranking-embedded': embedded }"
      aria-labelledby="ranking-join-title"
      :aria-busy="phase === 'joining' || phase === 'checking'"
    >
      <NuxtLink
        v-if="!embedded"
        to="/movies/collections"
        class="mm-contextual-back mm-join-back"
        no-prefetch
        ><BaseIcon name="chevron-left" />{{ t('rankingJoin.back') }}</NuxtLink
      >
      <component :is="embedded ? 'h2' : 'h1'" id="ranking-join-title">{{
        t('rankingJoin.title')
      }}</component>
      <p v-if="!rankingId || (embedded && !share)" role="alert">
        {{ t('rankingJoin.unavailable') }}
      </p>
      <template v-else-if="embedded && (!sessionChecked || !user.user.isLoged)">
        <p v-if="sessionChecked">{{ t('rankingJoin.signInHint') }}</p>
        <a
          v-if="sessionChecked"
          href="/login"
          target="_blank"
          rel="noopener noreferrer"
          class="mm-button"
          >{{ t('rankingJoin.signIn') }}</a
        >
        <button
          type="button"
          class="mm-button mm-button-primary"
          :disabled="phase === 'checking'"
          @click="checkSession"
        >
          {{ t('rankingJoin.checkSession') }}
        </button>
        <p v-if="feedback" role="alert">{{ t(`rankingJoin.${feedback}`) }}</p>
      </template>
      <template v-else-if="user.user.isLoged">
        <template v-if="authorized">
          <p role="status">
            {{ t('rankingJoin.confirmed', { name: authorized.name || t('rankings.unnamed') }) }}
          </p>
          <NuxtLink
            :to="`/movies/collections/${authorized.ranking_id}`"
            class="mm-button mm-button-primary"
            no-prefetch
            >{{ t('rankingJoin.open') }}</NuxtLink
          >
        </template>
        <template v-else>
          <p v-if="phase === 'ready' && admission?.admission === 'OPEN'">
            {{ t('rankingJoin.intro') }}
          </p>
          <p
            v-if="
              phase === 'ready' && admission?.admission === 'APPROVAL' && admission.state === 'NONE'
            "
          >
            {{ t('rankingJoin.approvalIntro') }}
          </p>
          <p
            v-if="
              phase === 'ready' && admission?.state === 'PENDING' && admission.admission !== 'OPEN'
            "
            role="status"
          >
            {{
              t(
                admission.admission === 'INVITATION'
                  ? 'rankingJoin.pendingPaused'
                  : 'rankingJoin.pending',
              )
            }}
          </p>
          <p v-if="phase === 'ready' && admission?.admission === 'INVITATION'">
            {{ t('rankingJoin.invitationOnly') }}
          </p>
          <p v-if="phase === 'joining' || phase === 'checking'" role="status">
            {{ t('rankingJoin.working') }}
          </p>
          <p v-if="feedback" role="alert">{{ t(`rankingJoin.${feedback}`) }}</p>
          <button
            v-if="
              (phase === 'ready' || phase === 'retry') &&
              admission?.admission === 'OPEN' &&
              admission.state !== 'MEMBER'
            "
            type="button"
            class="mm-button mm-button-primary"
            @click="join"
          >
            {{ t(phase === 'retry' ? 'rankingJoin.retry' : 'rankingJoin.join') }}
          </button>
          <button
            v-else-if="
              phase === 'reconcile' || (phase === 'ready' && admission?.state === 'PENDING')
            "
            type="button"
            class="mm-button"
            @click="recheck"
          >
            {{ t('rankingJoin.check') }}
          </button>
          <button
            v-if="
              phase === 'ready' && admission?.admission === 'APPROVAL' && admission.state === 'NONE'
            "
            type="button"
            class="mm-button mm-button-primary"
            @click="requestAccess"
          >
            {{ t('rankingJoin.requestAccess') }}
          </button>
        </template>
      </template>
      <p v-else role="status">{{ t('rankingJoin.sessionExpired') }}</p>
    </section>
  </component>
</template>
<style scoped>
.mm-join-ranking {
  max-width: 680px;
  min-width: 0;
  padding: clamp(18px, 4vw, 28px);
  border: 1px solid var(--mm-border);
  border-radius: 16px;
  background: var(--mm-surface);
  overflow-wrap: anywhere;
}
.mm-join-ranking-embedded {
  max-width: none;
  width: 100%;
}
.mm-join-ranking h1,
.mm-join-ranking h2 {
  margin: 0.5rem 0;
}
.mm-join-ranking p {
  line-height: 1.6;
}
.mm-join-back {
  margin-bottom: 12px;
}
</style>
