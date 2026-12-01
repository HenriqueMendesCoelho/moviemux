import {
  isRecommendationId,
  isRecommendationLimit,
  readRecommendationRecipient,
  readRecommendationRecipients,
  type RecommendationIdentity,
  type RecommendationRecipient,
  type RecommendationPage,
} from '../recommendations/contract';

export type FriendshipView = 'FRIENDS' | 'INCOMING' | 'OUTGOING' | 'BLOCKED';
export type FriendshipAction = 'accept' | 'decline' | 'remove' | 'block' | 'unblock';
export type FriendshipIdentity = RecommendationIdentity;
export type FriendshipCandidate = RecommendationRecipient;
export interface FriendshipItem extends FriendshipIdentity {
  friendship_id: string;
  created_at: string;
}
export type FriendshipPage<T> = RecommendationPage<T>;
export interface FriendshipRequestReceipt {
  friendship_id: string;
}
export const FRIENDSHIP_DEFAULT_LIMIT = 20;
export const FRIENDSHIP_MAX_LIMIT = 50;
export const isFriendshipId = isRecommendationId;
export const isFriendshipLimit = isRecommendationLimit;
export function isFriendshipView(value: unknown): value is FriendshipView {
  return value === 'FRIENDS' || value === 'INCOMING' || value === 'OUTGOING' || value === 'BLOCKED';
}
export function isFriendshipAction(value: unknown): value is FriendshipAction {
  return (
    value === 'accept' ||
    value === 'decline' ||
    value === 'remove' ||
    value === 'block' ||
    value === 'unblock'
  );
}
function record(value: unknown, keys: string[]): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const data = value as Record<string, unknown>;
  if (Object.keys(data).length === keys.length && keys.every((key) => Object.hasOwn(data, key)))
    return data;
}
function timestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
export function readFriendshipItem(value: unknown): FriendshipItem | undefined {
  const data = record(value, [
    'friendship_id',
    'display_name',
    'avatar_url',
    'progression_badge',
    'created_at',
  ]);
  if (!data || !isFriendshipId(data.friendship_id) || !timestamp(data.created_at)) return;
  // The accepted candidate and recommendation identity share this exact minimal
  // projection, but the wire identifiers are never treated as account IDs.
  const identity = readRecommendationRecipient({
    recipient_id: data.friendship_id,
    display_name: data.display_name,
    avatar_url: data.avatar_url,
    progression_badge: data.progression_badge,
  });
  if (!identity) return;
  return {
    friendship_id: data.friendship_id,
    display_name: identity.display_name,
    avatar_url: null,
    progression_badge: identity.progression_badge,
    created_at: data.created_at,
  };
}
export function readFriendshipCandidates(
  value: unknown,
  limit = FRIENDSHIP_DEFAULT_LIMIT,
  after?: string,
): FriendshipPage<FriendshipCandidate> | undefined {
  return readRecommendationRecipients(value, limit, after);
}
export function readFriendshipPage(
  value: unknown,
  limit = FRIENDSHIP_DEFAULT_LIMIT,
  after?: string,
): FriendshipPage<FriendshipItem> | undefined {
  const page = record(value, ['items', 'next_cursor']);
  if (
    !page ||
    !isFriendshipLimit(limit) ||
    !Array.isArray(page.items) ||
    page.items.length > limit ||
    (page.next_cursor !== null && !isFriendshipId(page.next_cursor))
  )
    return;
  const items: FriendshipItem[] = [],
    seen = new Set<string>();
  for (const v of page.items) {
    const item = readFriendshipItem(v);
    if (!item || seen.has(item.friendship_id) || item.friendship_id === after) return;
    seen.add(item.friendship_id);
    items.push(item);
  }
  if (
    page.next_cursor !== null &&
    (!items.length || items[items.length - 1]!.friendship_id !== page.next_cursor)
  )
    return;
  return { items, next_cursor: page.next_cursor };
}
export function readFriendshipRequest(value: unknown): { recipient_id: string } | undefined {
  const data = record(value, ['recipient_id']);
  if (data && isFriendshipId(data.recipient_id)) return { recipient_id: data.recipient_id };
}
export function readFriendshipReceipt(value: unknown): FriendshipRequestReceipt | undefined {
  const data = record(value, ['friendship_id']);
  if (data && isFriendshipId(data.friendship_id)) return { friendship_id: data.friendship_id };
}
