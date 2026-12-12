import http from '~/core/http';
import {
  isNotificationId,
  isNotificationLimit,
  NOTIFICATION_LIMIT,
  NOTIFICATION_OWNER_HEADER,
  readNotificationCount,
  readNotificationPage,
} from './contract';

export const NotificationService = {
  async page(after?: string, limit = NOTIFICATION_LIMIT) {
    if (!isNotificationLimit(limit) || (after !== undefined && !isNotificationId(after)))
      throw new Error('Invalid notification page');
    const result = await http.get('/notifications', {
      headers: { [NOTIFICATION_OWNER_HEADER]: '1' },
      params: { limit, ...(after ? { after } : {}) },
    });
    const page = readNotificationPage(result.data, limit, after, true);
    if (!page) throw new Error('Invalid notification response');
    return page;
  },
  async unread() {
    const result = await http.get('/notifications/unread-count');
    const data = readNotificationCount(result.data);
    if (!data) throw new Error('Invalid notification count');
    return data.count;
  },
  async mark(id: string) {
    if (!isNotificationId(id)) throw new Error('Invalid notification');
    const result = await http.post('/notifications/' + id + '/read');
    if (result.status !== 204) throw new Error('Unconfirmed notification update');
  },
  async markAll() {
    const result = await http.post('/notifications/read-all');
    if (result.status !== 204) throw new Error('Unconfirmed notification update');
  },
};
