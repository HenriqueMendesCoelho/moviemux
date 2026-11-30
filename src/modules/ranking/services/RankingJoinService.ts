import api from '~/core/http';
import { rankingIdPattern } from './RankingService';

export function canonicalJoinId(value: unknown): string | null {
  return typeof value === 'string' && rankingIdPattern.test(value) ? value.toLowerCase() : null;
}

export default async function joinOpenRanking(rankingId: string): Promise<void> {
  const id = canonicalJoinId(rankingId);
  if (!id) throw new Error('Invalid ranking identifier');
  const response = await api.post(`/movies/collections/${id}/join`);
  if (response.status !== 204 || ![undefined, null, ''].includes(response.data))
    throw new Error('Unconfirmed ranking join');
}

export type VisitorAdmission = {
  admission: 'INVITATION' | 'APPROVAL' | 'OPEN';
  state: 'MEMBER' | 'PENDING' | 'NONE';
};
export function canonicalShareToken(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)
    ? value
    : null;
}
function visitorTarget(id: string, token?: string) {
  if (token !== undefined) {
    if (!canonicalShareToken(token)) throw new Error('Invalid collection share');
    return { path: '/movies/collections/shared', headers: { 'X-MovieMux-Share': token } };
  }
  const rank = canonicalJoinId(id);
  if (!rank) throw new Error('Invalid ranking identifier');
  return { path: `/movies/collections/${rank}`, headers: {} };
}
export async function visitorAdmission(
  id: string,
  signal?: AbortSignal,
  token?: string,
): Promise<VisitorAdmission> {
  const target = visitorTarget(id, token);
  const { status, data } = await api.get(`${target.path}/admission`, {
    headers: target.headers,
    signal,
  });
  if (
    status !== 200 ||
    !data ||
    typeof data !== 'object' ||
    Object.keys(data).length !== 2 ||
    !['INVITATION', 'APPROVAL', 'OPEN'].includes(data.admission) ||
    !['MEMBER', 'PENDING', 'NONE'].includes(data.state)
  )
    throw new Error('Invalid collection admission');
  return { admission: data.admission, state: data.state };
}
export async function requestAdmission(id: string, token?: string): Promise<void> {
  const target = visitorTarget(id, token);
  const { status, data } = await api.post(`${target.path}/waitlist`, undefined, {
    headers: target.headers,
  });
  if (status !== 202 || ![undefined, null, ''].includes(data))
    throw new Error('Unconfirmed admission request');
}
export async function joinSharedRanking(token: string): Promise<void> {
  const target = visitorTarget('', token);
  const { status, data } = await api.post(`${target.path}/join`, undefined, {
    headers: target.headers,
  });
  if (status !== 204 || ![undefined, null, ''].includes(data))
    throw new Error('Unconfirmed ranking join');
}
