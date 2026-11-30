export const milestones = [
  10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
] as const;
export type Milestone = (typeof milestones)[number];
export interface Progression {
  policy_version: 'xp-v1';
  level: number;
  total_xp: string;
  xp_into_level: string;
  xp_to_next_level: string;
  highest_level_badge: Milestone | null;
  legacy_badge: boolean;
  acknowledged_level_badge?: Milestone | null;
  acknowledged_legacy_badge?: boolean;
}
export type Navigation =
  | { action: 'OPEN_COLLECTION'; collection_id: string }
  | { action: 'OPEN_MOVIE_ENTRY'; collection_id: string; entry_id: string }
  | { action: 'OPEN_DISCOVER' | 'OPEN_PROFILE' };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isProgressionId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);
export function navigationForRoute(route: {
  name?: unknown;
  params: Record<string, unknown>;
}): Navigation | undefined {
  if (route.name === 'profile') return { action: 'OPEN_PROFILE' };
  if (route.name === 'movie-discover') return { action: 'OPEN_DISCOVER' };
  // Neutral/public/shared and TV routes never inspect params or token fragments.
  if (route.name !== 'ranking-detail' && route.name !== 'collection-film') return;
  const collection_id = route.params.rankingId;
  if (!isProgressionId(collection_id)) return;
  if (route.name === 'ranking-detail') return { action: 'OPEN_COLLECTION', collection_id };
  const entry_id = route.params.entryId;
  if (isProgressionId(entry_id)) return { action: 'OPEN_MOVIE_ENTRY', collection_id, entry_id };
}
const decimal = /^(0|[1-9][0-9]{0,40})\.[0-9]$/;
function isXp(value: unknown): value is string {
  return typeof value === 'string' && decimal.test(value);
}
export function readProgression(value: unknown): Progression | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const data = value as Record<string, unknown>;
  if (
    ![7, 9].includes(Object.keys(data).length) ||
    data.policy_version !== 'xp-v1' ||
    typeof data.level !== 'number' ||
    !Number.isSafeInteger(data.level) ||
    data.level < 1 ||
    !isXp(data.total_xp) ||
    !isXp(data.xp_into_level) ||
    !isXp(data.xp_to_next_level) ||
    data.xp_to_next_level === '0.0' ||
    typeof data.legacy_badge !== 'boolean'
  )
    return;
  const highest =
    [...milestones].reverse().find((milestone) => milestone <= (data.level as number)) ?? null;
  if (data.highest_level_badge !== highest) return;
  const hasAcknowledgements = Object.keys(data).length === 9;
  if (
    hasAcknowledgements &&
    (!Object.hasOwn(data, 'acknowledged_level_badge') ||
      !Object.hasOwn(data, 'acknowledged_legacy_badge') ||
      (data.acknowledged_level_badge !== null &&
        (!(milestones as readonly unknown[]).includes(data.acknowledged_level_badge) ||
          highest === null ||
          (data.acknowledged_level_badge as number) > highest)) ||
      typeof data.acknowledged_legacy_badge !== 'boolean')
  )
    return;
  return {
    policy_version: 'xp-v1',
    level: data.level,
    total_xp: data.total_xp,
    xp_into_level: data.xp_into_level,
    xp_to_next_level: data.xp_to_next_level,
    highest_level_badge: highest,
    legacy_badge: data.legacy_badge,
    ...(hasAcknowledgements
      ? {
          acknowledged_level_badge: data.acknowledged_level_badge as Milestone | null,
          acknowledged_legacy_badge: data.acknowledged_legacy_badge as boolean,
        }
      : {}),
  };
}
export function readLegacyState(value: unknown): { granted: boolean } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const state = value as Record<string, unknown>;
  if (Object.keys(state).length !== 1 || typeof state.granted !== 'boolean') return;
  return { granted: state.granted };
}
export function progressRatio(progress: Progression): number {
  const into = BigInt(progress.xp_into_level.replace('.', ''));
  const remaining = BigInt(progress.xp_to_next_level.replace('.', ''));
  return Number((into * BigInt(10000)) / (into + remaining)) / 100;
}
export function formatXp(value: string, locale: string): string {
  const [whole, fraction] = value.split('.');
  const formatter = new Intl.NumberFormat(locale);
  const separator =
    new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === 'decimal')
      ?.value ?? '.';
  return formatter.format(BigInt(whole ?? '0')) + (fraction === '0' ? '' : separator + fraction);
}
