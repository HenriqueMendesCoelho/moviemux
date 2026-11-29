import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
import { collectionStatistics } from '../utils/collectionStatisticsContract';
export default {
  async read(id: string, signal?: AbortSignal) {
    if (!rankingIdPattern.test(id)) throw new Error('Invalid collection');
    const { data } = await api.get(`/movies/collections/${id}/statistics`, { signal });
    return collectionStatistics(data);
  },
};
