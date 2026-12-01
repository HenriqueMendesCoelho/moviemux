import { avatarProjection } from '../profile/avatar/contract';
import { readBadgeProjection, type BadgeProjection } from '../progression/utils/badgeProjection';

export type RecommendationDirection = 'INCOMING' | 'OUTGOING';
export type RecommendationMediaType = 'MOVIE' | 'TV';
export interface RecommendationIdentity {
  display_name: string;
  avatar_url: string | null;
  progression_badge: BadgeProjection | null;
}
export interface RecommendationRecipient extends RecommendationIdentity {
  recipient_id: string;
}
export interface RecommendationItem {
  recommendation_id: string;
  direction: RecommendationDirection;
  counterpart: RecommendationIdentity;
  media_type: RecommendationMediaType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  message: string | null;
  created_at: string;
  unread: boolean;
  response: string | null;
  responded_at: string | null;
}
export interface RecommendationDraft {
  recipient_id: string;
  media_type: RecommendationMediaType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  message: string | null;
}
export interface RecommendationPage<T> {
  items: T[];
  next_cursor: string | null;
}

export const RECOMMENDATION_DEFAULT_LIMIT = 20;
export const RECOMMENDATION_MAX_LIMIT = 50;
export const RECOMMENDATION_TEXT_LIMIT = 500;
export const RECOMMENDATION_TITLE_LIMIT = 150;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const isRecommendationId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);
export const isRecommendationDirection = (value: unknown): value is RecommendationDirection =>
  value === 'INCOMING' || value === 'OUTGOING';
export const isRecommendationMediaType = (value: unknown): value is RecommendationMediaType =>
  value === 'MOVIE' || value === 'TV';
export const isRecommendationTmdbId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2147483647;
export const isRecommendationPosterPath = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 160 &&
  /^\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(value);
export const isRecommendationLimit = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= RECOMMENDATION_MAX_LIMIT;

function record(value: unknown, keys: string[]): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const data = value as Record<string, unknown>;
  if (Object.keys(data).length !== keys.length || !keys.every((key) => Object.hasOwn(data, key)))
    return;
  return data;
}
function plain(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    Array.from(value).length <= max &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}
function message(value: unknown, required: boolean): value is string {
  return (
    typeof value === 'string' &&
    (!required || !!value.trim()) &&
    Array.from(value).length <= RECOMMENDATION_TEXT_LIMIT &&
    !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\n\t]/g, ''))
  );
}
function timestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
function identity(value: unknown, recipient: boolean): RecommendationIdentity | undefined {
  const data = record(value, [
    'display_name',
    'avatar_url',
    'progression_badge',
    ...(recipient ? ['recipient_id'] : []),
  ]);
  if (!data || !plain(data.display_name, 160) || data.display_name.includes('@')) return;
  const badge =
    data.progression_badge === null ? null : readBadgeProjection(data.progression_badge);
  const avatar = avatarProjection(data.avatar_url);
  if (badge === undefined || avatar === undefined) return;
  return { display_name: data.display_name, avatar_url: avatar, progression_badge: badge };
}

export function readRecommendationRecipient(value: unknown): RecommendationRecipient | undefined {
  const parsed = identity(value, true);
  const id = (value as { recipient_id?: unknown } | null)?.recipient_id;
  if (!parsed || !isRecommendationId(id)) return;
  return { recipient_id: id, ...parsed };
}
export function readRecommendationDraft(value: unknown): RecommendationDraft | undefined {
  const data = record(value, [
    'recipient_id',
    'media_type',
    'tmdb_id',
    'title',
    'poster_path',
    'message',
  ]);
  if (
    !data ||
    !isRecommendationId(data.recipient_id) ||
    !isRecommendationMediaType(data.media_type) ||
    !isRecommendationTmdbId(data.tmdb_id) ||
    !plain(data.title, RECOMMENDATION_TITLE_LIMIT) ||
    (data.poster_path !== null && !isRecommendationPosterPath(data.poster_path)) ||
    (data.message !== null && !message(data.message, false))
  )
    return;
  return {
    recipient_id: data.recipient_id,
    media_type: data.media_type,
    tmdb_id: data.tmdb_id,
    title: data.title.trim(),
    poster_path: data.poster_path,
    message: data.message === null ? null : data.message.trim() || null,
  };
}
export function readRecommendationResponseDraft(value: unknown): { response: string } | undefined {
  const data = record(value, ['response']);
  if (data && message(data.response, true)) return { response: data.response.trim() };
}
export function readRecommendationItem(value: unknown): RecommendationItem | undefined {
  const data = record(value, [
    'recommendation_id',
    'direction',
    'counterpart',
    'media_type',
    'tmdb_id',
    'title',
    'poster_path',
    'message',
    'created_at',
    'unread',
    'response',
    'responded_at',
  ]);
  if (
    !data ||
    !isRecommendationId(data.recommendation_id) ||
    !isRecommendationDirection(data.direction) ||
    !isRecommendationMediaType(data.media_type) ||
    !isRecommendationTmdbId(data.tmdb_id) ||
    !plain(data.title, RECOMMENDATION_TITLE_LIMIT) ||
    (data.poster_path !== null && !isRecommendationPosterPath(data.poster_path)) ||
    (data.message !== null && !message(data.message, true)) ||
    !timestamp(data.created_at) ||
    typeof data.unread !== 'boolean' ||
    (data.response !== null && !message(data.response, true)) ||
    (data.responded_at !== null && !timestamp(data.responded_at)) ||
    (data.response === null) !== (data.responded_at === null)
  )
    return;
  const counterpart = identity(data.counterpart, false);
  if (!counterpart) return;
  return {
    recommendation_id: data.recommendation_id,
    direction: data.direction,
    counterpart,
    media_type: data.media_type,
    tmdb_id: data.tmdb_id,
    title: data.title,
    poster_path: data.poster_path,
    message: data.message,
    created_at: data.created_at,
    unread: data.unread,
    response: data.response,
    responded_at: data.responded_at,
  };
}
function readPage<T>(
  value: unknown,
  parse: (value: unknown) => T | undefined,
  key: (item: T) => string,
  limit: number,
  after?: string,
): RecommendationPage<T> | undefined {
  const page = record(value, ['items', 'next_cursor']);
  if (
    !page ||
    !isRecommendationLimit(limit) ||
    !Array.isArray(page.items) ||
    page.items.length > limit ||
    (page.next_cursor !== null && !isRecommendationId(page.next_cursor))
  )
    return;
  const items: T[] = [];
  const seen = new Set<string>();
  for (const value of page.items) {
    const item = parse(value);
    if (!item) return;
    const id = key(item);
    if (seen.has(id) || id === after) return;
    seen.add(id);
    items.push(item);
  }
  if (
    page.next_cursor !== null &&
    (!items.length || page.next_cursor !== key(items[items.length - 1]!))
  )
    return;
  return { items, next_cursor: page.next_cursor };
}
export function readRecommendationRecipients(
  value: unknown,
  limit = RECOMMENDATION_DEFAULT_LIMIT,
  after?: string,
) {
  return readPage(value, readRecommendationRecipient, (item) => item.recipient_id, limit, after);
}
export function readRecommendationPage(
  value: unknown,
  direction: RecommendationDirection,
  limit = RECOMMENDATION_DEFAULT_LIMIT,
  after?: string,
) {
  return readPage(
    value,
    (value) => {
      const item = readRecommendationItem(value);
      return item?.direction === direction ? item : undefined;
    },
    (item) => item.recommendation_id,
    limit,
    after,
  );
}
export function readRecommendationUnreadCount(value: unknown): { count: number } | undefined {
  const data = record(value, ['count']);
  if (data && typeof data.count === 'number' && Number.isSafeInteger(data.count) && data.count >= 0)
    return { count: data.count };
}
