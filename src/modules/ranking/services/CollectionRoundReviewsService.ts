import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
import type { RoundScope } from './RankingRoundService';
import {
  reviewPage,
  ownStatus,
  participationPage,
  type ReviewOrder,
} from '../utils/collectionRoundReviewsContract';
export default {
  async own(scope: RoundScope, signal?: AbortSignal) {
    if (![scope.rankingId, scope.entryId, scope.roundId].every((v) => rankingIdPattern.test(v)))
      throw new Error('Invalid review scope');
    const { data } = await api.get(
      `/movies/collections/${scope.rankingId}/entries/${scope.entryId}/rounds/${scope.roundId}/reviews/me`,
      { signal },
    );
    return ownStatus(data, scope.roundId);
  },
  async participants(scope: RoundScope, page: number, signal?: AbortSignal) {
    if (![scope.rankingId, scope.entryId, scope.roundId].every((v) => rankingIdPattern.test(v)))
      throw new Error('Invalid participation scope');
    const { data } = await api.get(
      `/movies/collections/${scope.rankingId}/entries/${scope.entryId}/rounds/${scope.roundId}/reviews/participants`,
      { signal, params: { page, size: 20 } },
    );
    return participationPage(data, scope.roundId);
  },
  async page(
    scope: RoundScope,
    query: { page: number; size: number; sort: ReviewOrder },
    signal?: AbortSignal,
  ) {
    if (![scope.rankingId, scope.entryId, scope.roundId].every((v) => rankingIdPattern.test(v)))
      throw new Error('Invalid review scope');
    const { data } = await api.get(
      `/movies/collections/${scope.rankingId}/entries/${scope.entryId}/rounds/${scope.roundId}/reviews`,
      { signal, params: query },
    );
    return reviewPage(data, scope.roundId);
  },
};
