import type { BadgeProjection } from '../progression/utils/badgeProjection';
export const tvUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const tvCapabilities = [
  'READ',
  'RATE_OWN',
  'ADD_ENTRY',
  'INVITE_MEMBER',
  'REVEAL_OWN_ENTRY',
  'REVEAL_ENTRY',
] as const;
export type Capability = (typeof tvCapabilities)[number];
export type Admission = 'OPEN' | 'INVITATION';
export interface Collection {
  collection_id: string;
  name: string;
  visibility: 'PRIVATE';
  admission: Admission;
  owned: boolean;
  capabilities: Capability[];
  member_count: number;
}
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}
export interface Invite {
  invitation_id: string;
  collection_id: string;
  collection_name: string;
  expires_at: string;
}
export interface Member {
  membership_id: string;
  display_name: string;
  progression_badge?: BadgeProjection;
  avatar_url?: string;
  owned: boolean;
  capabilities: Capability[];
}
export interface Series {
  tmdb_id: number;
  name: string;
  original_name: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string | null;
}
export interface Entry extends Series {
  entry_id: string;
  series_id: string;
}
export interface Season {
  season_id: string;
  tmdb_id: number;
  season_number: number;
  episode_count: number | null;
  synced: boolean;
}
export interface Episode {
  episode_id: string;
  episode_number: number;
  air_date: string | null;
  runtime: number | null;
  revealed: boolean;
  own_score: number | null;
}
export interface RatingSummary {
  own_comment?: string | null;
  own_score: number | null;
  revealed: boolean;
  can_reveal: boolean;
  review_count: number | null;
  total_score: number | null;
  average_rating: number | null;
}
export interface EpisodeDetail extends Episode, RatingSummary {}
export interface SeriesRating extends RatingSummary {
  entry_id: string;
}
export interface SeasonRating extends RatingSummary {
  season_id: string;
  season_number: number;
}
export type ScopedRating = SeriesRating | SeasonRating;
export type RatingScope = { kind: 'series' } | { kind: 'season'; seasonId: string };
export interface Review {
  comment?: string | null;
  display_name: string;
  progression_badge?: BadgeProjection;
  avatar_url?: string;
  score: number;
}
export interface Reviews {
  revealed: boolean;
  reviews: Review[];
}
export const isScore = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10;
