import http from '~/core/http';
import {
  isRecommendationDirection,
  isRecommendationId,
  isRecommendationLimit,
  readRecommendationDraft,
  readRecommendationItem,
  readRecommendationPage,
  readRecommendationRecipients,
  readRecommendationResponseDraft,
  readRecommendationUnreadCount,
  RECOMMENDATION_DEFAULT_LIMIT,
  type RecommendationDirection,
  type RecommendationDraft,
} from './contract';

const root = '/recommendations';
function requireValid<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Invalid recommendation response');
  return value;
}
function paging(after: string | undefined, limit: number) {
  if (!isRecommendationLimit(limit) || (after !== undefined && !isRecommendationId(after)))
    throw new Error('Invalid recommendation page');
  return { limit, ...(after === undefined ? {} : { after }) };
}
function path(id: string, operation: 'read' | 'respond') {
  if (!isRecommendationId(id)) throw new Error('Invalid recommendation');
  return root + '/' + id + '/' + operation;
}

export const RecommendationService = {
  async recipients(after?: string, limit = RECOMMENDATION_DEFAULT_LIMIT) {
    const params = paging(after, limit);
    const result = await http.get(root + '/recipients', { params });
    return requireValid(readRecommendationRecipients(result.data, limit, after));
  },
  async list(
    direction: RecommendationDirection,
    after?: string,
    limit = RECOMMENDATION_DEFAULT_LIMIT,
  ) {
    if (!isRecommendationDirection(direction)) throw new Error('Invalid recommendation direction');
    const result = await http.get(root, { params: { direction, ...paging(after, limit) } });
    return requireValid(readRecommendationPage(result.data, direction, limit, after));
  },
  async unreadCount() {
    return requireValid(
      readRecommendationUnreadCount((await http.get(root + '/unread-count')).data),
    ).count;
  },
  async send(draft: RecommendationDraft) {
    const body = readRecommendationDraft(draft);
    if (!body) throw new Error('Invalid recommendation');
    const result = await http.post(root, body);
    const item = requireValid(readRecommendationItem(result.data));
    if (
      result.status !== 201 ||
      item.direction !== 'OUTGOING' ||
      item.media_type !== body.media_type ||
      item.tmdb_id !== body.tmdb_id ||
      item.title !== body.title ||
      item.poster_path !== body.poster_path ||
      item.message !== body.message ||
      item.unread ||
      item.response !== null ||
      item.responded_at !== null
    )
      throw new Error('Unconfirmed recommendation');
    return item;
  },
  async markRead(id: string) {
    const result = await http.post(path(id, 'read'));
    if (result.status !== 204) throw new Error('Unconfirmed read');
  },
  async respond(id: string, response: string) {
    const body = readRecommendationResponseDraft({ response });
    if (!body) throw new Error('Invalid recommendation response');
    const result = await http.post(path(id, 'respond'), body);
    const item = requireValid(readRecommendationItem(result.data));
    if (
      result.status !== 200 ||
      item.recommendation_id !== id ||
      item.direction !== 'INCOMING' ||
      item.unread ||
      item.response !== body.response ||
      item.responded_at === null
    )
      throw new Error('Unconfirmed response');
    return item;
  },
};
