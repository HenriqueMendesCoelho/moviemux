import { ratingCommentProjection } from './ratingComment';
export function ownRatingRecovery(value: unknown, round: string, mode: 'remove' | 'restore') {
  if (!value || typeof value !== 'object') throw new Error('Unconfirmed rating recovery');
  const v = value as Record<string, unknown>;
  if ((v.round_id ?? v.roundId) !== round) throw new Error('Invalid round');
  if (mode === 'remove') {
    const until = v.recoverable_until ?? v.recoverableUntil;
    if (typeof until !== 'string' || !Number.isFinite(Date.parse(until)))
      throw new Error('Invalid rating recovery deadline');
    return { roundId: round, recoverableUntil: until };
  }
  if (v.score !== null && !Number.isSafeInteger(v.score)) throw new Error('Invalid rating');
  return { roundId: round, score: v.score as number | null, ...ratingCommentProjection(v.comment) };
}
