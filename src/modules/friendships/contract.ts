import { avatarProjection } from '../profile/avatar/contract';
import { readBadgeProjection } from '../progression/utils/badgeProjection';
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
    avatar_url: identity.avatar_url,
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

export interface FriendshipUsernameState {
  username: string | null;
  can_change_at: string | null;
}
export interface FriendshipUsernameResult extends FriendshipIdentity {
  username: string;
}
const usernamePattern = /^[a-z0-9][a-z0-9_.]{1,28}[a-z0-9]$/;
export function normalizeFriendshipUsername(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const input = value.trim().replace(/^@/, '');
  // Reject non-ASCII before folding, rather than allowing Unicode aliases.
  if (!/^[A-Za-z0-9][A-Za-z0-9_.]{1,28}[A-Za-z0-9]$/.test(input)) return;
  const username = input.toLowerCase();
  if (usernamePattern.test(username)) return username;
}
export function readFriendshipUsernameRequest(value: unknown): { username: string } | undefined {
  const data = record(value, ['username']);
  const username = normalizeFriendshipUsername(data?.username);
  if (username !== undefined) return { username };
}
export function readFriendshipUsernameState(value: unknown): FriendshipUsernameState | undefined {
  const data = record(value, ['username', 'can_change_at']);
  if (
    !data ||
    (data.username !== null &&
      (typeof data.username !== 'string' || !usernamePattern.test(data.username))) ||
    (data.can_change_at !== null && !timestamp(data.can_change_at)) ||
    (data.username === null) !== (data.can_change_at === null)
  )
    return;
  return { username: data.username, can_change_at: data.can_change_at };
}
export function readFriendshipUsernameResult(value: unknown): FriendshipUsernameResult | undefined {
  const data = record(value, ['username', 'display_name', 'avatar_url', 'progression_badge']);
  if (
    !data ||
    typeof data.username !== 'string' ||
    !usernamePattern.test(data.username) ||
    typeof data.display_name !== 'string' ||
    !data.display_name.trim() ||
    Array.from(data.display_name).length > 160 ||
    /[@\p{Cc}\p{Cs}]/u.test(data.display_name)
  )
    return;
  const badge =
    data.progression_badge === null ? null : readBadgeProjection(data.progression_badge);
  const avatar = avatarProjection(data.avatar_url);
  if (badge === undefined || avatar === undefined) return;
  return {
    username: data.username,
    display_name: data.display_name,
    avatar_url: avatar,
    progression_badge: badge,
  };
}
