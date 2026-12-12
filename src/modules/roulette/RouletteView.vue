<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseDialogFormMovieSummary from '~/core/components/BaseDialogFormMovieSummary.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { tmdbImageUrl } from '~/modules/movie/utils/MovieStateUtils';
import { useUserStore } from '~/core/stores/UserStore';
import { RouletteService } from './service';
import { RULES, type Rule, type Lobby, type Member, type OwnList, type Room } from './contract';
const props = defineProps<{ collectionId: string }>();
const user = useUserStore(),
  nuxt = useNuxtApp(),
  { t, locale } = useI18n();
const scope = computed(() =>
  JSON.stringify([props.collectionId, user.user.id, user.user.generation, user.user.isLoged]),
);
const lobby = ref<Lobby>(),
  room = ref<Room>(),
  roomId = ref<string>(),
  members = ref<Member[]>([]),
  cursor = ref<string | null>(null);
const lists = ref<OwnList[]>([]),
  invitees = ref<string[]>([]),
  selection = ref<string[]>([]),
  accepted = ref(false),
  rule = ref<Rule>('SELECTED');
const creating = ref(false),
  loading = ref(false),
  busy = ref(false),
  error = ref(''),
  editing = ref(false),
  loadingMembers = ref(false);
const polling = ref(false);
const summaryMovieId = ref<number>();
let epoch = 0,
  mounted = false;
const imageBase = String(useRuntimeConfig().public.tmdbImageBase || '').replace(/\/$/, '');
const poster = computed(() =>
  room.value?.winner?.poster_path
    ? tmdbImageUrl(imageBase, room.value.winner.poster_path, 'w342')
    : undefined,
);
let timer: ReturnType<typeof setInterval> | undefined;
const ownChoices = computed(() =>
  !room.value
    ? []
    : room.value.rule === 'ALL_PUBLIC'
      ? lists.value.filter((x) => x.shareable)
      : lists.value,
);
const chosenIds = computed(() =>
  room.value?.rule === 'SELECTED' ? selection.value : ownChoices.value.map((x) => x.id),
);
const title = computed(() => {
  const winner = room.value?.winner;
  return winner
    ? (locale.value.startsWith('pt')
        ? winner.title || winner.title_english
        : winner.title_english || winner.title) || t('roulette.untitled')
    : '';
});
function openWinnerDetails() {
  const winner = room.value?.winner;
  if (!winner) return;
  summaryMovieId.value = winner.tmdb_id;
}

function updateDetailsVisibility(isOpen: boolean) {
  if (!isOpen) summaryMovieId.value = undefined;
}

watch(
  () => (room.value?.winner ? room.value.id : undefined),
  () => updateDetailsVisibility(false),
  { flush: 'sync' },
);

const current = (key: string, generation: number) =>
  mounted && scope.value === key && epoch === generation;
function resetRoom() {
  room.value = undefined;
  roomId.value = undefined;
  lists.value = [];
  editing.value = false;
  accepted.value = false;
  selection.value = [];
}
function reset() {
  epoch++;
  lobby.value = undefined;
  resetRoom();
  members.value = [];
  cursor.value = null;
  invitees.value = [];
  rule.value = 'SELECTED';
  creating.value = false;
  loading.value = false;
  busy.value = false;
  error.value = '';
  loadingMembers.value = false;
  polling.value = false;
}
function status(err: unknown) {
  return (err as { response?: { status?: number } })?.response?.status;
}
async function readLobby() {
  if (!mounted || !user.user.isLoged || busy.value || loading.value || polling.value) return;
  const key = scope.value,
    version = epoch;
  loading.value = true;
  error.value = '';
  try {
    const value = await nuxt.runWithContext(() => RouletteService.lobby(props.collectionId));
    if (current(key, version)) lobby.value = value;
  } catch {
    if (current(key, version)) {
      lobby.value = undefined;
      error.value = 'unavailable';
    }
  } finally {
    if (current(key, version)) loading.value = false;
  }
}
async function readMembers(append = false) {
  if (
    loadingMembers.value ||
    !creating.value ||
    !lobby.value?.can_create ||
    (append && !cursor.value)
  )
    return;
  const key = scope.value,
    version = epoch;
  loadingMembers.value = true;
  try {
    const p = await nuxt.runWithContext(() =>
      RouletteService.candidates(props.collectionId, append ? cursor.value! : undefined),
    );
    if (current(key, version) && creating.value) {
      members.value = [...(append ? members.value : []), ...p.items];
      cursor.value = p.next_cursor;
    }
  } catch {
    if (current(key, version)) error.value = 'unavailable';
  } finally {
    if (current(key, version)) loadingMembers.value = false;
  }
}
function openCreation() {
  creating.value = true;
  members.value = [];
  cursor.value = null;
  invitees.value = [];
  void readMembers();
}
function toggleInvite(id: string) {
  if (invitees.value.includes(id)) invitees.value = invitees.value.filter((x) => x !== id);
  else if (invitees.value.length < 29) invitees.value = [...invitees.value, id];
}
async function readOwn() {
  const key = scope.value,
    version = epoch,
    selected = roomId.value;
  const data = await nuxt.runWithContext(() => RouletteService.lists(props.collectionId));
  if (current(key, version) && roomId.value === selected) {
    lists.value = data;
    selection.value = (room.value?.selected_lists ?? []).filter((id) =>
      data.some((l) => l.id === id),
    );
    accepted.value = false;
  }
}
async function openRoom(id: string) {
  if (busy.value || loading.value) return;
  epoch++;
  polling.value = false;
  const key = scope.value,
    version = epoch;
  resetRoom();
  roomId.value = id;
  creating.value = false;
  loading.value = true;
  error.value = '';
  try {
    const value = await nuxt.runWithContext(() => RouletteService.room(props.collectionId, id));
    if (!current(key, version)) return;
    room.value = value;
    if (value.state === 'INVITED') {
      editing.value = true;
      await readOwn();
    }
  } catch {
    if (current(key, version)) {
      room.value = undefined;
      error.value = 'unavailable';
    }
  } finally {
    if (current(key, version)) loading.value = false;
  }
}
function returnLobby() {
  epoch++;
  polling.value = false;
  resetRoom();
  creating.value = false;
  loading.value = false;
  busy.value = false;
  error.value = '';
  void readLobby();
}
async function mutate(action: 'create' | 'consent' | 'spin' | 'leave' | 'close') {
  if (busy.value || loading.value || polling.value) return;
  if (action === 'create' && !lobby.value?.can_create) return;
  if (action !== 'create' && !room.value) return;
  if (action === 'consent' && (!accepted.value || !chosenIds.value.length)) return;
  if (
    action === 'spin' &&
    (!room.value?.host || room.value.state !== 'READY' || room.value.revision >= 200)
  )
    return;
  const key = scope.value,
    version = epoch,
    id = room.value?.id,
    revision = room.value?.revision ?? 0;
  busy.value = true;
  error.value = '';
  try {
    const value = await nuxt.runWithContext(async () => {
      if (action === 'create')
        return RouletteService.create(props.collectionId, rule.value, invitees.value);
      if (action === 'consent')
        return RouletteService.consent(props.collectionId, id!, chosenIds.value);
      if (action === 'spin') return RouletteService.spin(props.collectionId, id!, revision);
      if (action === 'close') return RouletteService.close(props.collectionId, id!);
      return RouletteService.leave(props.collectionId, id!);
    });
    if (!current(key, version)) return;
    if (action === 'leave' || action === 'close') {
      returnLobby();
      return;
    }
    if (value) {
      room.value = value;
      roomId.value = value.id;
      creating.value = false;
      editing.value = value.state === 'INVITED';
      accepted.value = false;
      if (editing.value) await readOwn();
    }
  } catch (err) {
    if (!current(key, version)) return;
    if (status(err) === 401 || status(err) === 403 || status(err) === 404) {
      resetRoom();
      lobby.value = undefined;
      error.value = 'unavailable';
      return;
    }
    error.value = status(err) === 409 ? 'conflict' : 'mutationError';
    if (action === 'create') {
      creating.value = false;
      try {
        const fresh = await nuxt.runWithContext(() => RouletteService.lobby(props.collectionId));
        if (current(key, version)) lobby.value = fresh;
      } catch {
        if (current(key, version)) lobby.value = undefined;
      }
    }
    if (roomId.value) {
      try {
        const fresh = await nuxt.runWithContext(() =>
          RouletteService.room(props.collectionId, roomId.value!),
        );
        if (current(key, version)) {
          room.value = fresh;
          if (action === 'consent' || action === 'spin') {
            editing.value = true;
            await readOwn();
          }
        }
      } catch {
        if (current(key, version)) {
          room.value = undefined;
        }
      }
    }
  } finally {
    if (current(key, version)) busy.value = false;
  }
}
async function edit() {
  if (busy.value || loading.value || !room.value) return;
  editing.value = true;
  loading.value = true;
  error.value = '';
  const key = scope.value,
    version = epoch;
  try {
    await readOwn();
  } catch {
    if (current(key, version)) {
      error.value = 'unavailable';
      lists.value = [];
    }
  } finally {
    if (current(key, version)) loading.value = false;
  }
}
function toggleList(id: string) {
  accepted.value = false;
  selection.value = selection.value.includes(id)
    ? selection.value.filter((x) => x !== id)
    : [...selection.value, id];
}
async function poll() {
  if (
    !mounted ||
    document.visibilityState !== 'visible' ||
    !roomId.value ||
    !room.value ||
    busy.value ||
    loading.value ||
    polling.value
  )
    return;
  const key = scope.value,
    version = epoch,
    id = roomId.value;
  polling.value = true;
  try {
    const value = await nuxt.runWithContext(() => RouletteService.room(props.collectionId, id));
    if (current(key, version) && roomId.value === id) room.value = value;
  } catch (err) {
    if (current(key, version)) {
      room.value = undefined;
      error.value = status(err) === 404 ? 'closed' : 'unavailable';
    }
  } finally {
    if (current(key, version)) polling.value = false;
  }
}
watch(
  scope,
  () => {
    reset();
    void readLobby();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  void readLobby();
  timer = setInterval(poll, 5000);
});
onBeforeUnmount(() => {
  mounted = false;
  reset();
  if (timer) clearInterval(timer);
});
</script>

<template>
  <BaseContainerMain>
    <NuxtLink class="mm-back-link" :to="'/movies/collections/' + collectionId"
      ><BaseIcon name="chevron-left" />{{ t('rankingDetail.back') }}</NuxtLink
    >
    <header class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:mb-5">
      <div>
        <h1 class="tw:text-2xl tw:font-bold">{{ t('roulette.title') }}</h1>
        <p class="mm-muted">{{ t('roulette.subtitle') }}</p>
      </div>
      <button v-if="roomId" type="button" class="mm-button" :disabled="busy" @click="returnLobby">
        {{ t('roulette.backEvents') }}
      </button>
      <button
        v-else-if="lobby?.can_create && !creating"
        type="button"
        class="mm-button mm-button-primary"
        @click="openCreation"
      >
        <BaseIcon name="plus" />{{ t('roulette.create') }}
      </button>
    </header>
    <p v-if="error" class="mm-error" role="alert">
      {{ t('roulette.' + error) }}
      <button
        class="mm-button"
        :disabled="busy || loading"
        @click="roomId ? openRoom(roomId) : readLobby()"
      >
        {{ t('roulette.retry') }}
      </button>
    </p>
    <p v-if="loading && !room" class="mm-muted" role="status">{{ t('roulette.loading') }}</p>
    <section v-if="!roomId && lobby && !creating" class="tw:grid tw:gap-3">
      <p v-if="!lobby.events.length" class="mm-empty">{{ t('roulette.noEvents') }}</p>
      <button
        v-for="event in lobby.events"
        :key="event.id"
        type="button"
        class="roulette-panel roulette-event"
        @click="openRoom(event.id)"
      >
        <span
          ><strong>{{ t('roulette.rules.' + event.rule) }}</strong
          ><small class="mm-muted tw:block"
            >{{ t('roulette.states.' + event.state) }} ·
            {{ event.host ? t('roulette.host') : t('roulette.invited') }}</small
          ></span
        ><BaseIcon name="chevron-right" />
      </button>
      <button class="mm-button" type="button" :disabled="loading" @click="readLobby">
        <BaseIcon name="refresh" />{{ t('roulette.refresh') }}
      </button>
    </section>
    <section v-if="creating" class="roulette-panel tw:grid tw:gap-4">
      <h2>{{ t('roulette.create') }}</h2>
      <fieldset class="tw:grid tw:gap-2">
        <legend>{{ t('roulette.chooseRule') }}</legend>
        <label v-for="policy in RULES" :key="policy" class="roulette-choice"
          ><input
            v-model="rule"
            class="mm-choice"
            type="radio"
            :value="policy"
            :disabled="busy"
          /><span
            ><b>{{ t('roulette.rules.' + policy) }}</b
            ><small class="mm-muted tw:block">{{ t('roulette.details.' + policy) }}</small></span
          ></label
        >
      </fieldset>
      <h3>{{ t('roulette.chooseMembers') }} ({{ invitees.length }}/29)</h3>
      <p class="mm-muted">{{ t('roulette.soloHint') }}</p>
      <div class="roulette-list">
        <label v-for="member in members" :key="member.membership_id" class="roulette-choice"
          ><input
            :checked="invitees.includes(member.membership_id)"
            :disabled="busy || (!invitees.includes(member.membership_id) && invitees.length >= 29)"
            class="mm-choice"
            type="checkbox"
            @change="toggleInvite(member.membership_id)"
          />{{ member.name }}</label
        >
      </div>
      <button
        v-if="cursor"
        class="mm-button"
        type="button"
        :disabled="loadingMembers"
        @click="readMembers(true)"
      >
        {{ t('roulette.more') }}
      </button>
      <div class="tw:flex tw:flex-wrap tw:gap-2">
        <button class="mm-button mm-button-primary" :disabled="busy" @click="mutate('create')">
          {{ t('roulette.create') }}</button
        ><button class="mm-button" :disabled="busy" @click="creating = false">
          {{ t('roulette.cancel') }}
        </button>
      </div>
    </section>
    <section v-if="room" class="tw:grid tw:gap-4">
      <article class="roulette-panel tw:grid tw:gap-3">
        <div class="tw:flex tw:flex-wrap tw:justify-between tw:gap-2">
          <h2>{{ t('roulette.rules.' + room.rule) }}</h2>
          <span class="mm-muted">{{ t('roulette.readyCount', { count: room.ready_count }) }}</span>
        </div>
        <p class="mm-muted">{{ t('roulette.details.' + room.rule) }}</p>
        <div class="roulette-list">
          <div
            v-for="person in room.participants"
            :key="person.membership_id"
            class="roulette-person"
          >
            <span
              >{{ person.name }}
              <small v-if="person.host" class="mm-muted">· {{ t('roulette.host') }}</small></span
            ><span :class="person.state === 'READY' ? 'roulette-ready' : 'mm-muted'">{{
              t('roulette.states.' + person.state)
            }}</span>
          </div>
        </div>
      </article>
      <article class="roulette-panel tw:grid tw:gap-3">
        <div class="tw:flex tw:justify-between tw:gap-2">
          <h2>{{ t('roulette.contribution') }}</h2>
          <button v-if="!editing" class="mm-button" :disabled="busy" @click="edit">
            <BaseIcon name="edit" />{{ t('roulette.reconfirm') }}
          </button>
        </div>
        <div v-if="editing" class="tw:grid tw:gap-3">
          <p class="mm-muted">{{ t('roulette.consentHint') }}</p>
          <p v-if="!ownChoices.length" class="mm-empty">{{ t('roulette.noLists') }}</p>
          <div v-else class="roulette-list">
            <label v-for="list in ownChoices" :key="list.id" class="roulette-choice"
              ><input
                v-if="room.rule === 'SELECTED'"
                type="checkbox"
                class="mm-choice"
                :checked="selection.includes(list.id)"
                :disabled="busy || loading"
                @change="toggleList(list.id)"
              /><BaseIcon v-else name="check" /><span
                >{{ list.name }}
                <small class="mm-muted"
                  >· {{ list.shareable ? t('roulette.public') : t('roulette.private') }}</small
                ></span
              ></label
            >
          </div>
          <label class="roulette-choice"
            ><input
              v-model="accepted"
              type="checkbox"
              class="mm-choice"
              :disabled="busy || loading || !chosenIds.length"
            />{{ t('roulette.consent') }}</label
          >
          <button
            type="button"
            class="mm-button mm-button-primary"
            :disabled="!accepted || !chosenIds.length || busy || loading || polling"
            @click="mutate('consent')"
          >
            <BaseIcon name="check" />{{ t('roulette.confirm') }}
          </button>
        </div>
        <p v-else class="roulette-ready">{{ t('roulette.states.READY') }}</p>
      </article>
      <article class="roulette-stage roulette-panel tw:grid tw:gap-4">
        <p class="mm-muted">{{ t('roulette.result') }}</p>
        <div class="roulette-wheel" aria-hidden="true">✦</div>
        <div v-if="room.winner" aria-live="polite" class="tw:min-w-0 tw:text-center">
          <small class="mm-muted">{{
            t('roulette.drawNumber', { number: room.winner.revision })
          }}</small>
          <button
            type="button"
            class="roulette-winner"
            aria-haspopup="dialog"
            @click="openWinnerDetails"
          >
            <img
              v-if="poster"
              class="roulette-poster"
              :src="poster"
              alt=""
              width="120"
              height="180"
            />
            <span class="tw:text-xl tw:font-bold">{{ title }}</span>
            <span class="roulette-winner-action">{{ t('roulette.viewDetails') }}</span>
          </button>
        </div>
        <p v-else class="mm-muted tw:text-center">{{ t('roulette.waitingResult') }}</p>
        <button
          v-if="room.host"
          type="button"
          class="mm-button mm-button-primary"
          :disabled="room.state !== 'READY' || busy || loading || polling || room.revision >= 200"
          @click="mutate('spin')"
        >
          {{ busy ? t('roulette.loading') : t('roulette.spin') }}
        </button>
      </article>
      <button
        v-if="room.host"
        class="mm-button roulette-danger"
        type="button"
        :disabled="busy || polling"
        @click="mutate('close')"
      >
        {{ t('roulette.close') }}
      </button>
      <button
        v-else
        class="mm-button roulette-danger"
        type="button"
        :disabled="busy || polling"
        @click="mutate('leave')"
      >
        {{ t('roulette.leave') }}
      </button>
    </section>
    <BaseDialogFormMovieSummary
      :model-value="summaryMovieId !== undefined"
      :movie-id="summaryMovieId"
      @update:model-value="updateDetailsVisibility"
    />
  </BaseContainerMain>
</template>
<style scoped>
.roulette-panel {
  border: 1px solid var(--mm-border);
  background: var(--mm-glass-raised);
  border-radius: var(--mm-radius);
  padding: clamp(12px, 2vw, 24px);
  min-width: 0;
  color: var(--mm-text);
}
.roulette-event {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: start;
  gap: 12px;
  cursor: pointer;
}
.roulette-event:hover,
.roulette-choice:hover {
  background: var(--mm-tint);
}
.roulette-choice,
.roulette-person {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius);
  padding: 10px 12px;
  min-height: 44px;
  overflow-wrap: anywhere;
}
.roulette-choice input {
  flex-shrink: 0;
}
.roulette-person {
  justify-content: space-between;
}
.roulette-list {
  display: grid;
  gap: 8px;
  max-height: 48dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.roulette-ready {
  color: #65a985;
  font-weight: 600;
}
.roulette-danger {
  color: var(--mm-danger);
}
.roulette-stage {
  place-items: center;
  text-align: center;
  background:
    radial-gradient(circle at 50% 30%, var(--mm-tint), transparent 75%), var(--mm-glass-raised);
}
.roulette-winner {
  display: grid;
  justify-items: center;
  gap: 6px;
  min-height: 44px;
  max-width: 100%;
  margin-top: 6px;
  padding: 8px 14px;
  border: 1px solid transparent;
  border-radius: var(--mm-control-radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.roulette-winner:hover,
.roulette-winner:focus-visible {
  border-color: var(--mm-border);
  background: var(--mm-tint);
}
.roulette-winner-action {
  color: var(--mm-link);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.roulette-poster {
  display: block;
  width: 120px;
  height: 180px;
  object-fit: cover;
  border-radius: 12px;
  border: 1px solid var(--mm-border);
}
.roulette-wheel {
  width: 128px;
  height: 128px;
  border-radius: 100%;
  border: 3px solid var(--mm-border);
  display: grid;
  place-items: center;
  font-size: 52px;
  color: var(--mm-link);
  box-shadow: 0 0 28px var(--mm-tint);
  background: conic-gradient(
    var(--mm-tint),
    var(--mm-control-bg),
    var(--mm-tint),
    var(--mm-control-bg),
    var(--mm-tint)
  );
}
</style>
