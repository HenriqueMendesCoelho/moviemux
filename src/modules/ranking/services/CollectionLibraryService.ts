import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
import {
  libraryPage,
  libraryDetail,
  libraryRoundPage,
  type CollectionOrder,
} from '../utils/collectionLibraryContract';
function path(id: string) {
  if (!rankingIdPattern.test(id)) throw new Error('Invalid collection');
  return `/movies/collections/${id}/library`;
}
export default {
  async browse(
    collection: string,
    query: {
      title?: string;
      genres?: number[];
      sort?: CollectionOrder;
      page?: number;
      size?: number;
      language?: string;
    },
    signal?: AbortSignal,
  ) {
    const { data } = await api.get(path(collection), {
      signal,
      params: { ...query, genres: query.genres?.join(',') },
    });
    return libraryPage(data);
  },
  async rounds(collection: string, entry: string, before?: number, signal?: AbortSignal) {
    if (!rankingIdPattern.test(entry)) throw new Error('Invalid film');
    const { data } = await api.get(`${path(collection)}/${entry}/rounds`, {
      signal,
      params: { limit: 20, before },
    });
    return libraryRoundPage(data);
  },
  async detail(collection: string, entry: string, signal?: AbortSignal) {
    if (!rankingIdPattern.test(entry)) throw new Error('Invalid film');
    const { data } = await api.get(`${path(collection)}/${entry}`, { signal });
    return libraryDetail(data, entry);
  },
};
