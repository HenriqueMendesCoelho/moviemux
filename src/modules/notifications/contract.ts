export const NOTIFICATION_OWNER_HEADER = 'x-moviemux-notification-owner';
export const NOTIFICATION_LIMIT = 20;
export const NOTIFICATION_MAX_LIMIT = 50;
export type NotificationKind =
  | 'COLLECTION_MOVIE_ADDED'
  | 'RECOMMENDATION_RECEIVED'
  | 'FRIENDSHIP_REQUESTED'
  | 'WATCHLIST_MOVIE_ADDED'
  | 'WATCHLIST_FOLLOWED';
export interface NotificationItem {
  notification_id: string;
  kind: NotificationKind;
  created_at: string;
  unread: boolean;
  title: string;
  collection_name: string | null;
  scope_id: string | null;
  target_id: string;
  watchlist_owner_name?: string;
}
export interface NotificationPage {
  items: NotificationItem[];
  next_cursor: string | null;
}

export const isNotificationId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
export const isNotificationLimit = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value > 0 &&
  value <= NOTIFICATION_MAX_LIMIT;
function record(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || !keys.every((key) => Object.hasOwn(row, key)))
    return;
  return row;
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    Array.from(value).length <= max &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}
function timestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
export function readNotificationItem(
  value: unknown,
  includeWatchlistOwner = false,
): NotificationItem | undefined {
  const keys = [
    'notification_id',
    'kind',
    'created_at',
    'unread',
    'title',
    'collection_name',
    'scope_id',
    'target_id',
  ];
  if (includeWatchlistOwner && value && Object.hasOwn(value, 'watchlist_owner_name'))
    keys.push('watchlist_owner_name');
  const row = record(value, keys);
  if (
    !row ||
    !isNotificationId(row.notification_id) ||
    !isNotificationId(row.target_id) ||
    !timestamp(row.created_at) ||
    typeof row.unread !== 'boolean' ||
    !text(row.title, 150)
  )
    return;
  const owner = row.watchlist_owner_name;
  if (
    Object.hasOwn(row, 'watchlist_owner_name') &&
    (row.kind !== 'WATCHLIST_MOVIE_ADDED' || !text(owner, 150))
  )
    return;
  if (row.kind === 'COLLECTION_MOVIE_ADDED') {
    if (
      !isNotificationId(row.scope_id) ||
      (row.collection_name !== null && !text(row.collection_name, 120))
    )
      return;
  } else if (row.kind === 'WATCHLIST_MOVIE_ADDED' || row.kind === 'WATCHLIST_FOLLOWED') {
    if (
      !isNotificationId(row.scope_id) ||
      row.scope_id !== row.target_id ||
      (row.collection_name !== null && !text(row.collection_name, 30))
    )
      return;
  } else if (row.kind === 'RECOMMENDATION_RECEIVED' || row.kind === 'FRIENDSHIP_REQUESTED') {
    if (row.scope_id !== null || row.collection_name !== null) return;
  } else return;
  return {
    notification_id: row.notification_id,
    kind: row.kind,
    created_at: row.created_at,
    unread: row.unread,
    title: row.title,
    collection_name: row.collection_name,
    scope_id: row.scope_id,
    target_id: row.target_id,
    ...(text(owner, 150) ? { watchlist_owner_name: owner } : {}),
  } as NotificationItem;
}
export function readNotificationPage(
  value: unknown,
  limit: number,
  after?: string,
  includeWatchlistOwner = false,
): NotificationPage | undefined {
  const row = record(value, ['items', 'next_cursor']);
  if (!row || !isNotificationLimit(limit) || !Array.isArray(row.items) || row.items.length > limit)
    return;
  const items: NotificationItem[] = [];
  const ids = new Set<string>();
  for (const entry of row.items) {
    const item = readNotificationItem(entry, includeWatchlistOwner);
    if (!item || ids.has(item.notification_id) || item.notification_id === after) return;
    ids.add(item.notification_id);
    items.push(item);
  }
  if (
    row.next_cursor !== null &&
    (!isNotificationId(row.next_cursor) ||
      items.length !== limit ||
      row.next_cursor !== items.at(-1)?.notification_id ||
      row.next_cursor === after)
  )
    return;
  return { items, next_cursor: row.next_cursor as string | null };
}
export function readNotificationCount(value: unknown): { count: number } | undefined {
  const row = record(value, ['count']);
  if (!row || typeof row.count !== 'number' || row.count < 0 || !Number.isSafeInteger(row.count))
    return;
  return { count: row.count };
}

/** The server supplies typed IDs, never an arbitrary URL. */
export function notificationDestination(item: NotificationItem) {
  switch (item.kind) {
    case 'COLLECTION_MOVIE_ADDED':
      return {
        name: 'collection-film',
        params: { rankingId: item.scope_id!, entryId: item.target_id },
      };
    case 'WATCHLIST_FOLLOWED':
    case 'WATCHLIST_MOVIE_ADDED':
      return { name: 'movie-watchlist-id', params: { id: item.target_id } };
    case 'RECOMMENDATION_RECEIVED':
      return {
        name: 'recommendations',
        query: { direction: 'INCOMING', recommendation: item.target_id },
      };
    case 'FRIENDSHIP_REQUESTED':
      return { name: 'friends', query: { view: 'INCOMING' } };
  }
}
