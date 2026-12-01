import api from '~/core/http';
import {
  intersectionId,
  readIntersectionPage,
  readIntersectionReceipt,
  validIntersectionScope,
  validIntersectionSelection,
} from '../utils/watchlistIntersection';
function path(collection: string, watchlist: string) {
  if (!validIntersectionScope(collection, watchlist)) throw new Error('Invalid intersection scope');
  return `/movies/collections/${collection}/watchlists/${watchlist}/intersection`;
}
export default {
  async list(collection: string, watchlist: string, after?: number) {
    if (after !== undefined && !intersectionId(after))
      throw new Error('Invalid intersection cursor');
    const { status, data } = await api.get(path(collection, watchlist), {
      params: { limit: 50, ...(after === undefined ? {} : { after }) },
    });
    if (status !== 200) throw new Error('Unconfirmed intersection');
    return readIntersectionPage(data, after);
  },
  async remove(collection: string, watchlist: string, ids: number[]) {
    if (!validIntersectionSelection(ids)) throw new Error('Invalid intersection selection');
    const selected = [...ids];
    const { status, data } = await api.post(`${path(collection, watchlist)}/remove`, {
      tmdb_ids: selected,
    });
    if (status !== 200) throw new Error('Unconfirmed intersection removal');
    return readIntersectionReceipt(data, selected);
  },
};
