import http from '~/core/http';
import type { BadgeProjection } from '../utils/badgeProjection';
import {
  readProgression,
  readLegacyState,
  isProgressionId,
  type Navigation,
} from '../utils/progressionContract';
function requireValid<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Invalid progression response');
  return value;
}
export const ProgressionService = {
  async get() {
    return requireValid(readProgression((await http.get('/progression/me')).data));
  },
  async navigate(action: Navigation) {
    return requireValid(
      readProgression((await http.post('/progression/me/navigation', action)).data),
    );
  },
  async acknowledge(badge: BadgeProjection) {
    const value = requireValid(
      readProgression((await http.post('/progression/me/badges/acknowledge', badge)).data),
    );
    if (
      value.acknowledged_level_badge === undefined ||
      value.acknowledged_legacy_badge === undefined
    )
      throw new Error('Unconfirmed badge acknowledgement');
    return value;
  },
  async legacy(id: string) {
    if (!isProgressionId(id)) throw new Error('Invalid account');
    return requireValid(
      readLegacyState((await http.get(`/progression/admin/accounts/${id}/legacy-badge`)).data),
    );
  },
  async setLegacy(id: string, granted: boolean) {
    if (!isProgressionId(id)) throw new Error('Invalid account');
    const response = await http.put(`/progression/admin/accounts/${id}/legacy-badge`, { granted });
    if (response.status !== 204) throw new Error('Unconfirmed Legacy update');
  },
};
