import { avatarForVisibleName } from '../../profile/avatar/visibleProjection';
import api from '~/core/http';
import { badgeForVisibleName, type BadgeProjection } from '../../progression/utils/badgeProjection';
import { rankingIdPattern, type RankingSummary } from './RankingService';
export type Admission = RankingSummary['admission'];
export type AdmissionSettings = { admission: Admission; pending_count: number };
export type WaitlistRequest = {
  request_id: string;
  display_name: string | null;
  progression_badge?: BadgeProjection;
  avatar_url?: string;
  requested_at: string;
};
const admissions = ['INVITATION', 'APPROVAL', 'OPEN'] as const;
function invalid(): never {
  throw new Error('Unconfirmed collection admission');
}
function path(id: string) {
  if (!rankingIdPattern.test(id)) return invalid();
  return `/movies/collections/${id.toLowerCase()}`;
}
function settings(data: unknown): AdmissionSettings {
  if (
    !data ||
    typeof data !== 'object' ||
    Object.keys(data).length !== 2 ||
    !('admission' in data) ||
    !admissions.includes(data.admission as Admission) ||
    !('pending_count' in data) ||
    typeof data.pending_count !== 'number' ||
    !Number.isSafeInteger(data.pending_count) ||
    data.pending_count < 0 ||
    data.pending_count > 50
  )
    return invalid();
  return { admission: data.admission as Admission, pending_count: data.pending_count };
}
function requests(data: unknown): WaitlistRequest[] {
  if (!Array.isArray(data) || data.length > 50) return invalid();
  const ids = new Set<string>();
  return data.map((v) => {
    if (
      !v ||
      typeof v !== 'object' ||
      !['request_id', 'display_name', 'requested_at'].every((key) => Object.hasOwn(v, key)) ||
      Object.keys(v).some(
        (key) =>
          ![
            'request_id',
            'display_name',
            'requested_at',
            'progression_badge',
            'avatar_url',
          ].includes(key),
      ) ||
      typeof v.request_id !== 'string' ||
      !rankingIdPattern.test(v.request_id) ||
      ids.has(v.request_id) ||
      !(typeof v.display_name === 'string' || v.display_name === null) ||
      typeof v.requested_at !== 'string' ||
      !Number.isFinite(Date.parse(v.requested_at))
    )
      return invalid();
    ids.add(v.request_id);
    const badge = badgeForVisibleName(v.progression_badge, v.display_name);
    const avatar = avatarForVisibleName(v.avatar_url, v.display_name);
    return {
      ...(badge ? { progression_badge: badge } : {}),
      ...(avatar ? { avatar_url: avatar } : {}),
      request_id: v.request_id,
      display_name: v.display_name?.trim() && !v.display_name.includes('@') ? v.display_name : null,
      requested_at: v.requested_at,
    };
  });
}
export default {
  async settings(id: string, signal?: AbortSignal) {
    const { status, data } = await api.get(`${path(id)}/settings/admission`, { signal });
    return status === 200 ? settings(data) : invalid();
  },
  async save(id: string, admission: Admission) {
    if (!admissions.includes(admission)) return invalid();
    const { status, data } = await api.put(`${path(id)}/settings/admission`, {
      admission,
      confirm: true,
    });
    const saved = settings(data);
    return status === 200 && saved.admission === admission ? saved : invalid();
  },
  async waitlist(id: string, signal?: AbortSignal) {
    const { status, data } = await api.get(`${path(id)}/waitlist`, { signal });
    return status === 200 ? requests(data) : invalid();
  },
  async decide(id: string, request: string, decision: 'approve' | 'reject') {
    if (!rankingIdPattern.test(request) || !['approve', 'reject'].includes(decision))
      return invalid();
    const { status, data } = await api.post(
      `${path(id)}/waitlist/${request.toLowerCase()}/${decision}`,
    );
    if (status !== 204 || (data != null && data !== '')) return invalid();
  },
};
