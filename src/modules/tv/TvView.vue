<script setup lang="ts">
import RatingCommentField from '../ranking/components/RatingCommentField.vue';
import { normalizeRatingComment } from '../ranking/utils/ratingComment';
import MediaScorePicker from '~/core/components/MediaScorePicker.vue';
import MediaReviewIdentity from '~/core/components/MediaReviewIdentity.vue';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseToolbarSearch from '~/core/components/BaseToolbarSearch.vue';
import FilmCardDensityToggle from '~/core/components/FilmCardDensityToggle.vue';
import { useFilmCardDensity } from '~/core/composables/useFilmCardDensity';
import TvPosterCard from './TvPosterCard.vue';
import '~/core/ui/film-card-density.css';
import { useUserStore } from '~/core/stores/UserStore';
import { tvApi } from './api';
import TvScopeRating from './TvScopeRating.vue';
import { tvUuid, tvCapabilities, isScore } from './contract';
import type {
  Admission,
  Capability,
  Collection,
  Episode,
  EpisodeDetail,
  Entry,
  Invite,
  Member,
  RatingScope,
  Review,
  Season,
  Series,
} from './contract';
const { t, locale } = useI18n();
const density = useFilmCardDensity();
const route = useRoute(),
  router = useRouter(),
  user = useUserStore();
const progression = useProgressionStore();
const collectionId = computed(() =>
  typeof route.params.collectionId === 'string' ? route.params.collectionId : '',
);
const entryId = computed(() =>
  typeof route.params.entryId === 'string' ? route.params.entryId : '',
);
const base = '/tv/collections';
const collections = ref<Collection[]>([]),
  invites = ref<Invite[]>([]),
  collection = ref<Collection>(),
  entries = ref<Entry[]>([]);
const seasons = ref<Season[]>([]),
  episodes = ref<Episode[]>([]),
  selectedSeason = ref(''),
  selectedEpisode = ref<EpisodeDetail>(),
  reviews = ref<Review[]>([]);
const ratingScope = ref<RatingScope>();
const seasonLabel = (s: Season) =>
  s.season_number === 0 ? t('tv.specials') : t('tv.season') + ' ' + s.season_number;
const selectedSeasonLabel = computed(() => {
  const selected = seasons.value.find((s) => s.season_id === selectedSeason.value);
  return selected ? seasonLabel(selected) : t('tv.season');
});
const members = ref<Member[]>([]),
  searchResults = ref<Series[]>([]);
const cursor = ref<string | null>(null),
  searchPage = ref(1),
  searchTotal = ref(0);
const committedQuery = ref(''),
  committedLanguage = ref<'pt-BR' | 'en-US'>('en-US'),
  searchBusy = ref(false),
  searchError = ref(false),
  searched = ref(false);
const name = ref(''),
  admission = ref<Admission>('INVITATION'),
  email = ref(''),
  query = ref(''),
  ownScore = ref<number | null>(null);
const commentDraft = ref(''),
  commentError = ref(false);
const busy = ref(false),
  loading = ref(true),
  error = ref(false),
  message = ref(''),
  mayJoin = ref(false),
  settings = ref(false),
  createOpen = ref(false),
  searchOpen = ref(false);
const confirm = ref<InstanceType<typeof BaseConfirmDialog>>();
let current = 0,
  seasonRequest = 0,
  episodeRequest = 0,
  searchRequest = 0;
let confirmation: (() => Promise<void>) | undefined;
function has(grant: Capability) {
  return Boolean(
    collection.value && (collection.value.owned || collection.value.capabilities.includes(grant)),
  );
}
function reset() {
  current++;
  seasonRequest++;
  episodeRequest++;
  searchRequest++;
  collections.value = [];
  invites.value = [];
  collection.value = undefined;
  entries.value = [];
  seasons.value = [];
  episodes.value = [];
  selectedSeason.value = '';
  selectedEpisode.value = undefined;
  ratingScope.value = undefined;
  reviews.value = [];
  members.value = [];
  clearSearch();
  cursor.value = null;
  busy.value = false;
  error.value = false;
  message.value = '';
  mayJoin.value = false;
  settings.value = false;
  createOpen.value = false;
  searchOpen.value = false;
  query.value = '';
  email.value = '';
  name.value = '';
  admission.value = 'INVITATION';
  ownScore.value = null;
  commentDraft.value = '';
  commentError.value = false;
  confirmation = undefined;
}
function denied(err: unknown) {
  const status = (err as { response?: { status?: number } })?.response?.status;
  return status === 401 || status === 403 || status === 404;
}
function fail(err: unknown) {
  if (denied(err)) {
    reset();
    error.value = true;
    loading.value = false;
    return;
  }
  error.value = true;
}
async function reload() {
  reset();
  loading.value = true;
  const epoch = current;
  try {
    if (!user.user.isLoged) return;
    const c = collectionId.value,
      e = entryId.value;
    if (!c) {
      const [directory, inbox] = await Promise.all([tvApi.list(), tvApi.inbox()]);
      if (epoch !== current) return;
      collections.value = directory.items;
      cursor.value = directory.next_cursor;
      invites.value = inbox;
      return;
    }
    if (!tvUuid.test(c) || (e && !tvUuid.test(e))) throw new Error('Invalid scope');
    let summary: Collection;
    try {
      summary = await tvApi.get(c);
    } catch (err) {
      if (!denied(err) || e) throw err;
      const state = await tvApi.admission(c);
      if (epoch === current && state.admission === 'OPEN' && state.state === 'NONE') {
        mayJoin.value = true;
        return;
      }
      throw err;
    }
    if (epoch !== current) return;
    collection.value = summary;
    admission.value = summary.admission;
    if (e) {
      const list = await tvApi.seasons(c, e);
      if (epoch === current) seasons.value = list;
    } else {
      const page = await tvApi.entries(c);
      if (epoch === current) {
        entries.value = page.items;
        cursor.value = page.next_cursor;
      }
    }
  } catch (err) {
    if (epoch === current) fail(err);
  } finally {
    if (epoch === current) loading.value = false;
  }
}
async function action(work: (epoch: number) => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = false;
  message.value = '';
  const epoch = current;
  try {
    await work(epoch);
  } catch (err) {
    if (epoch === current) fail(err);
  } finally {
    if (epoch === current) busy.value = false;
  }
}
function ask(text: string, task: () => Promise<void>) {
  confirmation = task;
  confirm.value?.show({ message: text });
}
function confirmed() {
  const run = confirmation;
  confirmation = undefined;
  if (run) void run();
}
function more() {
  const after = cursor.value;
  if (!after) return;
  void action(async (epoch) => {
    if (collectionId.value) {
      const page = await tvApi.entries(collectionId.value, after);
      if (epoch === current) {
        entries.value = [...entries.value, ...page.items];
        cursor.value = page.next_cursor;
      }
    } else {
      const page = await tvApi.list(after);
      if (epoch === current) {
        collections.value = [...collections.value, ...page.items];
        cursor.value = page.next_cursor;
      }
    }
  });
}
function create() {
  if (!name.value.trim() || Array.from(name.value.trim()).length > 120) return;
  void action(async (epoch) => {
    const v = await tvApi.create(name.value.trim(), admission.value);
    if (epoch === current) await router.push(base + '/' + v.collection_id);
  });
}
function accept(i: Invite) {
  void action(async (epoch) => {
    await tvApi.accept(i.collection_id, i.invitation_id);
    if (epoch === current) await router.push(base + '/' + i.collection_id);
  });
}
function join() {
  void action(async (epoch) => {
    await tvApi.join(collectionId.value);
    if (epoch === current) await reload();
  });
}
function loadSettings() {
  settings.value = !settings.value;
  if (settings.value && collection.value?.owned)
    void action(async (epoch) => {
      const list = await tvApi.members(collectionId.value);
      if (epoch === current) members.value = list;
    });
}
function changeAdmission() {
  const mode = admission.value,
    c = collectionId.value;
  if (!collection.value?.owned || mode === collection.value.admission) return;
  ask(t('tv.confirmAdmission'), () =>
    action(async (epoch) => {
      const updated = await tvApi.setAdmission(c, mode);
      if (epoch === current) {
        collection.value = updated;
        message.value = t('tv.saved');
      }
    }),
  );
}
function sendInvite() {
  void action(async (epoch) => {
    await tvApi.invite(collectionId.value, email.value.trim());
    if (epoch === current) {
      email.value = '';
      message.value = t('tv.inviteReceived');
    }
  });
}
function toggleGrant(m: Member, g: Capability) {
  if (m.owned) return;
  m.capabilities = m.capabilities.includes(g)
    ? m.capabilities.filter((x) => x !== g)
    : [...m.capabilities, g];
}
function saveGrants(m: Member) {
  void action(async (epoch) => {
    const c = collectionId.value;
    await tvApi.grants(c, m.membership_id, m.capabilities);
    if (epoch !== current) return;
    const list = await tvApi.members(c);
    if (epoch === current) {
      members.value = list;
      message.value = t('tv.saved');
    }
  });
}
function clearSearch() {
  searchRequest++;
  query.value = '';
  committedQuery.value = '';
  searchResults.value = [];
  searchPage.value = 1;
  searchTotal.value = 0;
  searchBusy.value = false;
  searchError.value = false;
  searched.value = false;
}
function toggleSearch() {
  searchOpen.value = !searchOpen.value;
  if (!searchOpen.value) clearSearch();
}
async function search(page = 1, submit = true) {
  const value = submit ? query.value.trim() : committedQuery.value;
  if (!searchOpen.value || !has('ADD_ENTRY') || !value || Array.from(value).length > 100) return;
  if (submit && searchBusy.value && value === committedQuery.value) return;
  if (!submit && (searchBusy.value || page < 1 || page > Math.max(1, searchTotal.value))) return;
  const seq = ++searchRequest,
    epoch = current;
  if (submit) {
    committedQuery.value = value;
    committedLanguage.value = locale.value === 'pt-BR' ? 'pt-BR' : 'en-US';
    searchTotal.value = 0;
    searchPage.value = 1;
  }
  searchResults.value = [];
  searchPage.value = page;
  searchBusy.value = true;
  searchError.value = false;
  searched.value = true;
  try {
    const response = await tvApi.search(value, committedLanguage.value, page);
    if (epoch === current && seq === searchRequest) {
      searchResults.value = response.items;
      searchPage.value = response.page;
      searchTotal.value = response.total_pages;
    }
  } catch (err) {
    if (epoch !== current || seq !== searchRequest) return;
    if (denied(err)) fail(err);
    else searchError.value = true;
  } finally {
    if (epoch === current && seq === searchRequest) searchBusy.value = false;
  }
}
function submitSearch() {
  if (!query.value.trim()) return clearSearch();
  void search();
}
function retrySearch() {
  void search(searchPage.value, false);
}
function add(s: Series) {
  void action(async (epoch) => {
    const c = collectionId.value;
    const v = await tvApi.add(c, s.tmdb_id);
    if (epoch === current) await router.push(base + '/' + c + '/' + v.entry_id);
  });
}
function openRatingScope(scope: RatingScope) {
  episodeRequest++;
  selectedEpisode.value = undefined;
  reviews.value = [];
  ownScore.value = null;
  commentDraft.value = '';
  commentError.value = false;
  ratingScope.value = scope;
}
async function chooseSeason(s: Season) {
  const req = ++seasonRequest;
  episodeRequest++;
  selectedSeason.value = s.season_id;
  ratingScope.value = undefined;
  episodes.value = [];
  selectedEpisode.value = undefined;
  reviews.value = [];
  ownScore.value = null;
  commentDraft.value = '';
  commentError.value = false;
  if (!s.synced) return;
  const epoch = current;
  try {
    const list = await tvApi.episodes(collectionId.value, entryId.value, s.season_id);
    if (epoch === current && req === seasonRequest) episodes.value = list;
  } catch (err) {
    if (epoch === current && req === seasonRequest) fail(err);
  }
}
function sync(s: Season) {
  void action(async (epoch) => {
    const c = collectionId.value,
      e = entryId.value;
    await tvApi.sync(c, e, s.season_id);
    if (epoch !== current) return;
    const list = await tvApi.seasons(c, e);
    if (epoch !== current) return;
    seasons.value = list;
    const updated = list.find((x) => x.season_id === s.season_id);
    if (updated) await chooseSeason(updated);
  });
}
async function chooseEpisode(id: string) {
  const req = ++episodeRequest,
    epoch = current,
    c = collectionId.value,
    e = entryId.value;
  ratingScope.value = undefined;
  selectedEpisode.value = undefined;
  reviews.value = [];
  ownScore.value = null;
  commentDraft.value = '';
  commentError.value = false;
  try {
    const detail = await tvApi.episode(c, e, id);
    if (epoch !== current || req !== episodeRequest) return;
    selectedEpisode.value = detail;
    ownScore.value = detail.own_score;
    commentDraft.value = detail.own_comment ?? '';
    if (detail.revealed) {
      const result = await tvApi.reviews(c, e, id);
      if (epoch === current && req === episodeRequest && result.revealed)
        reviews.value = result.reviews;
    }
  } catch (err) {
    if (epoch === current && req === episodeRequest) fail(err);
  }
}
function updateOwn() {
  const selected = selectedEpisode.value,
    score = ownScore.value;
  if (!selected || !isScore(score) || !has('RATE_OWN')) return;
  let comment: string | null | undefined;
  try {
    comment =
      selected.own_comment === undefined ? undefined : normalizeRatingComment(commentDraft.value);
    commentError.value = false;
  } catch {
    commentError.value = true;
    return;
  }
  void action(async (epoch) => {
    if (comment === undefined)
      await tvApi.rate(collectionId.value, entryId.value, selected.episode_id, score);
    else await tvApi.rate(collectionId.value, entryId.value, selected.episode_id, score, comment);
    if (epoch === current) void progression.refresh();
    if (epoch === current && selectedEpisode.value?.episode_id === selected.episode_id) {
      await chooseEpisode(selected.episode_id);
      const row = episodes.value.find((x) => x.episode_id === selected.episode_id);
      if (row) row.own_score = score;
    }
  });
}
function reveal() {
  const selected = selectedEpisode.value;
  if (!selected?.can_reveal || selected.revealed) return;
  const c = collectionId.value,
    e = entryId.value;
  ask(t('tv.confirmReveal'), () =>
    action(async (epoch) => {
      await tvApi.reveal(c, e, selected.episode_id);
      if (epoch === current && selectedEpisode.value?.episode_id === selected.episode_id) {
        await chooseEpisode(selected.episode_id);
        const row = episodes.value.find((x) => x.episode_id === selected.episode_id);
        if (row) row.revealed = true;
      }
    }),
  );
}
let stopWatch: (() => void) | undefined;
onMounted(() => {
  stopWatch = watch(
    () => [route.path, user.user.id, user.user.generation, user.user.isLoged],
    () => void reload(),
    { immediate: true, flush: 'sync' },
  );
});
onBeforeUnmount(() => {
  stopWatch?.();
  reset();
});
useHead(() => ({ title: 'MovieMux - ' + t('tv.title') }));
</script>
<template>
  <BaseContainerMain>
    <div class="tw:mx-auto tw:flex tw:max-w-6xl tw:flex-col tw:gap-5">
      <header
        class="mm-page-heading tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3"
      >
        <div>
          <NuxtLink
            v-if="collectionId"
            :to="entryId ? base + '/' + collectionId : base"
            class="mm-text-button tw:inline-flex tw:items-center tw:gap-2"
            ><BaseIcon name="chevron-left" /> {{ t('tv.back') }}</NuxtLink
          >
          <h1>{{ collection?.name || t('tv.title') }}</h1>
          <p class="mm-muted">{{ t('tv.subtitle') }}</p>
        </div>
        <NuxtLink to="/movies/collections" class="mm-button">{{ t('tv.movies') }}</NuxtLink>
      </header>
      <BaseSkeleton v-if="loading" shape="block" height="8rem" />
      <div
        v-else-if="error"
        role="alert"
        class="mm-panel tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:p-4"
      >
        <p>{{ t('tv.error') }}</p>
        <button class="mm-button" @click="reload">{{ t('tv.retry') }}</button>
      </div>
      <p v-if="message" role="status" class="mm-muted">{{ message }}</p>
      <template v-if="!loading && !error && !collectionId">
        <button class="mm-button mm-button-primary tw:self-start" @click="createOpen = !createOpen">
          {{ t('tv.create') }}
        </button>
        <form v-if="createOpen" class="mm-panel tw:grid tw:gap-4 tw:p-4" @submit.prevent="create">
          <label class="tw:grid tw:gap-1"
            >{{ t('tv.name') }}<input v-model="name" class="mm-input" required maxlength="120"
          /></label>
          <div class="tw:flex tw:flex-wrap tw:gap-2">
            <button
              v-for="mode in ['INVITATION', 'OPEN'] as const"
              :key="mode"
              type="button"
              :aria-pressed="admission === mode"
              class="mm-button"
              :class="{ 'mm-button-primary': admission === mode }"
              @click="admission = mode"
            >
              {{ t('tv.' + mode) }}
            </button>
          </div>
          <button class="mm-button mm-button-primary tw:justify-self-start" :disabled="busy">
            {{ t('tv.create') }}
          </button>
        </form>
        <section v-if="invites.length" class="mm-panel tw:grid tw:gap-3 tw:p-5">
          <h2>{{ t('tv.invitations') }}</h2>
          <div
            v-for="invite in invites"
            :key="invite.invitation_id"
            class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3"
          >
            <span>{{ invite.collection_name }}</span
            ><button class="mm-button" :disabled="busy" @click="accept(invite)">
              {{ t('tv.accept') }}
            </button>
          </div>
        </section>
        <div class="tw:grid tw:grid-cols-1 tw:gap-3 tw:sm:grid-cols-2 tw:lg:grid-cols-3">
          <NuxtLink
            v-for="c in collections"
            :key="c.collection_id"
            :to="base + '/' + c.collection_id"
            class="mm-panel tw:grid tw:gap-3 tw:p-5 tw:transition-colors tw:hover:border-sky-500/40"
          >
            <div class="tw:flex tw:items-center tw:gap-3">
              <span
                class="tw:grid tw:h-11 tw:w-11 tw:place-items-center tw:rounded-xl tw:bg-sky-500/15 tw:text-sky-500"
                ><BaseIcon name="grid" /></span
              ><strong>{{ c.name }}</strong>
            </div>
            <span class="mm-muted"
              >{{ t('tv.private') }} · {{ t('tv.' + c.admission) }} · {{ c.member_count }}
              {{ t('tv.members') }}</span
            >
          </NuxtLink>
        </div>
        <section v-if="!collections.length" class="mm-panel tw:p-8 tw:text-center">
          <p>{{ t('tv.empty') }}</p>
        </section>
        <button v-if="cursor" class="mm-button tw:self-center" :disabled="busy" @click="more">
          {{ t('tv.more') }}
        </button>
      </template>
      <section v-if="mayJoin && !loading && !error" class="mm-panel tw:grid tw:gap-3 tw:p-5">
        <p>{{ t('tv.joinHint') }}</p>
        <button
          class="mm-button mm-button-primary tw:justify-self-start"
          :disabled="busy"
          @click="join"
        >
          {{ t('tv.join') }}
        </button>
      </section>
      <template v-if="collection && !loading && !error && !entryId">
        <div class="tw:flex tw:flex-wrap tw:gap-2">
          <button v-if="has('ADD_ENTRY')" class="mm-button mm-button-primary" @click="toggleSearch">
            {{ t('tv.add') }}</button
          ><button
            v-if="collection.owned || has('INVITE_MEMBER')"
            class="mm-button"
            @click="loadSettings"
          >
            {{ t('tv.settings') }}
          </button>
        </div>
        <section v-if="settings" class="mm-panel mm-glass-panel tw:grid tw:gap-5 tw:p-5">
          <form
            v-if="collection.admission === 'INVITATION' && has('INVITE_MEMBER')"
            class="tw:grid tw:gap-2"
            @submit.prevent="sendInvite"
          >
            <label
              >{{ t('tv.email')
              }}<input
                v-model="email"
                type="email"
                maxlength="100"
                required
                class="mm-input tw:mt-1" /></label
            ><button class="mm-button tw:justify-self-start" :disabled="busy">
              {{ t('tv.invite') }}
            </button>
          </form>
          <div v-if="collection.owned" class="tw:grid tw:gap-3">
            <h2>{{ t('tv.admission') }}</h2>
            <p class="mm-muted">{{ t('tv.admissionHint') }}</p>
            <div class="tw:flex tw:flex-wrap tw:gap-2">
              <button
                v-for="mode in ['INVITATION', 'OPEN'] as const"
                :key="mode"
                :aria-pressed="admission === mode"
                class="mm-button"
                :class="{ 'mm-button-primary': admission === mode }"
                @click="admission = mode"
              >
                {{ t('tv.' + mode) }}</button
              ><button
                class="mm-button"
                :disabled="busy || admission === collection.admission"
                @click="changeAdmission"
              >
                {{ t('tv.save') }}
              </button>
            </div>
            <h2>{{ t('tv.members') }}</h2>
            <div
              v-for="m in members"
              :key="m.membership_id"
              class="tw:grid tw:gap-2 tw:rounded-xl tw:bg-sky-500/5 tw:p-3"
            >
              <strong
                ><AccountAvatar
                  class="mm-inline-avatar"
                  :name="m.display_name"
                  :avatar-url="m.avatar_url"
                />
                {{ m.display_name }}
                <AccountIdentityBadges :badge="m.progression_badge" />
                <span v-if="m.owned" class="mm-muted">· {{ t('tv.owner') }}</span></strong
              >
              <div class="tw:flex tw:flex-wrap tw:gap-2">
                <button
                  v-for="g in tvCapabilities"
                  :key="g"
                  class="mm-button"
                  :class="{ 'mm-button-primary': m.capabilities.includes(g) || m.owned }"
                  :aria-pressed="m.capabilities.includes(g) || m.owned"
                  :disabled="m.owned || busy"
                  @click="toggleGrant(m, g)"
                >
                  {{ t('tv.grants.' + g) }}
                </button>
              </div>
              <button
                v-if="!m.owned"
                class="mm-button tw:justify-self-start"
                :disabled="busy"
                @click="saveGrants(m)"
              >
                {{ t('tv.save') }}
              </button>
            </div>
          </div>
        </section>
        <section
          v-if="searchOpen && has('ADD_ENTRY')"
          class="mm-panel mm-glass-panel tw:grid tw:gap-4 tw:p-5"
        >
          <form
            class="mm-browse-toolbar tw:flex tw:min-w-0 tw:items-end tw:gap-2"
            @submit.prevent="submitSearch"
          >
            <BaseToolbarSearch
              id="tv-catalog-search"
              class="tw:min-w-0 tw:flex-1"
              :label="t('tv.search')"
              :has-value="!!query"
              :clear-label="t('catalog.clearSearch')"
              :submit-label="t('tv.search')"
              @clear="clearSearch"
            >
              <input
                id="tv-catalog-search"
                v-model="query"
                type="search"
                maxlength="100"
                autocomplete="off"
                class="mm-toolbar-search-input"
                @input="!query.trim() && clearSearch()"
              />
            </BaseToolbarSearch>
          </form>
          <BaseSkeleton v-if="searchBusy" shape="block" height="6rem" />
          <div v-else-if="searchError" role="alert">
            <p>{{ t('tv.error') }}</p>
            <button class="mm-button" type="button" @click="retrySearch">
              {{ t('tv.retry') }}
            </button>
          </div>
          <p v-else-if="searched && !searchResults.length" class="mm-muted">
            {{ t('tv.noSeries') }}
          </p>
          <div class="mm-film-grid" :class="{ 'mm-compact': density === 'compact' }">
            <TvPosterCard
              v-for="s in searchResults"
              :key="s.tmdb_id"
              :series="s"
              :busy="busy"
              :can-add="has('ADD_ENTRY')"
              @add="add(s)"
            />
          </div>
          <div v-if="searchTotal > 1" class="tw:flex tw:items-center tw:justify-between tw:gap-2">
            <button
              class="mm-button"
              type="button"
              :disabled="searchBusy || searchPage <= 1"
              @click="search(searchPage - 1, false)"
              :aria-label="t('catalog.movie.previousPage')"
            >
              ←
            </button>
            <span>{{ searchPage }} / {{ searchTotal }}</span>
            <button
              class="mm-button"
              type="button"
              :disabled="searchBusy || searchPage >= searchTotal"
              @click="search(searchPage + 1, false)"
              :aria-label="t('catalog.movie.nextPage')"
            >
              →
            </button>
          </div>
        </section>
        <div class="mm-density-heading">
          <h2>{{ t('tv.title') }}</h2>
          <FilmCardDensityToggle v-model="density" />
        </div>
        <div class="mm-film-grid" :class="{ 'mm-compact': density === 'compact' }">
          <TvPosterCard
            v-for="s in entries"
            :key="s.entry_id"
            :series="s"
            :to="base + '/' + collectionId + '/' + s.entry_id"
          />
        </div>
        <p v-if="!entries.length" class="mm-panel tw:p-8 tw:text-center">{{ t('tv.noSeries') }}</p>
        <button v-if="cursor" class="mm-button tw:self-center" :disabled="busy" @click="more">
          {{ t('tv.more') }}
        </button>
      </template>
      <template v-if="collection && !loading && !error && entryId">
        <section class="mm-panel mm-glass-panel tw:grid tw:gap-3 tw:p-4">
          <h2>{{ t('tv.seriesRating') }}</h2>
          <button
            type="button"
            class="mm-button tw:justify-self-start"
            :aria-pressed="ratingScope?.kind === 'series'"
            :class="{ 'mm-button-primary': ratingScope?.kind === 'series' }"
            @click="openRatingScope({ kind: 'series' })"
          >
            {{ t('tv.rateSeries') }}
          </button>
        </section>
        <section class="mm-panel mm-glass-panel tw:grid tw:gap-3 tw:p-4">
          <h2>{{ t('tv.seasons') }}</h2>
          <div
            v-for="s in seasons"
            :key="s.season_id"
            class="tw:flex tw:flex-wrap tw:items-center tw:gap-2"
          >
            <button
              class="mm-button tw:flex-1 tw:justify-start"
              :class="{ 'mm-button-primary': selectedSeason === s.season_id }"
              :aria-pressed="selectedSeason === s.season_id"
              @click="chooseSeason(s)"
            >
              {{ seasonLabel(s) }}
            </button>
            <button v-if="has('ADD_ENTRY')" class="mm-button" :disabled="busy" @click="sync(s)">
              {{ t('tv.sync') }}
            </button>
          </div>
        </section>
        <section v-if="selectedSeason" class="mm-panel mm-glass-panel tw:grid tw:gap-3 tw:p-4">
          <div class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
            <h2>{{ t('tv.episodes') }} · {{ selectedSeasonLabel }}</h2>
            <button
              type="button"
              class="mm-button"
              :aria-pressed="
                ratingScope?.kind === 'season' && ratingScope.seasonId === selectedSeason
              "
              :class="{
                'mm-button-primary':
                  ratingScope?.kind === 'season' && ratingScope.seasonId === selectedSeason,
              }"
              @click="openRatingScope({ kind: 'season', seasonId: selectedSeason })"
            >
              {{ t('tv.rateSeason') }}
            </button>
          </div>
          <p v-if="!episodes.length" class="mm-muted">{{ t('tv.noEpisodes') }}</p>
          <button
            v-for="e in episodes"
            :key="e.episode_id"
            class="mm-button tw:justify-between"
            :aria-pressed="selectedEpisode?.episode_id === e.episode_id"
            @click="chooseEpisode(e.episode_id)"
          >
            <span>{{ t('tv.episode') }} {{ e.episode_number }}</span
            ><span v-if="e.own_score !== null">{{ t('tv.ownScore') }}: {{ e.own_score }}</span>
          </button>
        </section>
        <TvScopeRating
          v-if="ratingScope"
          :key="ratingScope.kind === 'series' ? 'series' : ratingScope.seasonId"
          :collection-id="collectionId"
          :entry-id="entryId"
          :scope="ratingScope"
          :title="
            ratingScope.kind === 'series'
              ? t('tv.seriesRating')
              : t('tv.seasonRating', { season: selectedSeasonLabel })
          "
          :can-rate="has('RATE_OWN')"
        />
        <section v-if="selectedEpisode" class="mm-panel mm-glass-panel tw:grid tw:gap-4 tw:p-5">
          <h2>{{ t('tv.episode') }} {{ selectedEpisode.episode_number }}</h2>
          <div v-if="has('RATE_OWN')" class="tw:grid tw:gap-2">
            <span>{{ t('tv.ownScore') }} <SelfIdentityBadges :show-name="true" /></span>
            <MediaScorePicker v-model="ownScore" :label="t('tv.ownScore')" :disabled="busy" />
            <RatingCommentField
              v-if="selectedEpisode.own_comment !== undefined"
              v-model="commentDraft"
              :disabled="busy"
            />
            <p v-if="commentError" role="alert">{{ t('rankingOwnRating.invalidComment') }}</p>
            <button
              class="mm-button mm-button-primary tw:justify-self-start"
              :disabled="busy || ownScore === null"
              @click="updateOwn"
            >
              {{ t('tv.save') }}
            </button>
          </div>
          <p
            v-if="!has('RATE_OWN') && selectedEpisode.own_comment"
            class="tw:whitespace-pre-wrap tw:break-words"
          >
            {{ selectedEpisode.own_comment }}
          </p>
          <template v-if="selectedEpisode.revealed"
            ><strong>{{ t('tv.average') }}: {{ selectedEpisode.average_rating ?? '–' }}</strong>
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
            </div></template
          >
          <template v-else
            ><p class="mm-muted">{{ t('tv.hidden') }}</p>
            <button
              v-if="selectedEpisode.can_reveal"
              class="mm-button tw:justify-self-start"
              :disabled="busy"
              @click="reveal"
            >
              {{ t('tv.reveal') }}
            </button></template
          >
        </section>
      </template>
      <BaseConfirmDialog ref="confirm" @ok="confirmed" @cancel="confirmation = undefined" />
    </div>
  </BaseContainerMain>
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
