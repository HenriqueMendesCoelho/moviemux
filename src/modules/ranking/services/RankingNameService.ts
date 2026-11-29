import api from '~/core/http';
import { rankingIdPattern, validRankingName } from './RankingService';

function endpoint(id: string) {
  if (!rankingIdPattern.test(id)) throw new Error('Invalid collection');
  return `/movies/collections/${id.toLowerCase()}/settings/name`;
}
function value(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Object.keys(data).length !== 1 || !('name' in data))
    throw new Error('Unconfirmed collection name');
  if (data.name === null || (typeof data.name === 'string' && validRankingName(data.name)))
    return data.name;
  throw new Error('Unconfirmed collection name');
}
export default {
  async settings(id: string, signal?: AbortSignal) {
    const response = await api.get(endpoint(id), { signal });
    if (response.status !== 200) throw new Error('Unconfirmed collection name');
    return value(response.data);
  },
  async save(id: string, name: string) {
    if (!validRankingName(name)) throw new Error('Invalid collection name');
    const desired = name.trim();
    const response = await api.put(endpoint(id), { name: desired });
    if (response.status !== 200 || value(response.data) !== desired)
      throw new Error('Unconfirmed collection name');
    return desired;
  },
};
