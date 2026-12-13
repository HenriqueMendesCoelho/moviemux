<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import MiniProfileName from '~/modules/profile/mini-profile/components/MiniProfileName.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import type { RoundScope } from '../services/RankingRoundService';
import service from '../services/CollectionRoundReviewsService';
import type { Participant } from '../utils/collectionRoundReviewsContract';

const props = defineProps<{ scope: RoundScope; revision: number }>();
const emit = defineEmits<{ scopeLost: [status: number] }>();
const user = useUserStore();
const { t, n } = useI18n();
const items = ref<Participant[]>([]);
const total = ref(0),
  page = ref(1),
  loading = ref(false),
  error = ref(false),
  initialized = ref(false);
const pages = computed(() => Math.max(1, Math.ceil(total.value / 20)));
let generation = 0;
let request: AbortController | undefined;
function clear() {
  generation++;
  request?.abort();
  items.value = [];
  total.value = 0;
  page.value = 1;
  loading.value = false;
  error.value = false;
  initialized.value = false;
}
function label(item: Participant) {
  return item.deleted
    ? t('rankingDetail.deletedReviewer', { code: item.public_code })
    : item.display_name || t('rankingDetail.anonymousReviewer', { code: item.public_code });
}
async function load() {
  if (!user.user.isLoged) return;
  const started = generation;
  const currentScope = { ...props.scope };
  const currentPage = page.value;
  request?.abort();
  const req = new AbortController();
  request = req;
  loading.value = true;
  const live = () => started === generation && !req.signal.aborted;
  try {
    const result = await service.participants(currentScope, currentPage, req.signal);
    if (!live()) return;
    if (result.revealed !== false) {
      clear();
      return;
    }
    initialized.value = true;
    error.value = false;
    items.value = result.items;
    total.value = result.total;
    if (page.value > pages.value) {
      page.value = pages.value;
      await load();
    }
  } catch (err) {
    if (!live()) return;
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404) {
      clear();
      emit('scopeLost', status);
    } else error.value = true;
  } finally {
    if (live()) loading.value = false;
  }
}
function move(offset: number) {
  if (loading.value || page.value + offset < 1 || page.value + offset > pages.value) return;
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
    void load();
  },
  { immediate: true, flush: 'sync' },
);
watch(
  () => props.revision,
  () => void load(),
);
onBeforeUnmount(clear);
</script>

<template>
  <section class="mm-glass-panel mm-participants" :aria-busy="loading">
    <h2>
      {{ t('rankingDetail.participants') }}
      <span v-if="initialized" class="mm-participant-count">{{ n(total) }}</span>
    </h2>
    <p>{{ t('rankingDetail.participantsHelp') }}</p>
    <p v-if="loading && !initialized" role="status">{{ t('rankingDetail.loading') }}</p>
    <div v-if="error" role="alert">
      <p>{{ t('rankingDetail.participantsError') }}</p>
      <button class="mm-button" type="button" :disabled="loading" @click="load">
        {{ t('rankingDetail.retry') }}
      </button>
    </div>
    <p v-else-if="initialized && total === 0">{{ t('rankingDetail.noParticipants') }}</p>
    <ul v-if="items.length" class="mm-participants-list">
      <li v-for="item in items" :key="item.public_code">
        <BaseIcon name="check" class="mm-participant-check" aria-hidden="true" />
        <MiniProfileName
          v-if="item.display_name && !item.deleted"
          :label="label(item)"
          :reference="{ ...scope, publicCode: item.public_code }"
        />
        <span v-else>{{ label(item) }}</span>
      </li>
    </ul>
    <nav
      v-if="pages > 1"
      class="mm-participant-pagination"
      :aria-label="t('rankingDetail.participants')"
    >
      <button class="mm-button" type="button" :disabled="loading || page <= 1" @click="move(-1)">
        {{ t('rankingDetail.participantsPrevious') }}
      </button>
      <span>{{ n(page) }} / {{ n(pages) }}</span>
      <button class="mm-button" type="button" :disabled="loading || page >= pages" @click="move(1)">
        {{ t('rankingDetail.participantsNext') }}
      </button>
    </nav>
  </section>
</template>

<style scoped>
.mm-participants {
  margin-block: 1rem;
  padding: 16px;
}
.mm-participants h2 {
  margin: 0;
  font-size: 1.1rem;
}
.mm-participants p {
  margin-block: 8px;
}
.mm-participant-count {
  font-size: 0.8em;
  opacity: 0.75;
}
.mm-participants-list {
  list-style: none;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-block: 12px;
  padding: 0;
}
.mm-participants-list li {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  padding: 7px 10px;
  overflow-wrap: anywhere;
  min-width: 0;
}
.mm-participant-check {
  color: #22a06b;
  flex: none;
}
.mm-participant-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
</style>
