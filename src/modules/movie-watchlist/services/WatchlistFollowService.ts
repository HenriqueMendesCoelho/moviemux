import http from 'src/core/http';
import {
  FOLLOWED_LIMIT,
  isFollowLimit,
  isWatchlistId,
  readFollowedPage,
  readFollowerPage,
  readFollowStatus,
} from '../follow-contract';

function path(id: string) {
  if (!isWatchlistId(id)) throw new Error('Invalid watchlist ID');
  return '/user/wishlist/' + id + '/follow';
}
export const WatchlistFollowService = {
  async page(after?: string, limit = FOLLOWED_LIMIT) {
    if (!isFollowLimit(limit) || (after !== undefined && !isWatchlistId(after)))
      throw new Error('Invalid followed list page');
    const result = await http.get('/user/wishlist/followed', {
      params: { limit, ...(after ? { after } : {}) },
    });
    const page = readFollowedPage(result.data, limit, after);
    if (!page) throw new Error('Invalid followed list response');
    return page;
  },
  async followers(id: string, after?: string, limit = FOLLOWED_LIMIT) {
    if (
      !isWatchlistId(id) ||
      !isFollowLimit(limit) ||
      (after !== undefined && !isWatchlistId(after))
    )
      throw new Error('Invalid follower list page');
    const result = await http.get('/user/wishlist/' + id + '/followers', {
      params: { limit, ...(after ? { after } : {}) },
    });
    const page = readFollowerPage(result.data, limit, after);
    if (!page) throw new Error('Invalid follower page response');
    return page;
  },
  async status(id: string) {
    const result = await http.get(path(id));
    const status = readFollowStatus(result.data);
    if (!status) throw new Error('Invalid follow state');
    return status;
  },
  async follow(id: string, muted?: boolean) {
    const result = await http.put(path(id), muted === undefined ? {} : { muted });
    const status = readFollowStatus(result.data);
    if (!status?.following || (muted !== undefined && muted !== status.muted))
      throw new Error('Unconfirmed follow state');
    return status;
  },
  async unfollow(id: string) {
    const result = await http.delete(path(id));
    if (result.status !== 204) throw new Error('Unconfirmed unfollow');
  },
};
