import { milestones, type Milestone } from './progressionContract';

/** Only earned public milestone and independent Legacy, never current XP/level. */
export type BadgeProjection = {
  highest_level_badge: Milestone | null;
  legacy_badge: boolean;
};

export function readBadgeProjection(value: unknown): BadgeProjection | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).length !== 2 ||
    !Object.hasOwn(v, 'highest_level_badge') ||
    !Object.hasOwn(v, 'legacy_badge') ||
    (v.highest_level_badge !== null &&
      !(milestones as readonly unknown[]).includes(v.highest_level_badge)) ||
    typeof v.legacy_badge !== 'boolean'
  )
    return;
  return {
    highest_level_badge: v.highest_level_badge as Milestone | null,
    legacy_badge: v.legacy_badge,
  };
}

/** Redacted/deleted identities must not retain even an otherwise valid badge. */
export function badgeForVisibleName(value: unknown, name: unknown, deleted = false) {
  if (deleted || typeof name !== 'string' || !name.trim() || /[@\p{Cc}\p{Cs}]/u.test(name)) return;
  return readBadgeProjection(value);
}
