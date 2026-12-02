import { normalizeRatingComment, ratingCommentProjection } from '../utils/ratingComment';
import { ownRatingRecovery } from '../utils/ownRatingRecoveryContract';
import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
export type RatingIntent = 'create' | 'edit';
export function validOwnScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10;
}
export default async function writeOwnRating(
  rankingId: string,
  roundId: string,
  intent: RatingIntent,
  score: number,
  comment?: string | null,
): Promise<{ round_id: string; score: number; comment?: string | null }> {
  if (
    !rankingIdPattern.test(rankingId) ||
    !rankingIdPattern.test(roundId) ||
    !validOwnScore(score) ||
    (intent !== 'edit' && intent !== 'create')
  )
    throw new Error('Invalid rating command');
  const path = `/movies/collections/${rankingId}/rounds/${roundId}/rating/me`;
  const normalized = normalizeRatingComment(comment);
  const body = { score, ...(comment !== undefined ? { comment: normalized } : {}) };
  const result = intent === 'create' ? await api.post(path, body) : await api.patch(path, body);
  const value = result.data;
  if (
    result.status !== (intent === 'create' ? 201 : 200) ||
    !value ||
    value.round_id !== roundId ||
    !validOwnScore(value.score) ||
    value.score !== score ||
    (comment !== undefined && normalizeRatingComment(value.comment) !== normalized)
  )
    throw new Error('Unconfirmed rating command');
  return { round_id: roundId, score: value.score, ...ratingCommentProjection(value.comment) };
}

export async function recoverRating(ranking: string, round: string, mode: 'remove' | 'restore') {
  if (![ranking, round].every((id) => rankingIdPattern.test(id))) throw new Error('Invalid rating');
  const path = `/movies/collections/${ranking}/rounds/${round}/rating/me`;
  const result = mode === 'remove' ? await api.delete(path) : await api.post(path + '/restore');
  if (result.status !== 200) throw new Error('Unconfirmed rating recovery');
  return ownRatingRecovery(result.data, round, mode);
}
