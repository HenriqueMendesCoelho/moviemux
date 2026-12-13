import { readBadgeProjection } from '../../progression/utils/badgeProjection';
import { avatarForVisibleName } from '../avatar/visibleProjection';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const idPattern = new RegExp('^' + uuid + '$');
export const movieReviewPathPattern = new RegExp(
  '^/mini-profiles/movie-review/' + Array.from({ length: 4 }, () => uuid).join('/') + '$',
);
export interface MovieReviewReference {
  rankingId: string;
  entryId: string;
  roundId: string;
  publicCode: string;
}
export function movieReviewPath(ref: MovieReviewReference) {
  const ids = [ref.rankingId, ref.entryId, ref.roundId, ref.publicCode];
  if (!ids.every((id) => idPattern.test(id))) return;
  return '/mini-profiles/movie-review/' + ids.join('/');
}
export type MiniProfileReference =
  MovieReviewReference | { kind: 'friend' | 'recommendation'; id: string };
const socialPathPattern = new RegExp('^/mini-profiles/(friend|recommendation)/' + uuid + '$');
export function isMiniProfilePath(path: string) {
  return movieReviewPathPattern.test(path) || socialPathPattern.test(path);
}
export function miniProfilePath(ref: MiniProfileReference) {
  if (!('kind' in ref)) return movieReviewPath(ref);
  const path = '/mini-profiles/' + ref.kind + '/' + ref.id;
  return socialPathPattern.test(path) ? path : undefined;
}

function record(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || !keys.every((key) => Object.hasOwn(row, key)))
    return;
  return row;
}
function boundedText(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    Boolean(value.trim()) &&
    Array.from(value).length <= max &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}
export function readMiniProfile(value: unknown) {
  const row = record(value, [
    'display_name',
    'avatar_url',
    'member_since',
    'level',
    'progress',
    'progression_badge',
    'public_watchlists',
  ]);
  if (
    !row ||
    !boundedText(row.display_name, 100) ||
    row.display_name.includes('@') ||
    (row.avatar_url !== null && !avatarForVisibleName(row.avatar_url, row.display_name)) ||
    typeof row.member_since !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.member_since) ||
    typeof row.level !== 'number' ||
    !Number.isSafeInteger(row.level) ||
    row.level < 0 ||
    typeof row.progress !== 'number' ||
    !Number.isInteger(row.progress) ||
    row.progress < 0 ||
    row.progress > 99 ||
    !Array.isArray(row.public_watchlists) ||
    row.public_watchlists.length > 30
  )
    return;
  const badge = readBadgeProjection(row.progression_badge);
  if (!badge) return;
  const lists: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();
  for (const value of row.public_watchlists) {
    const list = record(value, ['id', 'name']);
    if (
      !list ||
      typeof list.id !== 'string' ||
      !idPattern.test(list.id) ||
      !boundedText(list.name, 30) ||
      seen.has(list.id)
    )
      return;
    seen.add(list.id);
    lists.push({ id: list.id, name: list.name });
  }
  return {
    displayName: row.display_name,
    avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    memberSince: row.member_since,
    level: row.level,
    progress: row.progress,
    badge,
    lists,
  };
}
export type MiniProfile = NonNullable<ReturnType<typeof readMiniProfile>>;
