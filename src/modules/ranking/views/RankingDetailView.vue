<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { useRuntimeConfig } from '#imports';
import { useI18n } from 'vue-i18n';
import { useCollectionEntryChanges } from '../composables/useCollectionEntryChanges';
import { useUserStore } from '~/core/stores/UserStore';
import { useCollectionRealtime } from '../composables/useCollectionRealtime';
import BaseContainerMain from '~/core/components/BaseContainerMain.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import RecommendMediaButton from '~/modules/recommendations/components/RecommendMediaButton.vue';
import { isRecommendationTmdbId } from '~/modules/recommendations/contract';
import BaseContextMenu from '~/core/components/BaseContextMenu.vue';
import BaseMovieWatchProviders from '~/core/components/BaseMovieWatchProviders.vue';
import { showError, showSuccess } from '~/core/utils/NotificationUtils';
import CollectionEntryDescription from '../components/CollectionEntryDescription.vue';
import CollectionFilmMetadata from '../components/CollectionFilmMetadata.vue';
import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import BaseMovieCastSection from '~/core/components/BaseMovieCastSection.vue';
import CollectionFilmTrailers from '../components/CollectionFilmTrailers.vue';
import MoviePageSkeleton from '~/modules/movie/components/MoviePageSkeleton.vue';
import library from '../services/CollectionLibraryService';
import type { LibraryDetail } from '../utils/collectionLibraryContract';
import RankingAdmissionSettings from '../components/RankingAdmissionSettings.vue';
import type { AdmissionSettings } from '../services/RankingAdmissionService';
import RankingMemberRoster from '../components/RankingMemberRoster.vue';
import RankingEntryRecovery from '../components/RankingEntryRecovery.vue';
import RankingEntryCard from '../components/RankingEntryCard.vue';
import { rankingIdPattern } from '../services/RankingService';
import RankingInvitationIssuer from '../components/RankingInvitationIssuer.vue';
import RankingCatalogPicker from '../components/RankingCatalogPicker.vue';
import AdministratorManualMovieTab from '~/modules/administrator/components/AdministratorManualMovieTab.vue';
import catalogPickerService, { CatalogPickerError } from '../services/RankingCatalogPickerService';
import FilmRecoveryDialog from '../components/FilmRecoveryDialog.vue';
import { confirmFilmRecovery } from '../utils/filmRecoveryConfirmation';
import type { ImportReceipt } from '../services/RankingTmdbPickerService';
import type { CollectionVisibility } from '../services/RankingVisibilityService';
import RankingVisibilitySettings from '../components/RankingVisibilitySettings.vue';
import CoverEditor from '~/core/media-cover/CoverEditor.vue';
import { coverEnabled } from '~/core/media-cover/contract';
import RankingNameSettings from '../components/RankingNameSettings.vue';
import RankingLeaveButton from '../components/RankingLeaveButton.vue';
import RankingArchiveButton from '../components/RankingArchiveButton.vue';
import RankingIntegrationsSettings from '../components/RankingIntegrationsSettings.vue';
import CollectionDiscordBackfillButton from '../components/CollectionDiscordBackfillButton.vue';
import RankingRepeatedRoundsSettings from '../components/RankingRepeatedRoundsSettings.vue';
import RankingNewRoundForm from '../components/RankingNewRoundForm.vue';
import type { CreatedRound, RoundCreationIntent } from '../services/RankingRepeatedRoundService';
import RankingRoundPanel from '../components/RankingRoundPanel.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { formatRatingMean } from '../utils/formatRatingMean';
import type { RoundScope } from '../services/RankingRoundService';
import catalog, {
  entryTitle,
  type RankingEntry,
  type RankingRound,
  type RatingAggregate,
} from '../services/RankingCatalogService';
const props = defineProps<{
  rankingId: string;
  initialPane?: 'catalog' | 'settings' | 'add';
  entryId?: string;
}>();
const directDetail = ref<LibraryDetail | null>(null);
const descriptionState = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
function updateDescription(description: string | null, canEdit: boolean) {
  if (!directDetail.value || directDetail.value.film.entry_id !== props.entryId) return;
  directDetail.value = {
    ...directDetail.value,
    entry_description: description,
    can_edit_entry_description: canEdit,
  };
}

const showFilmRecovery = ref(false);
const recoveryPanel = ref<HTMLElement>();
async function revealRecovery() {
  showFilmRecovery.value = true;
  await nextTick();
  recoveryPanel.value?.scrollIntoView({ block: 'center', behavior: 'instant' });
}
async function copyFilmLink() {
  try {
    await navigator.clipboard.writeText(
      window.location.origin + `/movies/collections/${props.rankingId}/films/${props.entryId}`,
    );
    showSuccess(() => t('catalog.linkCopied'));
  } catch {
    showError(() => t('catalog.copyFailed'));
  }
}
const manualRecoveryDialog = ref<InstanceType<typeof FilmRecoveryDialog>>();
const lastAddedEntry = ref<string | null>(null);
const lastAddedNew = ref(false);
const manualOpen = ref(false),
  manualLocked = ref(false),
  manualMovie = ref<string | null>(null),
  manualAttaching = ref(false),
  manualUncertain = ref(false);
async function addManualMovie() {
  if (
    !manualMovie.value ||
    manualAttaching.value ||
    manualUncertain.value ||
    !user.isAdmin ||
    !canAdd.value
  )
    return;
  const started = epoch;
  manualAttaching.value = true;
  try {
    const rank = props.rankingId;
    const movie = manualMovie.value;
    const result = await confirmFilmRecovery(
      () => catalogPickerService.add(rank, movie),
      () => manualRecoveryDialog.value?.ask() ?? Promise.resolve(false),
      () => started === epoch && canAdd.value && user.isAdmin && manualMovie.value === movie,
      (recovery) => catalogPickerService.add(rank, movie, undefined, recovery.removal_token),
      movie,
    );
    if (started !== epoch || !result) return;
    refreshAfterImport({ rankingId: props.rankingId, ...result });
    manualMovie.value = null;
    manualOpen.value = false;
  } catch (error) {
    if (started === epoch) {
      if (error instanceof CatalogPickerError && error.code === 'ranking.entry_recovery_expired')
        showError(() => t('rankingEntryRecovery.expired'));
      else manualUncertain.value = true;
    }
  } finally {
    if (started === epoch) manualAttaching.value = false;
  }
}
const { t, locale } = useI18n();
const user = useUserStore();
const collectionEntryChanges = useCollectionEntryChanges();
const progression = useProgressionStore();
const config = useRuntimeConfig();
const pickerEnabled = computed(() => String(config.public.rankingTmdbPickerEnabled) === 'true');
const copyEnabled = computed(() => String(config.public.rankingRatingCopyEnabled) === 'true');
const entries = ref<RankingEntry[]>([]);
const cursor = ref<string | null>(null);
const loading = ref(false);
const error = ref('');
const selected = ref<RankingEntry | null>(null);
const pane = ref<'catalog' | 'settings' | 'add'>(props.initialPane || 'catalog');
const settingsTab = ref<
  'general' | 'members' | 'admission' | 'integrations' | 'recovery' | 'appearance'
>('general');
const filmHeading = ref<HTMLElement>();
const catalogRegion = ref<HTMLElement>();

async function switchPane(next: typeof pane.value) {
  if (pane.value === next && !selected.value) return;
  const started = epoch;
  if (!(await allowInterruption()) || started !== epoch) return;
  const previous = selected.value?.entry_id;
  clearDetail();
  nameState.value = 'idle';
  pane.value = next;
  if (next !== 'settings') coverInteraction.value = 'idle';
  if (next === 'catalog' && previous) {
    await nextTick();
    catalogRegion.value
      ?.querySelector<HTMLElement>(`[data-entry-id="${previous}"] button`)
      ?.focus();
  }
  if (next === 'settings') settingsTab.value = 'general';
}
async function switchSettings(next: typeof settingsTab.value) {
  if (settingsTab.value === next) return;
  if (!(await allowInterruption())) return;
  nameState.value = 'idle';
  settingsTab.value = next;
  if (next !== 'appearance') coverInteraction.value = 'idle';
}

const rounds = ref<RankingRound[]>([]);
const roundCursor = ref<number | null>(null);
const activeRoundId = ref<string | null>(null);
const repeatAllowed = computed(() => directDetail.value?.repeat_rounds_enabled === true);
const activeRound = computed(
  () => rounds.value.find((r) => r.round_id === activeRoundId.value) ?? null,
);
async function chooseRound(id: string) {
  if (activeRoundId.value === id || !rounds.value.some((r) => r.round_id === id)) return;
  const current = selection;
  if (!(await allowInterruption(true)) || current !== selection) return;
  interactions.value.clear();
  activeRoundId.value = id;
}

const detailLoading = ref(false);
const refreshingFilm = ref(false);
const aggregateRefreshing = ref(false);
const refreshBusy = computed(() => detailLoading.value || refreshingFilm.value);
let lastRefreshAt = 0;
const refreshCoalesceMs = 2_000;
const detailError = ref('');
const aggregate = ref<RatingAggregate | null>(null);
const canRate = ref(false);
const approvalAdmission = ref(false);
const admissionState = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
const issuerPending = ref(false);
function admissionUpdated(value: AdmissionSettings) {
  approvalAdmission.value = value.admission === 'APPROVAL';
  if (value.admission === 'INVITATION') resetOpenLink();
  if (value.admission !== 'INVITATION') canInvite.value = false;
}
function visibilityUpdated(value: CollectionVisibility | null) {
  if (value === 'UNLISTED') resetOpenLink();
}
function admissionChanged() {
  canInvite.value = false;
  resetOpenLink();
  void load(false, true);
}
const recoveryGrant = ref('');
const rosterState = ref<'idle' | 'draft' | 'pending'>('idle');
const recoveryState = ref<'idle' | 'draft' | 'pending'>('idle');
const canInvite = ref(false);
const canShareOpenLink = ref(false);
const copyingOpenLink = ref(false);
const openLinkNotice = ref('');
function resetOpenLink() {
  canShareOpenLink.value = false;
  copyingOpenLink.value = false;
  openLinkNotice.value = '';
}
async function copyOpenLink() {
  const id = props.rankingId;
  if (
    !canShareOpenLink.value ||
    !user.user.isLoged ||
    loading.value ||
    copyingOpenLink.value ||
    visibilityState.value !== 'idle' ||
    admissionState.value !== 'idle' ||
    !rankingIdPattern.test(id)
  )
    return;
  const started = epoch;
  copyingOpenLink.value = true;
  openLinkNotice.value = '';
  try {
    const url = new URL(`/movies/collections/${id.toLowerCase()}/join`, window.location.origin);
    await navigator.clipboard.writeText(url.href);
    if (started === epoch && canShareOpenLink.value) openLinkNotice.value = 'openLinkCopied';
  } catch {
    if (started === epoch && canShareOpenLink.value) openLinkNotice.value = 'openLinkCopyError';
  } finally {
    if (started === epoch) copyingOpenLink.value = false;
  }
}
const canAdd = ref(false);
const manageSettings = ref(false);
const canEditCover = ref(false);
const coverInteraction = ref<'idle' | 'draft' | 'pending'>('idle');
const canLeave = ref(false);
const leavePending = ref(false);
const integrationPending = ref(false);
const pickerEpoch = ref(0);
const pickerNotice = ref('');
const pickerInteraction = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
const invitationUnavailable = ref(false);
const rankingName = ref<string | null | undefined>(undefined);
const uncertain = ref(new Set<string>());
type RepeatInteraction = 'idle' | 'draft' | 'pending' | 'uncertain';
const repeatSettings = ref<boolean | null>(null);
const repeatSettingsState = ref<RepeatInteraction>('idle');
const visibilityState = ref<RepeatInteraction>('idle');
const nameState = ref<RepeatInteraction>('idle');
const newRoundState = ref<RepeatInteraction>('idle');
const repeatPolicyRevision = ref(0);
const repeatIntents = ref(new Map<string, RoundCreationIntent>());
const repeatIntent = computed<RoundCreationIntent | null>({
  get: () => (selected.value ? (repeatIntents.value.get(selected.value.entry_id) ?? null) : null),
  set: (intent) => {
    const entry = selected.value?.entry_id;
    if (!entry) return;
    if (intent) repeatIntents.value.set(entry, intent);
    else repeatIntents.value.delete(entry);
  },
});
const hasRepeatRequest = () =>
  repeatSettingsState.value === 'pending' || newRoundState.value === 'pending';
function clearRepeatOwner() {
  repeatSettings.value = null;
  repeatSettingsState.value = 'idle';
  newRoundState.value = 'idle';
  repeatIntents.value.clear();
}
function rememberRepeatSettings(value: boolean | null) {
  repeatSettings.value = value;
}
function confirmedRepeatedRound(result: CreatedRound & { rankingId: string; entryId: string }) {
  if (result.rankingId !== props.rankingId || result.entryId !== selected.value?.entry_id) return;
  if (props.entryId) {
    activeRoundId.value = result.roundId;
    const id = selected.value.entry_id;
    const started = epoch,
      context = selection;
    void library
      .detail(props.rankingId, id)
      .then((detail) => {
        if (started !== epoch || context !== selection || selected.value?.entry_id !== id) return;
        directDetail.value = detail;
        void open(selected.value, false, true);
      })
      .catch(() => {
        if (started === epoch && context === selection && selected.value?.entry_id === id)
          void open(selected.value, false, true);
      });
  } else void open(selected.value, false, true);
}
function lostRepeatOwner(status: number) {
  clearRepeatOwner();
  if (status === 401) {
    invalidateScope();
    error.value = 'sessionExpired';
    return;
  }
  // Ownership may change without revoking READ. Revalidate canonical access on denial.
  invalidateScope();
  void load();
}
function repeatPolicyStale() {
  // A command refusal is not proof of ownership. Hide new commands and re-read.
  if (repeatSettings.value === true) repeatSettings.value = false;
  repeatPolicyRevision.value++;
}
const interactions = ref(new Map<string, 'draft' | 'pending' | 'uncertain'>());
const pollingRevision = ref(0);
let visiblePoll: ReturnType<typeof setInterval> | undefined;
const guardBusy = ref<
  | 'rating'
  | 'picker'
  | 'repeat'
  | 'visibility'
  | 'recovery'
  | 'roster'
  | 'integration'
  | 'description'
  | 'admission'
  | null
>(null);
const dialogKey = ref(0);
const discardDialog = ref<InstanceType<typeof BaseConfirmDialog>>();
let decision: ((allow: boolean) => void) | undefined;
function hasRatingRequest() {
  return [...interactions.value.values()].includes('pending');
}
function settle(allow: boolean) {
  decision?.(
    allow &&
      coverInteraction.value !== 'pending' &&
      rosterState.value !== 'pending' &&
      recoveryState.value === 'idle' &&
      !integrationPending.value &&
      !issuerPending.value &&
      admissionState.value !== 'pending' &&
      descriptionState.value !== 'pending' &&
      !hasRatingRequest() &&
      !hasRepeatRequest() &&
      visibilityState.value !== 'pending' &&
      nameState.value !== 'pending' &&
      pickerInteraction.value !== 'pending',
  );
  decision = undefined;
}
function resetInterruption() {
  admissionState.value = 'idle';
  issuerPending.value = false;
  descriptionState.value = 'idle';
  interactions.value.clear();
  guardBusy.value = null;
  pickerInteraction.value = 'idle';
  pickerEpoch.value++;
  if (decision) {
    settle(false);
    dialogKey.value++;
  }
}
function markInteraction(roundId: string, state: 'idle' | 'draft' | 'pending' | 'uncertain') {
  if (state === 'idle') interactions.value.delete(roundId);
  else if (rounds.value.some((round) => round.round_id === roundId))
    interactions.value.set(roundId, state);
  if (!hasRatingRequest() && guardBusy.value === 'rating') guardBusy.value = null;
}
function markPickerInteraction(state: typeof pickerInteraction.value) {
  pickerInteraction.value = state;
  if (state !== 'pending' && guardBusy.value === 'picker') guardBusy.value = null;
}
watch(
  [repeatSettingsState, newRoundState],
  () => {
    if (!hasRepeatRequest() && guardBusy.value === 'repeat') guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  [visibilityState, nameState],
  ([visibility, name]) => {
    if (visibility !== 'pending' && name !== 'pending' && guardBusy.value === 'visibility')
      guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  recoveryState,
  (state) => {
    if (state !== 'pending' && guardBusy.value === 'recovery') guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  rosterState,
  (state) => {
    if (state !== 'pending' && guardBusy.value === 'roster') guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  integrationPending,
  (pending) => {
    if (!pending && guardBusy.value === 'integration') guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  descriptionState,
  (state) => {
    if (state !== 'pending' && guardBusy.value === 'description') guardBusy.value = null;
  },
  { flush: 'sync' },
);
watch(
  [admissionState, issuerPending],
  ([state, issuer]) => {
    if (state !== 'pending' && !issuer && guardBusy.value === 'admission') guardBusy.value = null;
  },
  { flush: 'sync' },
);
function allowInterruption(entryOnly = false): boolean | Promise<boolean> {
  if (leavePending.value || coverInteraction.value === 'pending') return false;
  if (user.user.isLoged && (admissionState.value === 'pending' || issuerPending.value)) {
    guardBusy.value = 'admission';
    return false;
  }
  if (user.user.isLoged && descriptionState.value === 'pending') {
    guardBusy.value = 'description';
    return false;
  }
  if (user.user.isLoged && integrationPending.value) {
    guardBusy.value = 'integration';
    return false;
  }
  if (user.user.isLoged && rosterState.value === 'pending') {
    guardBusy.value = 'roster';
    return false;
  }
  const rosterEdited = !entryOnly && rosterState.value === 'draft';
  if (user.user.isLoged && recoveryState.value !== 'idle') {
    if (recoveryState.value === 'pending') guardBusy.value = 'recovery';
    return false;
  }
  const pickerState = pickerInteraction.value;
  const states = [
    repeatSettingsState.value,
    newRoundState.value,
    entryOnly ? 'idle' : coverInteraction.value,
    nameState.value,
    admissionState.value,
    entryOnly && visibilityState.value !== 'pending' ? 'idle' : visibilityState.value,
  ];
  const repeatEdited = states.some((state) => state !== 'idle');
  const repeatUncertain = states.includes('uncertain');
  if (
    !user.user.isLoged ||
    (!interactions.value.size &&
      pickerState === 'idle' &&
      !repeatEdited &&
      !rosterEdited &&
      (entryOnly || descriptionState.value === 'idle'))
  )
    return true;
  if (
    hasRatingRequest() ||
    pickerState === 'pending' ||
    hasRepeatRequest() ||
    visibilityState.value === 'pending' ||
    nameState.value === 'pending'
  ) {
    guardBusy.value =
      visibilityState.value === 'pending' || nameState.value === 'pending'
        ? 'visibility'
        : hasRepeatRequest()
          ? 'repeat'
          : pickerState === 'pending'
            ? 'picker'
            : 'rating';
    return false;
  }
  if (decision || !discardDialog.value) return false;
  const pending = new Promise<boolean>((resolve) => {
    decision = resolve;
  });
  const ratingDraft = interactions.value.size > 0;
  const copy =
    admissionState.value !== 'idle'
      ? {
          title: 'rankingRepeatedRounds.leaveTitle',
          message:
            admissionState.value === 'uncertain'
              ? 'rankingRepeatedRounds.leaveUncertain'
              : 'rankingDetail.admissionDiscard',
          ok: 'rankingRepeatedRounds.leave',
          cancel: 'rankingRepeatedRounds.stay',
        }
      : !entryOnly && descriptionState.value !== 'idle'
        ? {
            title: 'rankingRepeatedRounds.leaveTitle',
            message:
              descriptionState.value === 'uncertain'
                ? 'rankingRepeatedRounds.leaveUncertain'
                : 'rankingDetail.entryDescriptionDiscard',
            ok: 'rankingRepeatedRounds.leave',
            cancel: 'rankingRepeatedRounds.stay',
          }
        : [...interactions.value.values()].includes('uncertain')
          ? {
              title: 'rankingRepeatedRounds.leaveTitle',
              message: 'rankingRepeatedRounds.leaveUncertain',
              ok: 'rankingRepeatedRounds.leave',
              cancel: 'rankingRepeatedRounds.stay',
            }
          : repeatEdited && pickerState !== 'uncertain'
            ? {
                title: 'rankingRepeatedRounds.leaveTitle',
                message: repeatUncertain
                  ? 'rankingRepeatedRounds.leaveUncertain'
                  : 'rankingRepeatedRounds.leaveDraft',
                ok: 'rankingRepeatedRounds.leave',
                cancel: 'rankingRepeatedRounds.stay',
              }
            : pickerState === 'uncertain'
              ? {
                  title: 'rankingTmdbPicker.uncertainLeaveTitle',
                  message: ratingDraft
                    ? 'rankingTmdbPicker.uncertainAndRating'
                    : 'rankingTmdbPicker.uncertainLeaveHint',
                  ok: 'rankingTmdbPicker.leaveAnyway',
                  cancel: 'rankingTmdbPicker.stay',
                }
              : pickerState === 'draft'
                ? {
                    title: 'rankingTmdbPicker.discardTitle',
                    message: ratingDraft
                      ? 'rankingTmdbPicker.discardAndRating'
                      : 'rankingTmdbPicker.discardHint',
                    ok: 'rankingTmdbPicker.discard',
                    cancel: 'rankingTmdbPicker.stay',
                  }
                : rosterEdited && !ratingDraft
                  ? {
                      title: 'rankingMemberRoster.discardTitle',
                      message: 'rankingMemberRoster.discardHint',
                      ok: 'rankingRepeatedRounds.leave',
                      cancel: 'rankingRepeatedRounds.stay',
                    }
                  : {
                      title: 'rankingRoundPanel.discardTitle',
                      message: 'rankingRoundPanel.discardHint',
                      ok: 'rankingRoundPanel.discard',
                      cancel: 'rankingRoundPanel.stay',
                    };
  void discardDialog.value.show({
    title: () => t(copy.title),
    message: () => t(copy.message),
    ok: () => t(copy.ok),
    cancel: () => t(copy.cancel),
    persistent: false,
  });
  return pending;
}
onBeforeRouteLeave(() => allowInterruption());
onBeforeRouteUpdate(
  (to, from) =>
    (to.params.rankingId === from.params.rankingId && to.params.entryId === from.params.entryId) ||
    allowInterruption(),
);
let aggregateEpoch = 0;
let epoch = 0,
  selection = 0,
  mounted = false;
let controller: AbortController | undefined, detailController: AbortController | undefined;
let aggregateController: AbortController | undefined;
function message(e: unknown) {
  const status = (e as { response?: { status?: number } })?.response?.status;
  return status === 404 || status === 403
    ? 'unavailable'
    : status === 401
      ? 'sessionExpired'
      : 'loadError';
}
function clearDetail() {
  selection++;
  newRoundState.value = 'idle';
  resetInterruption();
  detailController?.abort();
  aggregateController?.abort();
  aggregateRefreshing.value = false;
  refreshingFilm.value = false;
  lastRefreshAt = 0;
  selected.value = null;
  rounds.value = [];
  activeRoundId.value = null;
  roundCursor.value = null;
  aggregate.value = null;
  aggregateEpoch++;
  detailError.value = '';
  detailLoading.value = false;
}
async function load(more = false, replace = false) {
  if ((loading.value && !replace) || !user.user.isLoged) return;
  const started = epoch;
  const rankingId = props.rankingId;
  const request = new AbortController();
  controller?.abort();
  controller = request;
  loading.value = true;
  error.value = '';
  try {
    const access = await catalog.summary(rankingId, request.signal);
    if (started !== epoch || request.signal.aborted) return;
    canAdd.value =
      access.capabilities.includes('READ') && access.capabilities.includes('ADD_ENTRY');
    recoveryGrant.value = access.capabilities
      .filter((capability) => ['READ', 'REMOVE_ENTRY', 'REMOVE_OWN_ENTRY'].includes(capability))
      .sort()
      .join(':');
    const contextualOnly = Boolean(
      props.entryId || (props.initialPane && props.initialPane !== 'catalog'),
    );
    const page = contextualOnly
      ? { items: [], next_cursor: null }
      : await catalog.entries(
          rankingId,
          more ? cursor.value || undefined : undefined,
          request.signal,
        );
    if (started !== epoch || request.signal.aborted) return;
    rankingName.value = access.name;
    manageSettings.value = access.can_manage_settings === true;
    canEditCover.value =
      coverEnabled(config.public.coverImagesEnabled) &&
      !access.archived &&
      access.capabilities.includes('READ') &&
      (manageSettings.value || access.capabilities.includes('EDIT_COVER'));
    canLeave.value = access.can_leave === true;
    if (
      props.initialPane === 'settings' &&
      !manageSettings.value &&
      (!canEditCover.value || settingsTab.value !== 'appearance')
    )
      settingsTab.value = canEditCover.value ? 'appearance' : 'members';
    approvalAdmission.value = access.admission === 'APPROVAL';
    canRate.value = access.capabilities.includes('RATE_OWN');
    const share =
      access.visibility !== 'UNLISTED' &&
      ((access.can_share_open_link === true && access.admission === 'OPEN') ||
        (access.can_manage_settings === true && access.admission === 'APPROVAL'));
    if (!share) resetOpenLink();
    canShareOpenLink.value = share;
    canInvite.value =
      access.admission === 'INVITATION' &&
      access.capabilities.includes('READ') &&
      access.capabilities.includes('INVITE_MEMBER');
    entries.value = [
      ...new Map(
        [...(more ? entries.value : []), ...page.items].map((e) => [e.entry_id, e]),
      ).values(),
    ];
    cursor.value = more && page.next_cursor === cursor.value ? null : page.next_cursor;
    if (props.entryId && !more && !selected.value) {
      const film = await library.detail(rankingId, props.entryId, request.signal);
      if (started !== epoch || request.signal.aborted) return;
      directDetail.value = film;
      if (manageSettings.value) repeatSettings.value = film.repeat_rounds_enabled;
      await open(film.film);
    }
  } catch (e) {
    if (started === epoch && !request.signal.aborted) {
      canInvite.value = false;
      resetOpenLink();
      error.value = message(e);
      if (error.value === 'unavailable' || error.value === 'sessionExpired') {
        clearRepeatOwner();
        canAdd.value = false;
        canRate.value = false;
        recoveryGrant.value = '';
        rankingName.value = undefined;
        approvalAdmission.value = false;
        entries.value = [];
        cursor.value = null;
        clearDetail();
      }
    }
  } finally {
    if (started === epoch && !request.signal.aborted) loading.value = false;
  }
}
function reset() {
  epoch++;
  manualRecoveryDialog.value?.cancel();
  lastAddedEntry.value = null;
  showFilmRecovery.value = false;
  manualOpen.value = false;
  manualLocked.value = false;
  manualMovie.value = null;
  manualAttaching.value = false;
  manualUncertain.value = false;
  pane.value = props.initialPane || 'catalog';
  settingsTab.value = 'general';
  integrationPending.value = false;
  directDetail.value = null;
  visibilityState.value = 'idle';
  nameState.value = 'idle';
  clearRepeatOwner();
  controller?.abort();
  clearDetail();
  canRate.value = false;
  recoveryGrant.value = '';
  recoveryState.value = 'idle';
  rosterState.value = 'idle';
  canInvite.value = false;
  resetOpenLink();
  canAdd.value = false;
  manageSettings.value = false;
  canEditCover.value = false;
  coverInteraction.value = 'idle';
  canLeave.value = false;
  pickerNotice.value = '';
  invitationUnavailable.value = false;
  rankingName.value = undefined;
  approvalAdmission.value = false;
  uncertain.value.clear();
  entries.value = [];
  cursor.value = null;
  loading.value = false;
  error.value = '';
  if (mounted) void load();
}
watch(
  [() => props.rankingId, () => props.entryId, () => user.user.generation, () => user.user.isLoged],
  reset,
  {
    flush: 'sync',
  },
);
useCollectionRealtime(
  computed(() => (props.entryId && selected.value && directDetail.value ? props.rankingId : null)),
  // Realtime has its own coalescing; do not discard a fresh committed event
  // merely because focus polling just completed. Draft/scope guards still apply.
  () => (mayRefreshFilm() ? refreshFilm(false) : false),
);
function pollVisible() {
  if (
    props.entryId &&
    selected.value &&
    user.user.isLoged &&
    document.visibilityState === 'visible'
  )
    void refreshFilm(true);
}
onMounted(() => {
  mounted = true;
  reset();
  if (props.entryId) {
    visiblePoll = setInterval(pollVisible, 30000);
    window.addEventListener('focus', pollVisible);
    document.addEventListener('visibilitychange', pollVisible);
  }
});
onBeforeUnmount(() => {
  clearInterval(visiblePoll);
  window.removeEventListener('focus', pollVisible);
  document.removeEventListener('visibilitychange', pollVisible);
  mounted = false;
  epoch++;
  controller?.abort();
  clearDetail();
});
async function selectEntry(entry: RankingEntry, retry = false) {
  if (entry.entry_id === selected.value?.entry_id && !retry) return;
  const started = epoch,
    current = selection;
  if (!(await allowInterruption(true)) || started !== epoch || current !== selection) return;
  pane.value = 'catalog';
  const opened = open(entry);
  await nextTick();
  filmHeading.value?.focus();
  await opened;
}
async function open(entry: RankingEntry, more = false, refresh = false) {
  if (more && refreshBusy.value) return;
  if (refresh) {
    detailController?.abort();
    refreshingFilm.value = false;
  }
  if (!more && !refresh) {
    clearDetail();
    selected.value = entry;
  }
  const started = epoch,
    current = selection;
  if (!more) {
    aggregateEpoch++;
    aggregateController?.abort();
    aggregateRefreshing.value = false;
  }
  const aggregateAt = aggregateEpoch;
  const request = new AbortController();
  detailController = request;
  detailLoading.value = true;
  detailError.value = '';
  try {
    const page =
      props.entryId && directDetail.value
        ? repeatAllowed.value
          ? await library.rounds(
              props.rankingId,
              entry.entry_id,
              more ? (roundCursor.value ?? undefined) : undefined,
              request.signal,
            )
          : {
              items: directDetail.value.latest_round ? [directDetail.value.latest_round] : [],
              next_cursor: null,
            }
        : await catalog.rounds(
            props.rankingId,
            entry.entry_id,
            more ? (roundCursor.value ?? undefined) : undefined,
            request.signal,
          );
    if (started !== epoch || current !== selection || request.signal.aborted) return;
    const summary = more
      ? aggregate.value
      : await catalog.aggregate(props.rankingId, entry.entry_id, request.signal);
    if (started !== epoch || current !== selection || request.signal.aborted) return;
    rounds.value = [
      ...new Map(
        [
          ...(more ? rounds.value : []),
          ...page.items.map((round) =>
            more &&
            rounds.value.some(
              (current) => current.round_id === round.round_id && current.revealed === true,
            )
              ? { ...round, revealed: true, can_reveal: false }
              : round,
          ),
        ].map((r) => [r.round_id, r]),
      ).values(),
    ];
    roundCursor.value = more && page.next_cursor === roundCursor.value ? null : page.next_cursor;
    if (
      props.entryId &&
      (!activeRoundId.value || !rounds.value.some((r) => r.round_id === activeRoundId.value))
    )
      activeRoundId.value = rounds.value[0]?.round_id ?? null;
    if (aggregateAt === aggregateEpoch) aggregate.value = summary;
  } catch (e) {
    if (started === epoch && current === selection && !request.signal.aborted) {
      detailError.value = message(e);
      if (detailError.value === 'unavailable' || detailError.value === 'sessionExpired') {
        clearRepeatOwner();
        canInvite.value = false;
        resetOpenLink();
        canAdd.value = false;
        resetInterruption();
        directDetail.value = null;
        rounds.value = [];
        aggregate.value = null;
        aggregateEpoch++;
        roundCursor.value = null;
      }
    }
  } finally {
    if (started === epoch && current === selection && !request.signal.aborted)
      detailLoading.value = false;
  }
}
function invalidateScope() {
  epoch++;
  manualRecoveryDialog.value?.cancel();
  lastAddedEntry.value = null;
  showFilmRecovery.value = false;
  manualOpen.value = false;
  manualLocked.value = false;
  manualMovie.value = null;
  manualAttaching.value = false;
  manualUncertain.value = false;
  pane.value = props.initialPane || 'catalog';
  settingsTab.value = 'general';
  integrationPending.value = false;
  directDetail.value = null;
  visibilityState.value = 'idle';
  nameState.value = 'idle';
  clearRepeatOwner();
  controller?.abort();
  canRate.value = false;
  recoveryGrant.value = '';
  recoveryState.value = 'idle';
  rosterState.value = 'idle';
  canInvite.value = false;
  resetOpenLink();
  canAdd.value = false;
  manageSettings.value = false;
  canEditCover.value = false;
  coverInteraction.value = 'idle';
  canLeave.value = false;
  rankingName.value = undefined;
  approvalAdmission.value = false;
  entries.value = [];
  cursor.value = null;
  loading.value = false;
  clearDetail();
}
async function lostPickerAccess(status: number) {
  invalidateScope();
  pickerNotice.value = status === 409 ? 'archived' : status === 401 ? '' : 'unavailable';
  if (status === 401) error.value = 'sessionExpired';
  else await load();
}
function refreshAfterImport(result: ImportReceipt & { rankingId: string }) {
  if (result.rankingId !== props.rankingId || !canAdd.value || !user.user.isLoged) return;
  pickerNotice.value = '';
  lastAddedEntry.value = result.entryId;
  lastAddedNew.value = result.disposition === 'new';
  collectionEntryChanges.record(result.rankingId, result);
  void progression.refresh();
  cursor.value = null;
  void load(false, true);
}
async function lostInvitationAccess(status: number) {
  invalidateScope();
  invitationUnavailable.value = status !== 401;
  if (status === 401) error.value = 'sessionExpired';
  else await load();
}
async function lostScope(status: number) {
  const previousId = selected.value?.entry_id;
  invalidateScope();
  const started = epoch;
  error.value = status === 401 ? 'sessionExpired' : 'ownUnavailable';
  // Own-rating 404 deliberately conflates absent rating and lost access. Never infer either:
  // revalidate canonical access/entries before offering independent actions again.
  if (status !== 404) return;
  await load();
  if (started !== epoch || error.value) return;
  const current =
    (props.entryId && selected.value?.entry_id === previousId ? selected.value : null) ||
    entries.value.find((entry) => entry.entry_id === previousId);
  if (current) {
    if (!props.entryId) await open(current);
    if (started === epoch && !detailError.value) detailError.value = 'ownUnavailable';
  } else if (started === epoch) error.value = 'ownUnavailable';
}
function lostRoundScope(status: number) {
  invalidateScope();
  error.value = status === 401 ? 'sessionExpired' : 'unavailable';
}
function reconcileRecovery() {
  // A catalog page is not proof of success after an ambiguous write. Clear selection and
  // reload authorization and entries; let the recovery panel separately reload its directory.
  clearDetail();
  void load(false, true);
}
function entryLifecycleChanged(kind: 'remove' | 'restore', entryId: string) {
  if (kind === 'remove')
    entries.value = entries.value.filter((entry) => entry.entry_id !== entryId);
  if (selected.value?.entry_id === entryId) clearDetail();
  if (kind === 'remove' && props.entryId === entryId) {
    void navigateTo('/movies/collections/' + props.rankingId);
    return;
  }
  void load(false, true);
}
function lostProtectedSession() {
  invalidateScope();
  error.value = 'sessionExpired';
}
function roundTransition(scope: RoundScope) {
  if (scope.rankingId !== props.rankingId || scope.entryId !== selected.value?.entry_id) return;
  const matching = rounds.value.find((round) => round.round_id === scope.roundId);
  if (!matching || matching.revealed !== false) return;
  rounds.value = rounds.value.map((round) =>
    round.round_id === scope.roundId ? { ...round, revealed: true, can_reveal: false } : round,
  );
  void refreshAggregate();
}
function roundConcealed(scope: RoundScope, revealed: false | null) {
  if (scope.rankingId !== props.rankingId || scope.entryId !== selected.value?.entry_id) return;
  const matching = rounds.value.find((round) => round.round_id === scope.roundId);
  if (matching?.revealed !== true) return;
  rounds.value = rounds.value.map((round) =>
    round.round_id === scope.roundId ? { ...round, revealed, can_reveal: false } : round,
  );
  // A fresh authoritative concealment is not an ordinary refresh: discard the
  // previously displayed aggregate immediately until the new authorized total.
  aggregate.value = null;
  void refreshAggregate();
}
function markReconcile(roundId: string, required: boolean) {
  if (required) uncertain.value.add(roundId);
  else uncertain.value.delete(roundId);
}
// A focus event and visibilitychange often arrive together, including on an
// interval boundary. Scope and action guards are checked again before commit.
function mayRefreshFilm() {
  return (
    !!props.entryId &&
    !!selected.value &&
    user.user.isLoged &&
    !detailLoading.value &&
    !refreshingFilm.value &&
    !aggregateRefreshing.value &&
    !interactions.value.size &&
    !uncertain.value.size &&
    descriptionState.value === 'idle' &&
    newRoundState.value === 'idle' &&
    recoveryState.value === 'idle'
  );
}
async function refreshFilm(background = false) {
  if (!mayRefreshFilm() || (background && Date.now() - lastRefreshAt < refreshCoalesceMs)) return;
  const started = epoch,
    current = selection,
    aggregateAt = aggregateEpoch;
  const rankingId = props.rankingId,
    entryId = props.entryId!;
  const req = new AbortController();
  detailController?.abort();
  detailController = req;
  lastRefreshAt = Date.now();
  refreshingFilm.value = true;
  const live = () => started === epoch && current === selection && !req.signal.aborted;
  try {
    const film = await library.detail(rankingId, entryId, req.signal);
    if (!live()) return;
    let nextRounds: RankingRound[] = [];
    let nextCursor: number | null = null;
    if (film.repeat_rounds_enabled) {
      // Do not collapse already-open older pages to the newest twenty items on a
      // routine refresh. Read enough authoritative pages to cover the old extent.
      const oldest = rounds.value.at(-1)?.number;
      const maxPages = Math.max(2, Math.ceil(rounds.value.length / 20) + 2);
      let before: number | undefined;
      for (let pageNumber = 0; pageNumber < maxPages; pageNumber++) {
        const page = await library.rounds(rankingId, entryId, before, req.signal);
        if (!live()) return;
        nextRounds.push(...page.items);
        nextCursor = page.next_cursor;
        if (
          nextCursor === null ||
          oldest === undefined ||
          nextCursor <= oldest ||
          (before !== undefined && nextCursor >= before)
        )
          break;
        before = nextCursor;
      }
      // In the unlikely case many rounds were inserted at once, don't discard a
      // still-valid selected page because a bounded snapshot has not reached it.
      if (nextCursor !== null && oldest !== undefined && nextCursor > oldest) return;
    } else if (film.latest_round) nextRounds = [film.latest_round];
    const summary = await catalog.aggregate(rankingId, entryId, req.signal);
    if (!live() || aggregateAt !== aggregateEpoch) return;
    if (
      interactions.value.size ||
      uncertain.value.size ||
      descriptionState.value !== 'idle' ||
      newRoundState.value !== 'idle' ||
      recoveryState.value !== 'idle'
    )
      return;
    // Publish one complete, scoped snapshot rather than toggling loading rows
    // and successively replacing the metadata/round/average regions.
    directDetail.value = film;
    selected.value = film.film;
    rounds.value = [...new Map(nextRounds.map((r) => [r.round_id, r])).values()];
    roundCursor.value = nextCursor;
    if (!activeRoundId.value || !rounds.value.some((r) => r.round_id === activeRoundId.value))
      activeRoundId.value = rounds.value[0]?.round_id ?? null;
    aggregate.value = summary;
    detailError.value = '';
    pollingRevision.value++;
  } catch (e) {
    if (!live()) return;
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404) void lostScope(status);
    else detailError.value = message(e);
  } finally {
    if (live()) {
      refreshingFilm.value = false;
      lastRefreshAt = Date.now();
    }
  }
}
async function refreshAggregate() {
  if (detailError.value === 'ownUnavailable') detailError.value = '';
  if (!selected.value) return;
  const started = ++aggregateEpoch;
  const context = selection;
  const entry = selected.value.entry_id;
  // A scoped aggregate read after a confirmed action must not blank the average
  // while it is pending or be aborted by an unrelated detail polling request.
  aggregateController?.abort();
  const req = new AbortController();
  aggregateController = req;
  aggregateRefreshing.value = true;
  try {
    const result = await catalog.aggregate(props.rankingId, entry, req.signal);
    if (started === aggregateEpoch && context === selection && !req.signal.aborted)
      aggregate.value = result;
  } catch (error) {
    if (started !== aggregateEpoch || context !== selection || req.signal.aborted) return;
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404) lostScope(status);
    else detailError.value = 'loadError';
  } finally {
    if (started === aggregateEpoch && context === selection && !req.signal.aborted)
      aggregateRefreshing.value = false;
  }
}
</script>
<template>
  <BaseContainerMain :class="{ 'mm-scoped-film': entryId }">
    <BaseConfirmDialog
      :key="dialogKey"
      ref="discardDialog"
      @ok="settle(true)"
      @cancel="settle(false)"
    />
    <p v-if="guardBusy" role="status">
      {{
        t(
          guardBusy === 'admission'
            ? 'rankingDetail.admissionBusy'
            : guardBusy === 'description'
              ? 'rankingDetail.entryDescriptionBusy'
              : guardBusy === 'integration'
                ? 'rankingIntegrations.busy'
                : guardBusy === 'roster'
                  ? 'rankingMemberRoster.busy'
                  : guardBusy === 'recovery'
                    ? 'rankingEntryRecovery.busy'
                    : guardBusy === 'visibility'
                      ? 'rankingVisibility.busy'
                      : guardBusy === 'repeat'
                        ? 'rankingRepeatedRounds.busy'
                        : guardBusy === 'picker'
                          ? 'rankingTmdbPicker.busyLeave'
                          : 'rankingRoundPanel.busy',
        )
      }}
    </p>
    <NuxtLink
      v-if="initialPane || entryId"
      :to="`/movies/collections/${rankingId}`"
      class="mm-contextual-back mm-detail-back"
      ><BaseIcon name="chevron-left" />{{ t('rankingDetail.backToFilms') }}</NuxtLink
    >
    <NuxtLink v-else to="/movies/collections" class="mm-contextual-back mm-detail-back"
      ><BaseIcon name="chevron-left" />{{ t('rankingDetail.back') }}</NuxtLink
    >
    <header v-show="!selected && !entryId" class="mm-collection-header">
      <div class="mm-collection-title">
        <span class="mm-eyebrow">{{
          initialPane ? rankingName || t('rankings.unnamed') : t('catalog.collection')
        }}</span>
        <h1 v-if="initialPane === 'settings'">{{ t('rankingDetail.settings') }}</h1>
        <h1 v-else-if="initialPane === 'add'">{{ t('catalog.addMovie') }}</h1>
        <h1 v-else>
          {{
            rankingName === undefined
              ? t('rankingDetail.title')
              : rankingName || t('rankings.unnamed')
          }}
        </h1>
      </div>
      <div class="mm-collection-actions">
        <button
          v-if="!initialPane && canAdd && user.user.isLoged"
          class="mm-button mm-button-primary"
          type="button"
          @click="switchPane('add')"
        >
          <BaseIcon name="plus" /> {{ t('catalog.addMovie') }}
        </button>
        <button
          v-if="!initialPane && rankingName !== undefined && user.user.isLoged"
          type="button"
          class="mm-button"
          @click="switchPane('settings')"
        >
          {{ t('rankingDetail.settings') }}
        </button>
        <button
          v-if="!initialPane && pane !== 'catalog'"
          type="button"
          class="mm-button"
          @click="switchPane('catalog')"
        >
          {{ t('rankingDetail.catalog') }}
        </button>
      </div>
      <div v-show="pane === 'settings'" class="mm-collection-notices">
        <p v-if="approvalAdmission">
          <strong>{{ t('rankings.admission.APPROVAL') }}</strong
          >: {{ t('rankingDetail.admissionApprovalHint') }}
        </p>
        <div
          v-if="
            canShareOpenLink &&
            user.user.isLoged &&
            !loading &&
            visibilityState === 'idle' &&
            admissionState === 'idle'
          "
        >
          <button type="button" class="mm-button" :disabled="copyingOpenLink" @click="copyOpenLink">
            {{ t('rankingDetail.copyOpenLink') }}
          </button>
          <p v-if="openLinkNotice" role="status">{{ t(`rankingDetail.${openLinkNotice}`) }}</p>
        </div>
      </div>
    </header>
    <MoviePageSkeleton v-if="entryId && loading && !selected" />
    <p v-else-if="loading && !entries.length" role="status">{{ t('rankingDetail.loading') }}</p>
    <div v-if="error" role="alert">
      <p>{{ t(`rankingDetail.${error}`) }}</p>
      <button class="mm-button" :disabled="loading" @click="load(Boolean(entries.length))">
        {{ t('rankingDetail.retry') }}
      </button>
    </div>
    <p v-else-if="!entryId && !initialPane && !loading && !entries.length && pane === 'catalog'">
      {{ t('rankingDetail.empty') }}
    </p>
    <div
      class="mm-collection-workspace"
      :class="{ 'mm-settings-workspace': pane === 'settings' && !selected }"
    >
      <div v-show="pane === 'settings' && !selected" class="mm-collection-settings">
        <nav class="mm-settings-tabs" :aria-label="t('rankingDetail.settings')">
          <button
            v-for="tab in !initialPane || manageSettings
              ? ([
                  'general',
                  ...(canEditCover ? (['appearance'] as const) : []),
                  'members',
                  'admission',
                  'integrations',
                  'recovery',
                ] as const)
              : ([
                  'members',
                  ...(canEditCover ? (['appearance'] as const) : []),
                  ...(recoveryGrant.includes('REMOVE_') ? (['recovery'] as const) : []),
                ] as const)"
            :key="tab"
            class="mm-button"
            type="button"
            :aria-pressed="settingsTab === tab"
            :aria-controls="`collection-settings-${tab}`"
            @click="switchSettings(tab)"
          >
            {{ t('rankingDetail.tab_' + tab) }}
          </button>
        </nav>
        <section
          id="collection-settings-members"
          v-show="settingsTab === 'members'"
          class="mm-settings-section"
          :aria-label="t('rankingDetail.tab_members')"
        >
          <div
            v-if="initialPane === 'settings' && !manageSettings && !canInvite && !canLeave"
            class="mm-empty"
          >
            {{ t('rankingDetail.settingsReadOnly') }}
          </div>
          <p v-if="invitationUnavailable" role="alert">
            {{ t('rankingInvitationIssuer.unavailable') }}
          </p>
          <RankingInvitationIssuer
            v-if="
              !entryId &&
              (!initialPane || (pane === 'settings' && settingsTab === 'members')) &&
              canInvite &&
              user.user.isLoged
            "
            class="mm-detail-issuer"
            :ranking-id="rankingId"
            :can-invite="canInvite"
            @access-lost="lostInvitationAccess"
            @pending="issuerPending = $event"
          />
          <RankingMemberRoster
            v-if="
              !entryId &&
              (!initialPane ||
                (pane === 'settings' && settingsTab === 'members' && manageSettings)) &&
              rankingName !== undefined &&
              user.user.isLoged
            "
            :ranking-id="rankingId"
            :block-write="
              recoveryState !== 'idle' ||
              pickerInteraction !== 'idle' ||
              repeatSettingsState !== 'idle' ||
              visibilityState !== 'idle' ||
              newRoundState !== 'idle' ||
              interactions.size > 0
            "
            @interaction="rosterState = $event"
            @session-lost="lostProtectedSession"
          />
          <RankingLeaveButton
            v-if="initialPane === 'settings' && settingsTab === 'members' && canLeave"
            :ranking-id="rankingId"
            :allowed="canLeave"
            @pending="leavePending = $event"
            @scope-lost="lostRepeatOwner"
          />
        </section>
        <section
          v-if="pane === 'settings' && settingsTab === 'appearance' && canEditCover && !entryId"
          id="collection-settings-appearance"
          class="mm-settings-section"
          :aria-label="t('rankingDetail.tab_appearance')"
        >
          <CoverEditor
            kind="collection"
            :resource-id="rankingId"
            @interaction="coverInteraction = $event"
          />
        </section>
        <section
          id="collection-settings-general"
          v-show="settingsTab === 'general'"
          class="mm-settings-section"
          :aria-label="t('rankingDetail.tab_general')"
        >
          <RankingNameSettings
            v-if="
              pane === 'settings' &&
              settingsTab === 'general' &&
              rankingName !== undefined &&
              user.user.isLoged &&
              (!initialPane || manageSettings)
            "
            :ranking-id="rankingId"
            :block-write="
              rosterState !== 'idle' ||
              recoveryState !== 'idle' ||
              hasRepeatRequest() ||
              hasRatingRequest() ||
              descriptionState !== 'idle' ||
              pickerInteraction === 'pending' ||
              visibilityState !== 'idle'
            "
            @saved="rankingName = $event"
            @scope-lost="lostRepeatOwner"
            @interaction="nameState = $event"
          />
          <RankingVisibilitySettings
            v-if="
              !entryId &&
              (!initialPane ||
                (pane === 'settings' && settingsTab === 'general' && manageSettings)) &&
              rankingName !== undefined &&
              user.user.isLoged
            "
            :ranking-id="rankingId"
            :block-write="
              rosterState !== 'idle' ||
              recoveryState !== 'idle' ||
              hasRepeatRequest() ||
              hasRatingRequest() ||
              descriptionState !== 'idle' ||
              pickerInteraction === 'pending'
            "
            @settings="visibilityUpdated"
            @changed="admissionChanged"
            @scope-lost="lostRepeatOwner"
            @interaction="visibilityState = $event"
          />
          <RankingRepeatedRoundsSettings
            v-if="
              !entryId &&
              (!initialPane ||
                (pane === 'settings' && settingsTab === 'general' && manageSettings)) &&
              rankingName !== undefined &&
              user.user.isLoged
            "
            :ranking-id="rankingId"
            :revision="repeatPolicyRevision"
            :block-write="
              rosterState !== 'idle' ||
              recoveryState !== 'idle' ||
              newRoundState !== 'idle' ||
              visibilityState !== 'idle' ||
              hasRatingRequest() ||
              descriptionState !== 'idle' ||
              pickerInteraction === 'pending'
            "
            @settings="rememberRepeatSettings"
            @scope-lost="lostRepeatOwner"
            @interaction="repeatSettingsState = $event"
          />
          <RankingArchiveButton
            v-if="initialPane === 'settings' && settingsTab === 'general' && manageSettings"
            :ranking-id="rankingId"
            :allowed="manageSettings"
            :block-write="
              interactions.size > 0 ||
              nameState !== 'idle' ||
              visibilityState !== 'idle' ||
              repeatSettingsState !== 'idle' ||
              admissionState !== 'idle' ||
              issuerPending
            "
            @pending="leavePending = $event"
          />
        </section>
        <section
          v-if="
            manageSettings &&
            settingsTab === 'admission' &&
            pane === 'settings' &&
            user.user.isLoged
          "
          id="collection-settings-admission"
          class="mm-settings-section"
          :aria-label="t('rankingDetail.tab_admission')"
        >
          <RankingAdmissionSettings
            :ranking-id="rankingId"
            :block-write="
              rosterState !== 'idle' ||
              recoveryState !== 'idle' ||
              visibilityState !== 'idle' ||
              nameState !== 'idle' ||
              repeatSettingsState !== 'idle' ||
              integrationPending ||
              issuerPending ||
              leavePending
            "
            @updated="admissionUpdated"
            @changed="admissionChanged"
            @scope-lost="lostRepeatOwner"
            @interaction="admissionState = $event"
          />
        </section>
        <section
          id="collection-settings-integrations"
          v-show="settingsTab === 'integrations'"
          class="mm-settings-section"
          :aria-label="t('rankingDetail.tab_integrations')"
        >
          <RankingIntegrationsSettings
            v-if="
              !entryId &&
              pane === 'settings' &&
              (!initialPane || manageSettings) &&
              rankingName !== undefined &&
              user.user.isLoged
            "
            :ranking-id="rankingId"
            :active="settingsTab === 'integrations'"
            @pending="integrationPending = $event"
          />
        </section>
      </div>
      <section v-show="pane === 'add' && !selected" class="mm-add-panel">
        <div v-if="lastAddedEntry && initialPane === 'add'" class="mm-add-success" role="status">
          <p>
            {{ t(lastAddedNew ? 'rankingCatalogPicker.added' : 'rankingCatalogPicker.present') }}
          </p>
          <NuxtLink
            class="mm-button mm-button-primary"
            :to="`/movies/collections/${rankingId}/films/${lastAddedEntry}`"
            >{{ t('rankingCatalogPicker.viewFilm') }}</NuxtLink
          >
          <button
            class="mm-button"
            @click="
              lastAddedEntry = null;
              pickerEpoch++;
            "
          >
            {{ t('rankingCatalogPicker.addAnother') }}
          </button>
        </div>
        <h2 v-if="!initialPane">{{ t('catalog.addMovie') }}</h2>
        <p v-if="pickerNotice" role="alert">{{ t(`rankingTmdbPicker.${pickerNotice}`) }}</p>
        <button
          v-if="user.isAdmin && canAdd && initialPane === 'add'"
          type="button"
          class="mm-button"
          :disabled="manualAttaching || manualLocked"
          @click="manualOpen = !manualOpen"
        >
          {{ t('rankingDetail.manualCatalog') }}
        </button>
        <section v-if="manualOpen && user.isAdmin && canAdd" class="mm-manual-catalog">
          <AdministratorManualMovieTab
            :active="manualOpen"
            @created="
              manualMovie = $event;
              manualUncertain = false;
            "
            @locked="manualLocked = $event"
          />
          <p v-if="manualMovie">{{ t('rankingDetail.manualCreated') }}</p>
          <button
            v-if="manualMovie"
            class="mm-button mm-button-primary"
            :disabled="manualAttaching || manualUncertain"
            @click="addManualMovie"
          >
            {{ t('catalog.addMovie') }}
          </button>
          <FilmRecoveryDialog ref="manualRecoveryDialog" />
          <p v-if="manualUncertain" role="alert">{{ t('rankingDetail.manualAttachUncertain') }}</p>
        </section>
        <RankingCatalogPicker
          v-if="!entryId && (!initialPane || pane === 'add') && canAdd && user.user.isLoged"
          :key="pickerEpoch"
          class="mm-detail-picker"
          :ranking-id="rankingId"
          :can-add="canAdd"
          :provider-enabled="pickerEnabled"
          :auto-open="initialPane === 'add'"
          @imported="refreshAfterImport"
          @scope-lost="lostPickerAccess"
          @interaction="markPickerInteraction"
        />
      </section>
      <div class="mm-detail-layout">
        <section
          v-show="!entryId && !initialPane && pane === 'catalog' && !selected"
          ref="catalogRegion"
          :aria-label="t('rankingDetail.catalog')"
          :aria-busy="loading"
        >
          <header class="mm-section-header">
            <h2>{{ t('catalog.allMovies') }}</h2>
          </header>
          <ul class="mm-detail-catalog">
            <li v-for="entry in entries" :key="entry.entry_id" :data-entry-id="entry.entry_id">
              <RankingEntryCard
                :entry="entry"
                :selected="selected?.entry_id === entry.entry_id"
                @select="selectEntry(entry)"
              />
            </li>
          </ul>
          <div v-if="cursor" class="mm-collection-more">
            <button class="mm-button" :disabled="loading" @click="load(true)">
              {{ t('rankingDetail.more') }}
            </button>
          </div>
        </section>
        <section
          v-show="
            (pane === 'settings' && settingsTab === 'recovery') ||
            (pane === 'catalog' && !!selected && (!entryId || showFilmRecovery))
          "
          id="collection-settings-recovery"
          ref="recoveryPanel"
          class="mm-recovery-panel"
          :aria-label="t('rankingDetail.tab_recovery')"
        >
          <RankingEntryRecovery
            v-if="recoveryGrant.includes('REMOVE_') && user.user.isLoged"
            :key="recoveryGrant"
            :ranking-id="rankingId"
            :entry="
              selected && !detailError
                ? {
                    id: selected.entry_id,
                    title: entryTitle(selected, locale, t('rankingDetail.untitled')),
                  }
                : null
            "
            :block-write="
              rosterState !== 'idle' ||
              loading ||
              detailLoading ||
              interactions.size > 0 ||
              pickerInteraction !== 'idle' ||
              repeatSettingsState !== 'idle' ||
              visibilityState !== 'idle' ||
              newRoundState !== 'idle'
            "
            @changed="entryLifecycleChanged"
            @reconcile="reconcileRecovery"
            @session-lost="lostProtectedSession"
            @interaction="recoveryState = $event"
          />
        </section>
        <section
          v-if="selected"
          class="mm-detail-panel"
          :aria-busy="refreshBusy"
          :aria-label="t('rankingDetail.rounds')"
        >
          <button
            v-if="!entryId"
            type="button"
            class="mm-contextual-back mm-back-film"
            @click="switchPane('catalog')"
          >
            <BaseIcon name="chevron-left" />{{ t('rankingDetail.backToFilms') }}
          </button>
          <CollectionFilmMetadata v-if="directDetail" :detail="directDetail">
            <template v-if="user.user.isLoged && isRecommendationTmdbId(selected.tmdb_id)" #actions>
              <RecommendMediaButton
                media-type="MOVIE"
                :tmdb-id="selected.tmdb_id"
                :title="entryTitle(selected, locale, t('rankingDetail.untitled'))"
                :poster="selected.url_image"
              />
            </template>
          </CollectionFilmMetadata>
          <div v-else class="mm-film-heading">
            <div class="mm-film-poster">
              <RankingEntryCard :entry="selected" :selected="false" poster-only />
            </div>
            <div class="mm-film-title">
              <span class="mm-eyebrow">{{ rankingName || t('rankings.unnamed') }}</span>
              <h2 ref="filmHeading" tabindex="-1">
                {{ entryTitle(selected, locale, t('rankingDetail.untitled')) }}
              </h2>
              <div
                v-if="user.user.isLoged && isRecommendationTmdbId(selected.tmdb_id)"
                class="mm-film-fallback-actions"
              >
                <RecommendMediaButton
                  media-type="MOVIE"
                  :tmdb-id="selected.tmdb_id"
                  :title="entryTitle(selected, locale, t('rankingDetail.untitled'))"
                  :poster="selected.url_image"
                />
              </div>
            </div>
          </div>
          <BaseMovieCastSection
            :tmdb-id="directDetail ? directDetail.film.tmdb_id : selected.tmdb_id"
          />
          <CollectionEntryDescription
            v-if="
              entryId &&
              directDetail &&
              (directDetail.entry_description != null ||
                directDetail.can_edit_entry_description === true)
            "
            :key="`${rankingId}:${entryId}:${user.user.generation}`"
            :ranking-id="rankingId"
            :entry-id="entryId"
            :description="directDetail.entry_description ?? null"
            :can-edit="directDetail.can_edit_entry_description === true"
            :block-write="
              detailLoading ||
              Boolean(detailError) ||
              hasRatingRequest() ||
              newRoundState !== 'idle' ||
              hasRepeatRequest() ||
              recoveryState !== 'idle'
            "
            @updated="updateDescription"
            @interaction="descriptionState = $event"
            @scope-lost="lostRoundScope"
          />
          <p v-if="detailLoading" role="status">{{ t('rankingDetail.loading') }}</p>
          <p v-else-if="refreshingFilm" class="mm-sr-only" role="status">
            {{ t('rankingDetail.loading') }}
          </p>
          <div v-if="detailError" role="alert">
            <p>{{ t(`rankingDetail.${detailError}`) }}</p>
            <button
              class="mm-button"
              :disabled="refreshBusy"
              @click="entryId ? refreshFilm() : selectEntry(selected, true)"
            >
              {{ t('rankingDetail.retry') }}
            </button>
          </div>
          <div v-if="entryId" class="mm-film-toolbar">
            <BaseContextMenu
              :label="
                t('catalog.optionsOf', {
                  title: selected && entryTitle(selected, locale, t('rankingDetail.untitled')),
                })
              "
            >
              <button @click="copyFilmLink">{{ t('catalog.copyMovieLink') }}</button>
              <NuxtLink
                v-if="user.isAdmin"
                :to="`/movies/collections/${rankingId}/edit/${entryId}`"
                >{{ t('rankingDetail.globalEdit') }}</NuxtLink
              >
              <button
                v-if="recoveryGrant.includes('REMOVE_')"
                class="mm-danger-action"
                @click="revealRecovery"
              >
                {{ t('rankingEntryRecovery.remove') }}
              </button>
            </BaseContextMenu>
            <CollectionDiscordBackfillButton
              v-if="manageSettings && selected && user.user.isLoged"
              :key="`${rankingId}:${entryId}:${user.user.generation}`"
              :ranking-id="rankingId"
              :entry-id="entryId"
              :disabled="
                refreshBusy ||
                interactions.size > 0 ||
                uncertain.size > 0 ||
                descriptionState !== 'idle' ||
                newRoundState !== 'idle' ||
                recoveryState !== 'idle'
              "
              @pending="integrationPending = $event"
            />
            <button
              type="button"
              class="mm-button"
              :disabled="
                refreshBusy ||
                interactions.size > 0 ||
                uncertain.size > 0 ||
                descriptionState !== 'idle' ||
                newRoundState !== 'idle' ||
                recoveryState !== 'idle'
              "
              @click="refreshFilm()"
            >
              {{ t('library.refresh') }}
            </button>
          </div>
          <div v-if="aggregate" class="mm-film-average mm-glass-panel">
            <p v-if="aggregate.partial">{{ t('rankingDetail.partial') }}</p>
            <p v-if="aggregate.votes === 0n">
              {{ t(aggregate.partial ? 'rankingDetail.unratedPartial' : 'rankingDetail.unrated') }}
            </p>
            <p v-else>
              {{ t(aggregate.partial ? 'rankingDetail.partialMean' : 'rankingDetail.mean') }}:
              <strong>{{ formatRatingMean(aggregate.total, aggregate.votes, locale) }}</strong>
              <small class="mm-detail-exact"
                >{{ t('rankingDetail.exactRatio') }} {{ aggregate.total.toString() }} /
                {{ aggregate.votes.toString() }}</small
              >
            </p>
          </div>
          <p v-if="!detailLoading && !detailError && !rounds.length">
            {{ t('rankingDetail.noRounds') }}
          </p>
          <RankingNewRoundForm
            v-if="!entryId && repeatSettings !== null && !detailError"
            :key="selected.entry_id"
            v-model:intent="repeatIntent"
            :ranking-id="rankingId"
            :entry-id="selected.entry_id"
            :owner-authorized="repeatSettings !== null"
            :repeat-enabled="repeatSettings === true"
            :block-write="
              rosterState !== 'idle' ||
              recoveryState !== 'idle' ||
              repeatSettingsState !== 'idle' ||
              visibilityState !== 'idle' ||
              hasRatingRequest() ||
              descriptionState !== 'idle' ||
              pickerInteraction === 'pending'
            "
            @created="confirmedRepeatedRound"
            @settings="rememberRepeatSettings"
            @policy-stale="repeatPolicyStale"
            @scope-lost="lostRepeatOwner"
            @interaction="newRoundState = $event"
          />
          <div
            v-if="entryId"
            class="mm-film-ratings-layout"
            :class="{ 'mm-with-rounds': repeatAllowed }"
          >
            <aside
              v-if="repeatAllowed"
              class="mm-round-sidebar"
              :aria-label="t('rankingDetail.rounds')"
            >
              <header>
                <h2>{{ t('rankingDetail.rounds') }}</h2>
                <p>
                  {{
                    t('rankingDetail.roundCount', {
                      count: directDetail?.film.round_count ?? rounds.length,
                    })
                  }}
                </p>
              </header>
              <div class="mm-round-list">
                <button
                  v-for="r in rounds"
                  :key="r.round_id"
                  type="button"
                  class="mm-round-choice"
                  :aria-pressed="activeRoundId === r.round_id"
                  @click="chooseRound(r.round_id)"
                >
                  <span class="mm-round-ordinal">{{ r.number }}</span
                  ><span class="mm-round-label"
                    ><strong>{{ t('rankingDetail.round', { number: r.number }) }}</strong
                    ><small v-if="r.description">{{ r.description }}</small>
                    <small
                      >{{ new Date(r.created_at).toLocaleDateString(locale) }} ·
                      {{
                        t(r.revealed ? 'rankingDetail.revealedRound' : 'rankingDetail.hiddenRound')
                      }}</small
                    ></span
                  >
                </button>
              </div>
              <button
                v-if="roundCursor !== null"
                type="button"
                class="mm-button"
                :disabled="refreshBusy"
                @click="open(selected, true)"
              >
                {{ t('rankingDetail.moreRounds') }}
              </button>
              <RankingNewRoundForm
                v-if="repeatSettings === true && !detailError"
                :key="selected.entry_id"
                v-model:intent="repeatIntent"
                :ranking-id="rankingId"
                :entry-id="selected.entry_id"
                :owner-authorized="true"
                :repeat-enabled="true"
                :block-write="
                  rosterState !== 'idle' ||
                  recoveryState !== 'idle' ||
                  repeatSettingsState !== 'idle' ||
                  visibilityState !== 'idle' ||
                  hasRatingRequest() ||
                  descriptionState !== 'idle' ||
                  pickerInteraction === 'pending'
                "
                @created="confirmedRepeatedRound"
                @settings="rememberRepeatSettings"
                @policy-stale="repeatPolicyStale"
                @scope-lost="lostRepeatOwner"
                @interaction="newRoundState = $event"
              />
            </aside>
            <div
              v-for="shownRound in activeRound ? [activeRound] : []"
              :key="shownRound.round_id"
              class="mm-film-review-panel"
            >
              <RankingRoundPanel
                :key="shownRound.round_id"
                :ranking-id="rankingId"
                :entry-id="selected.entry_id"
                :movie-id="selected.movie_id"
                :copy-enabled="copyEnabled"
                :full-film="true"
                :polling-revision="pollingRevision"
                :auto-open="true"
                :hide-round-header="!repeatAllowed"
                :entry-title="entryTitle(selected, locale, t('rankingDetail.untitled'))"
                :round="shownRound"
                :can-rate="canRate"
                :reconcile="uncertain.has(shownRound.round_id)"
                @scope-lost="lostRoundScope"
                @own-scope-lost="lostScope"
                @interaction="markInteraction(shownRound.round_id, $event)"
                @transitioned="roundTransition"
                @concealed="roundConcealed"
                @reconciliation="markReconcile(shownRound.round_id, $event)"
                @confirmed="refreshAggregate"
              />
            </div>
          </div>
          <template v-else>
            <ol class="mm-detail-rounds">
              <li v-for="round in rounds" :key="round.round_id">
                <RankingRoundPanel
                  :ranking-id="rankingId"
                  :entry-id="selected.entry_id"
                  :movie-id="selected.movie_id"
                  :copy-enabled="copyEnabled"
                  :full-film="Boolean(entryId)"
                  :auto-open="Boolean(entryId && directDetail?.film.round_count === 1)"
                  :entry-title="entryTitle(selected, locale, t('rankingDetail.untitled'))"
                  :round="round"
                  :can-rate="canRate"
                  :reconcile="uncertain.has(round.round_id)"
                  @scope-lost="lostRoundScope"
                  @own-scope-lost="lostScope"
                  @interaction="markInteraction(round.round_id, $event)"
                  @transitioned="roundTransition"
                  @concealed="roundConcealed"
                  @reconciliation="markReconcile(round.round_id, $event)"
                  @confirmed="refreshAggregate"
                />
              </li>
            </ol>
            <button
              v-if="roundCursor !== null"
              class="mm-button"
              :disabled="refreshBusy"
              @click="open(selected, true)"
            >
              {{ t('rankingDetail.moreRounds') }}
            </button>
          </template>
          <BaseMovieWatchProviders
            v-if="directDetail?.film.tmdb_id"
            class="mm-film-providers"
            :tmdb-id="directDetail.film.tmdb_id"
          />
          <CollectionFilmTrailers v-if="directDetail" :detail="directDetail" />
        </section>
      </div>
    </div>
  </BaseContainerMain>
</template>
<style scoped>
.mm-film-providers {
  margin-top: 30px;
}
.mm-danger-action {
  color: #fca5a5;
}
.mm-manual-catalog {
  padding: 16px;
  margin: 16px 0;
  border: 1px solid var(--mm-border);
  border-radius: 16px;
}
.mm-add-success {
  padding: 16px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  margin-bottom: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.mm-add-success p {
  flex-basis: 100%;
  margin-top: 0;
}
.mm-film-toolbar {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.mm-film-average {
  border: 1px solid var(--mm-border);
  padding: 18px 20px;
  border-radius: 16px;
  margin: 18px 0;
}
.mm-film-average p {
  margin: 0;
  line-height: 1.5;
}
.mm-film-average strong {
  font-size: 1.65rem;
  color: var(--mm-link);
  padding-inline: 6px;
}

.mm-detail-issuer,
.mm-detail-picker {
  margin-bottom: 20px;
}
.mm-detail-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 28px;
  align-items: start;
}
.mm-detail-catalog,
.mm-detail-rounds {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 12px;
}
.mm-detail-catalog {
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 28px 20px;
}
.mm-collection-more {
  display: flex;
  justify-content: center;
  padding: 24px 0;
}
.mm-collection-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  margin: 12px 0 30px;
  flex-wrap: wrap;
}
.mm-collection-title h1 {
  margin: 6px 0 0;
  font-size: clamp(1.75rem, 4vw, 2.65rem);
}
.mm-collection-actions,
.mm-settings-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.mm-collection-notices {
  flex-basis: 100%;
}
.mm-collection-settings,
.mm-add-panel {
  margin: 0 auto 30px;
  width: min(100%, 56rem);
}
.mm-settings-workspace {
  width: min(100%, 72rem);
  display: grid;
  grid-template-columns: minmax(170px, 210px) minmax(0, 1fr);
  gap: clamp(1rem, 2.5vw, 1.5rem);
  align-items: start;
  min-width: 0;
  margin-bottom: 30px;
}
.mm-settings-workspace .mm-collection-settings,
.mm-settings-workspace .mm-detail-layout {
  display: contents;
}
.mm-settings-workspace .mm-settings-tabs {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  grid-column: 1;
  grid-row: 1;
  position: sticky;
  top: calc(var(--mm-sticky-top, 68px) + 12px);
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius, 18px);
  padding: 7px;
  background: var(--mm-glass, var(--mm-surface));
  box-shadow: var(--mm-shadow-panel, none);
  margin: 0;
  gap: 5px;
  min-width: 0;
}
.mm-settings-workspace .mm-settings-tabs button {
  justify-content: flex-start;
  text-align: start;
  min-height: 44px;
  width: 100%;
  min-width: 0;
  white-space: normal;
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  color: var(--mm-muted);
}
.mm-settings-workspace .mm-settings-tabs button:hover {
  background: var(--mm-tint, var(--mm-raised));
  color: var(--mm-text);
}
.mm-settings-workspace .mm-settings-tabs button[aria-pressed='true'] {
  background: var(--mm-tint, var(--mm-raised));
  color: var(--mm-link);
  border-color: var(--mm-tint-border, var(--mm-border));
}
.mm-settings-workspace .mm-settings-section,
.mm-settings-workspace .mm-recovery-panel {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  margin: 0;
}
.mm-settings-workspace .mm-settings-section {
  gap: 18px;
}
.mm-settings-workspace .mm-settings-section > :deep(section),
.mm-settings-workspace .mm-recovery-panel > :deep(section) {
  background: var(--mm-glass, var(--mm-surface));
  border-radius: var(--mm-radius, 18px);
  box-shadow: var(--mm-shadow-panel, none);
  margin: 0;
  padding: clamp(1rem, 2.5vw, 1.65rem);
}
.mm-settings-workspace .mm-settings-section > :deep(section > h2),
.mm-settings-workspace .mm-recovery-panel > :deep(section > h2) {
  margin: 0 0 0.8rem;
  font-size: clamp(1.15rem, 2vw, 1.4rem);
  letter-spacing: -0.025em;
}
.mm-settings-section {
  display: grid;
  gap: 18px;
  margin-bottom: 22px;
  min-width: 0;
}
@media (max-width: 900px) {
  .mm-settings-workspace {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .mm-settings-workspace .mm-settings-tabs {
    position: static;
    grid-column: 1;
    grid-row: 1;
    flex-direction: row;
    flex-wrap: wrap;
  }
  .mm-settings-workspace .mm-settings-tabs button {
    flex: 1 1 min(100%, 130px);
    width: auto;
    justify-content: center;
    text-align: center;
  }
  .mm-settings-workspace .mm-settings-section,
  .mm-settings-workspace .mm-recovery-panel {
    grid-column: 1;
    grid-row: 2;
  }
}
.mm-recovery-panel {
  order: 2;
}
.mm-detail-panel {
  order: 1;
}
.mm-back-film {
  margin-bottom: 24px;
}
.mm-film-heading {
  display: flex;
  align-items: center;
  gap: clamp(18px, 4vw, 40px);
  margin-bottom: 28px;
}
.mm-film-poster {
  width: clamp(105px, 24vw, 200px);
  flex-shrink: 0;
}
.mm-film-poster :deep(.mm-entry-copy) {
  display: none;
}
.mm-film-title {
  min-width: 0;
}
.mm-film-title h2 {
  margin: 8px 0 0;
  font-size: clamp(1.65rem, 4vw, 3rem);
}
.mm-film-fallback-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.mm-film-fallback-actions :deep(.mm-recommend-media) {
  min-height: 44px;
  max-width: 100%;
  white-space: nowrap;
}
@media (max-width: 600px) {
  .mm-detail-catalog {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px 12px;
  }
  .mm-collection-header {
    align-items: flex-start;
  }
  .mm-collection-actions {
    width: 100%;
  }
  .mm-film-heading {
    align-items: flex-start;
  }
}
.mm-detail-exact {
  color: var(--mm-muted);
}
.mm-scoped-film.mm-container {
  max-width: 70rem;
}
.mm-scoped-film .mm-detail-panel {
  background: transparent;
  border: 0;
  padding: 0;
}
.mm-film-ratings-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  margin-top: 32px;
  align-items: start;
}
.mm-film-ratings-layout.mm-with-rounds {
  grid-template-columns: minmax(0, 1fr) minmax(210px, 270px);
}
.mm-round-sidebar {
  grid-column: 2;
  grid-row: 1;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  padding: 18px;
  position: sticky;
  top: 80px;
  min-width: 0;
}
.mm-round-sidebar header {
  margin-bottom: 14px;
}
.mm-round-sidebar h2 {
  margin: 0;
  font-size: 1.15rem;
}
.mm-round-sidebar header p {
  margin: 4px 0 0;
  color: var(--mm-muted);
  font-size: 0.82rem;
}
.mm-round-list {
  display: grid;
  gap: 8px;
  max-height: 360px;
  overflow: auto;
  margin: 0 0 16px;
}
.mm-round-choice {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px;
  text-align: start;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  background: transparent;
  color: var(--mm-text);
  min-width: 0;
  cursor: pointer;
}
.mm-round-choice:hover {
  background: var(--mm-raised);
}
.mm-round-choice[aria-pressed='true'] {
  border-color: var(--mm-link);
  background: var(--mm-raised);
}
.mm-round-ordinal {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--mm-raised);
  color: var(--mm-link);
  display: grid;
  place-items: center;
  font-weight: 700;
}
.mm-round-label {
  display: grid;
  min-width: 0;
  gap: 4px;
}
.mm-round-label strong {
  font-size: 0.9rem;
}
.mm-round-label small {
  color: var(--mm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-film-review-panel {
  grid-column: 1;
  grid-row: 1;
  min-width: 0;
}
@media (max-width: 850px) {
  .mm-film-ratings-layout.mm-with-rounds {
    grid-template-columns: minmax(0, 1fr);
  }
  .mm-round-sidebar {
    grid-column: 1;
    grid-row: 1;
    position: static;
  }
  .mm-film-review-panel {
    grid-row: 2;
  }
  .mm-round-list {
    display: flex;
    overflow: auto;
    max-height: none;
  }
  .mm-round-choice {
    flex: none;
    min-width: 120px;
  }
  .mm-round-label small {
    max-width: 130px;
  }
}
.mm-detail-panel {
  min-width: 0;
  border: 1px solid var(--mm-border);
  padding: 24px;
  border-radius: 20px;
  background: var(--mm-surface);
  overflow-wrap: anywhere;
}

.mm-detail-rounds li {
  border-top: 1px solid var(--mm-border);
  padding-top: 12px;
}
.mm-detail-description {
  white-space: pre-wrap;
}
.mm-detail-exact {
  display: block;
  margin-top: 6px;
}
.mm-detail-layout section {
  min-width: 0;
}
.mm-detail-panel p {
  line-height: 1.6;
}
@media (max-width: 1000px) {
  .mm-detail-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
