import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
import {
  catalogEditDetail,
  catalogEditInput,
  type CatalogEditInput,
} from '../utils/adminCatalogEditContract';
function path(movie: string) {
  if (!rankingIdPattern.test(movie)) throw new Error('Invalid catalog film');
  return '/restricted/movies/catalog/' + movie;
}
export default {
  async read(movie: string, signal?: AbortSignal) {
    const { data } = await api.get(path(movie), { signal });
    return catalogEditDetail(data, movie);
  },
  async update(movie: string, input: CatalogEditInput) {
    const result = await api.put(path(movie), catalogEditInput(input));
    if (result.status !== 200) throw new Error('Unconfirmed catalog update');
    return catalogEditDetail(result.data, movie);
  },
};
