import { computed, shallowRef, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useUserStore } from '~/core/stores/UserStore';
import { ProgressionService } from '../services/ProgressionService';
import type { Navigation, Progression, Milestone } from './progressionContract';
import type { BadgeProjection } from './badgeProjection';

export const useProgressionStore = defineStore('account-progression', () => {
  const session = useUserStore();
  const data = shallowRef<Progression>();
  const loading = ref(false);
  const error = ref(false);
  const acknowledging = ref(false);
  const dismissedLevel = ref<Milestone | null>(null);
  const dismissedLegacy = ref(false);
  const pendingBadge = computed<BadgeProjection | undefined>(() => {
    const current = data.value;
    if (
      !session.user.isLoged ||
      !current ||
      current.acknowledged_level_badge === undefined ||
      current.acknowledged_legacy_badge === undefined
    )
      return;
    const highest = current.highest_level_badge;
    const acknowledged = Math.max(current.acknowledged_level_badge ?? 0, dismissedLevel.value ?? 0);
    const legacy =
      current.legacy_badge && !current.acknowledged_legacy_badge && !dismissedLegacy.value;
    const level = highest !== null && highest > acknowledged ? highest : null;
    return level || legacy ? { highest_level_badge: level, legacy_badge: legacy } : undefined;
  });
  let request = 0;
  let pendingRead: Promise<void> | undefined;
  let navigationRequest = 0;
  let appliedNavigation = 0;
  function authenticated(generation: string, account: string) {
    return Boolean(
      generation &&
      session.user.generation === generation &&
      session.user.id === account &&
      session.user.isLoged,
    );
  }
  watch(
    () => [session.user.generation, session.user.id, session.user.isLoged],
    () => {
      request++;
      pendingRead = undefined;
      data.value = undefined;
      navigationRequest = 0;
      appliedNavigation = 0;
      loading.value = false;
      error.value = false;
      acknowledging.value = false;
      dismissedLevel.value = null;
      dismissedLegacy.value = false;
    },
    { flush: 'sync' },
  );
  // A durable server acknowledgement never regresses within this account even
  // if an older navigation/GET receipt arrives later.
  function mergeAcknowledgements(current: Progression, previous?: Progression): Progression {
    if (
      current.acknowledged_level_badge === undefined ||
      current.acknowledged_legacy_badge === undefined ||
      previous?.acknowledged_level_badge === undefined ||
      previous.acknowledged_legacy_badge === undefined
    )
      return current;
    const level = Math.max(
      current.acknowledged_level_badge ?? 0,
      previous.acknowledged_level_badge ?? 0,
    );
    return {
      ...current,
      acknowledged_level_badge:
        level && current.highest_level_badge !== null && level <= current.highest_level_badge
          ? (level as Milestone)
          : current.acknowledged_level_badge,
      acknowledged_legacy_badge:
        current.acknowledged_legacy_badge || previous.acknowledged_legacy_badge,
    };
  }
  function load(): Promise<void> {
    const generation = session.user.generation;
    const account = session.user.id;
    if (!authenticated(generation, account)) return Promise.resolve();
    if (pendingRead) return pendingRead;
    const index = ++request;
    loading.value = true;
    error.value = false;
    const task = (async () => {
      try {
        const value = await ProgressionService.get();
        if (authenticated(generation, account) && request === index) {
          const latest = data.value;
          const xp = (progress: Progression) => BigInt(progress.total_xp.replace('.', ''));
          data.value =
            latest && xp(latest) > xp(value)
              ? mergeAcknowledgements(latest, value)
              : mergeAcknowledgements(value, latest);
        }
      } catch {
        if (authenticated(generation, account) && request === index) error.value = true;
      } finally {
        if (authenticated(generation, account) && request === index) loading.value = false;
      }
    })();
    pendingRead = task;
    void task.then(() => {
      if (pendingRead === task) pendingRead = undefined;
    });
    return task;
  }
  function ensure(): Promise<void> {
    return data.value ? Promise.resolve() : load();
  }
  async function refresh() {
    const generation = session.user.generation;
    const account = session.user.id;
    if (pendingRead) await pendingRead;
    if (authenticated(generation, account)) await load();
  }
  async function navigate(action: Navigation) {
    const generation = session.user.generation;
    const account = session.user.id;
    if (!authenticated(generation, account)) return;
    const index = ++navigationRequest;
    try {
      const value = await ProgressionService.navigate(action);
      const incoming = BigInt(value.total_xp.replace('.', ''));
      const current = data.value && BigInt(data.value.total_xp.replace('.', ''));
      if (
        authenticated(generation, account) &&
        (current === undefined ||
          incoming > current ||
          (incoming === current && index >= appliedNavigation))
      ) {
        appliedNavigation = Math.max(index, appliedNavigation);
        // An older GET must not overwrite the result of a completed write.
        request++;
        pendingRead = undefined;
        data.value = mergeAcknowledgements(value, data.value);
        loading.value = false;
        error.value = false;
      }
    } catch {
      // Exploration is non-blocking and never retried. Profile itself can load.
    }
  }
  async function dismissBadge(badge: BadgeProjection) {
    const generation = session.user.generation;
    const account = session.user.id;
    if (acknowledging.value || !authenticated(generation, account) || !data.value) return;
    const current = data.value;
    // Dismiss only artwork genuinely shown and still earned in this account.
    const level =
      badge.highest_level_badge !== null &&
      current.highest_level_badge !== null &&
      badge.highest_level_badge <= current.highest_level_badge &&
      badge.highest_level_badge >
        Math.max(current.acknowledged_level_badge ?? 0, dismissedLevel.value ?? 0)
        ? badge.highest_level_badge
        : null;
    const legacy =
      badge.legacy_badge &&
      current.legacy_badge &&
      !current.acknowledged_legacy_badge &&
      !dismissedLegacy.value;
    if (
      current.acknowledged_level_badge === undefined ||
      current.acknowledged_legacy_badge === undefined ||
      (!level && !legacy)
    )
      return;
    if (level) dismissedLevel.value = level;
    if (legacy) dismissedLegacy.value = true;
    acknowledging.value = true;
    try {
      const receipt = await ProgressionService.acknowledge({
        highest_level_badge: level,
        legacy_badge: legacy,
      });
      if (!authenticated(generation, account)) return;
      if (
        (level && (receipt.acknowledged_level_badge ?? 0) < level) ||
        (legacy && receipt.acknowledged_legacy_badge !== true)
      )
        throw new Error('Unconfirmed badge acknowledgement');
      const latest = data.value;
      if (
        !latest ||
        BigInt(receipt.total_xp.replace('.', '')) > BigInt(latest.total_xp.replace('.', ''))
      ) {
        data.value = mergeAcknowledgements(receipt, latest);
      } else {
        // Keep newer XP/eligibility values, but incorporate confirmed durable ack.
        data.value = mergeAcknowledgements(latest, receipt);
      }
    } catch {
      // No blocking error or replay during this authenticated generation. A
      // future login may offer achievements which the server has not confirmed.
    } finally {
      if (authenticated(generation, account)) acknowledging.value = false;
    }
  }
  return {
    data,
    loading,
    error,
    load,
    ensure,
    refresh,
    navigate,
    pendingBadge,
    acknowledging,
    dismissBadge,
  };
});
