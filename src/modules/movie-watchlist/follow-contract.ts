import { avatarProjection } from '../profile/avatar/contract';
export const FOLLOWED_LIMIT = 20;
export type FollowStatus = { following: boolean; muted: boolean };
export type FollowedWatchlist = {
  id: string;
  name: string;
  owner_name: string;
  movie_count: number;
  muted: boolean;
  followed_at: string;
  updated_at: string | null;
};
export type FollowedWatchlistPage = { items: FollowedWatchlist[]; next_cursor: string | null };
export const isWatchlistId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export const isFollowLimit = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 50;
function exactRecord(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || !keys.every((key) => Object.hasOwn(row, key)))
    return;
  return row;
}
export function readFollowStatus(value: unknown): FollowStatus | undefined {
  const row = exactRecord(value, ['following', 'muted']);
  if (!row || typeof row.following !== 'boolean' || typeof row.muted !== 'boolean') return;
  if (!row.following && row.muted) return;
  return { following: row.following, muted: row.muted };
}
const text = (v: unknown, max: number): v is string =>
  typeof v === 'string' &&
  v.trim().length > 0 &&
  Array.from(v).length <= max &&
  !/[\p{Cc}\p{Cs}]/u.test(v);
const timestamp = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(v) &&
  Number.isFinite(Date.parse(v));
export function readFollowedPage(
  value: unknown,
  limit: number,
  after?: string,
): FollowedWatchlistPage | undefined {
  const page = exactRecord(value, ['items', 'next_cursor']);
  if (!page || !isFollowLimit(limit) || !Array.isArray(page.items) || page.items.length > limit)
    return;
  const items: FollowedWatchlist[] = [];
  const ids = new Set<string>();
  for (const item of page.items) {
    const row = exactRecord(item, [
      'id',
      'name',
      'owner_name',
      'movie_count',
      'muted',
      'followed_at',
      'updated_at',
    ]);
    if (
      !row ||
      !isWatchlistId(row.id) ||
      ids.has(row.id) ||
      row.id === after ||
      !text(row.name, 30) ||
      !text(row.owner_name, 160) ||
      typeof row.movie_count !== 'number' ||
      !Number.isSafeInteger(row.movie_count) ||
      row.movie_count < 0 ||
      typeof row.muted !== 'boolean' ||
      !timestamp(row.followed_at) ||
      (row.updated_at !== null && !timestamp(row.updated_at))
    )
      return;
    ids.add(row.id);
    items.push(row as FollowedWatchlist);
  }
  if (
    page.next_cursor !== null &&
    (!isWatchlistId(page.next_cursor) ||
      items.length !== limit ||
      page.next_cursor !== items.at(-1)?.id ||
      page.next_cursor === after)
  )
    return;
  return { items, next_cursor: page.next_cursor as string | null };
}

export type WatchlistFollower = { id: string; name: string; avatar_url: string | null };
export type WatchlistFollowerPage = { items: WatchlistFollower[]; next_cursor: string | null };
export function readFollowerPage(
  value: unknown,
  limit: number,
  after?: string,
): WatchlistFollowerPage | undefined {
  const page = exactRecord(value, ['items', 'next_cursor']);
  if (!page || !isFollowLimit(limit) || !Array.isArray(page.items) || page.items.length > limit)
    return;
  const items: WatchlistFollower[] = [];
  let previous = after;
  for (const item of page.items) {
    const row = exactRecord(item, ['id', 'name', 'avatar_url']);
    if (
      !row ||
      !isWatchlistId(row.id) ||
      (previous !== undefined && row.id <= previous) ||
      !text(row.name, 150)
    )
      return;
    const avatar = avatarProjection(row.avatar_url);
    if (avatar === undefined) return;
    items.push({ id: row.id, name: row.name, avatar_url: avatar });
    previous = row.id;
  }
  if (
    page.next_cursor !== null &&
    (!isWatchlistId(page.next_cursor) ||
      items.length !== limit ||
      page.next_cursor !== items.at(-1)?.id)
  )
    return;
  return { items, next_cursor: page.next_cursor as string | null };
}
