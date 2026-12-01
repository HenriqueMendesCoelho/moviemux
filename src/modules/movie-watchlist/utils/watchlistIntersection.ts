const rankingIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const intersectionId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 2147483647;
export const validIntersectionScope = (collection: string, watchlist: string) =>
  rankingIdPattern.test(collection) && rankingIdPattern.test(watchlist);
export type IntersectionPage = { items: { tmdb_id: number }[]; next_cursor: number | null };
export type IntersectionReceipt = { removed_tmdb_ids: number[]; removed_count: number };
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
export function validIntersectionSelection(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 100 &&
    value.every(intersectionId) &&
    new Set(value).size === value.length
  );
}
export function readIntersectionPage(value: unknown, after = 0, limit = 50): IntersectionPage {
  if (
    !record(value) ||
    !exact(value, ['items', 'next_cursor']) ||
    !Array.isArray(value.items) ||
    value.items.length > limit
  )
    throw new Error('Invalid intersection page');
  let previous = after;
  const items = value.items.map((item: unknown) => {
    if (
      !record(item) ||
      !exact(item, ['tmdb_id']) ||
      !intersectionId(item.tmdb_id) ||
      item.tmdb_id <= previous
    )
      throw new Error('Invalid intersection item');
    previous = item.tmdb_id;
    return { tmdb_id: item.tmdb_id };
  });
  if (
    value.next_cursor !== null &&
    (!intersectionId(value.next_cursor) || !items.length || value.next_cursor !== previous)
  )
    throw new Error('Invalid intersection cursor');
  return { items, next_cursor: value.next_cursor };
}
export function readIntersectionReceipt(value: unknown, ids: number[]): IntersectionReceipt {
  if (
    !record(value) ||
    !exact(value, ['removed_tmdb_ids', 'removed_count']) ||
    !validIntersectionSelection(value.removed_tmdb_ids) ||
    value.removed_count !== ids.length ||
    value.removed_tmdb_ids.length !== ids.length ||
    !ids.every((id) => (value.removed_tmdb_ids as number[]).includes(id))
  )
    throw new Error('Unconfirmed intersection removal');
  return { removed_tmdb_ids: [...value.removed_tmdb_ids], removed_count: ids.length };
}
