import { isRecommendationPosterPath } from '../contract';

/** Only public provider artwork identifiers may be transferred between accounts. */
export function recommendationPoster(value: string | null | undefined): string | null {
  if (!value) return null;
  const path =
    /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+)(\/[^/]+)$/.exec(value)?.[1] ?? value;
  return isRecommendationPosterPath(path) ? path : null;
}
export function recommendationTitle(value: string | null | undefined): string {
  return Array.from((value ?? '').trim())
    .slice(0, 150)
    .join('');
}
