import api from '~/core/http';
import { rankingIdPattern } from './RankingService';

export type CollectionVisibility = 'PUBLIC' | 'PRIVATE' | 'UNLISTED';

function invalid(): never {
  throw new Error('Unconfirmed collection visibility');
}
function endpoint(id: string) {
  if (!rankingIdPattern.test(id)) return invalid();
  return `/movies/collections/${id.toLowerCase()}/settings/visibility`;
}
function value(data: unknown): CollectionVisibility {
  if (
    !data ||
    typeof data !== 'object' ||
    Object.keys(data).length !== 1 ||
    !('visibility' in data)
  )
    return invalid();
  if (
    data.visibility !== 'PUBLIC' &&
    data.visibility !== 'PRIVATE' &&
    data.visibility !== 'UNLISTED'
  )
    return invalid();
  return data.visibility;
}

function token(data: unknown): string {
  if (
    !data ||
    typeof data !== 'object' ||
    Object.keys(data).length !== 1 ||
    !('token' in data) ||
    typeof data.token !== 'string' ||
    !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(data.token)
  )
    return invalid();
  return data.token;
}
function shareEndpoint(id: string) {
  if (!rankingIdPattern.test(id)) return invalid();
  return `/movies/collections/${id.toLowerCase()}/settings/share`;
}
export default {
  async share(id: string, signal?: AbortSignal): Promise<string> {
    const { status, data } = await api.get(shareEndpoint(id), { signal });
    return status === 200 ? token(data) : invalid();
  },
  async rotateShare(id: string): Promise<void> {
    const { status, data } = await api.post(`${shareEndpoint(id)}/rotate`, { confirm: true });
    if (status !== 200) return invalid();
    token(data);
  },
  async settings(id: string, signal?: AbortSignal): Promise<CollectionVisibility> {
    const response = await api.get(endpoint(id), { signal });
    return response.status === 200 ? value(response.data) : invalid();
  },
  async save(id: string, desired: CollectionVisibility): Promise<CollectionVisibility> {
    if (desired !== 'PUBLIC' && desired !== 'PRIVATE' && desired !== 'UNLISTED') return invalid();
    const response = await api.put(endpoint(id), { visibility: desired });
    if (response.status !== 200 || value(response.data) !== desired) return invalid();
    return desired;
  },
};
