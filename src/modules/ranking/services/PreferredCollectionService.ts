import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
const endpoint = '/user/movie-collection-preference';
function preference(response: { status: number; data: unknown }): string | null {
  const value = response.data;
  if (
    response.status !== 200 ||
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== 1 ||
    !('ranking_id' in value)
  )
    throw new Error('Unconfirmed preference');
  if (value.ranking_id === null) return null;
  if (typeof value.ranking_id !== 'string' || !rankingIdPattern.test(value.ranking_id))
    throw new Error('Unconfirmed preference');
  return value.ranking_id.toLowerCase();
}
export default {
  async read(signal?: AbortSignal) {
    return preference(await api.get(endpoint, { signal }));
  },
  async set(id: string) {
    if (!rankingIdPattern.test(id)) throw new Error('Invalid preference');
    if (preference(await api.put(endpoint, { ranking_id: id })) !== id.toLowerCase())
      throw new Error('Unconfirmed preference');
    return id.toLowerCase();
  },
  async clear() {
    if ((await api.delete(endpoint)).status !== 204) throw new Error('Unconfirmed preference');
  },
};
