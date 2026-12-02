/** An optional author's opinion, distinct from the entry note. */
export const RATING_COMMENT_LIMIT = 500;

export function normalizeRatingComment(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== 'string' ||
    value.length > RATING_COMMENT_LIMIT ||
    /[\p{Cc}\p{Cs}]/u.test(value.replace(/[\n\r\t]/g, ''))
  )
    throw new Error('Invalid rating comment');
  const normalized = value.replace(/\r\n?/g, '\n').replace(/^[\p{Z}\t\n]+|[\p{Z}\t\n]+$/gu, '');
  return normalized || null;
}

export function ratingCommentProjection(value: unknown): { comment?: string | null } {
  if (value === undefined) return {};
  return { comment: normalizeRatingComment(value) };
}
