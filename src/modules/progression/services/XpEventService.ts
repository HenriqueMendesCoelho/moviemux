import http from '~/core/http';
import { isProgressionId } from '../utils/progressionContract';
import {
  readXpEvent,
  readXpEvents,
  readActiveXpEvent,
  type XpSchedule,
} from '../utils/xpEventContract';

export const XpEventService = {
  async active(signal?: AbortSignal) {
    const response = await http.get('/progression/events/active', { signal });
    if (response.status === 204) return null;
    const event = readActiveXpEvent(response.data);
    if (event === undefined) throw new Error('Invalid active XP event');
    return event;
  },
  async list(signal?: AbortSignal) {
    const events = readXpEvents((await http.get('/progression/events', { signal })).data);
    if (!events) throw new Error('Invalid XP event list');
    return events;
  },
  async schedule(window: XpSchedule, signal?: AbortSignal) {
    const response = await http.post('/progression/events', window, { signal });
    const event = readXpEvent(response.data);
    if (!event || response.status !== 201) throw new Error('Unconfirmed XP event');
    return event;
  },
  async cancel(id: string, signal?: AbortSignal) {
    if (!isProgressionId(id)) throw new Error('Invalid XP event');
    const response = await http.delete('/progression/events/' + id, { signal });
    if (response.status !== 204) throw new Error('Unconfirmed XP event cancellation');
  },
};
