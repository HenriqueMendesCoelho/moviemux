import { createError, defineEventHandler, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { boundedBody } from './body';
import { isActiveSession, readActiveSession } from './session';
import { fixedUpstream } from './security';
import { revokeSession } from './session-registry';
import {
  isNotificationId,
  isNotificationLimit,
  NOTIFICATION_LIMIT,
  NOTIFICATION_OWNER_HEADER,
  readNotificationCount,
  readNotificationPage,
} from '../../modules/notifications/contract';

export function notificationOperation(path: string, method: string) {
  if (path === '/notifications' && method === 'GET') return 'list';
  if (path === '/notifications/unread-count' && method === 'GET') return 'count';
  if (path === '/notifications/read-all' && method === 'POST') return 'read';
  const match = /^\/notifications\/([^/]+)\/read$/.exec(path);
  if (method === 'POST' && match && isNotificationId(match[1])) return 'read';
}
function invalid(): never {
  throw createError({ status: 400, message: 'Invalid notification request' });
}
function invalidResponse(): never {
  throw createError({ status: 502, message: 'Invalid notification response' });
}
export function notificationQuery(operation: string, raw?: string) {
  const result: { query: string; limit: number; after?: string } = {
    query: '',
    limit: NOTIFICATION_LIMIT,
  };
  if (raw === undefined) return result;
  if (operation !== 'list' || !raw || raw.length > 100) return invalid();
  const params = new URLSearchParams();
  for (const pair of raw.split('&')) {
    const [key, value, ...extra] = pair.split('=');
    if (!key || value === undefined || extra.length || params.has(key)) return invalid();
    if (key === 'limit' && /^[1-9][0-9]?$/.test(value) && isNotificationLimit(Number(value)))
      result.limit = Number(value);
    else if (key === 'after' && isNotificationId(value)) result.after = value;
    else return invalid();
    params.set(key, value);
  }
  return { ...result, query: params.toString() };
}
async function boundedResponse(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      size += value.length;
      if (size > 128 * 1024) {
        await reader.cancel();
        return invalidResponse();
      }
      chunks.push(value);
    }
  } catch {
    return invalidResponse();
  }
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4);
  const method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  const operation = notificationOperation(path, method);
  if (!operation || (original !== undefined && original.split('?')[0] !== '/api' + path))
    throw createError({ status: 404, message: 'API route not available' });
  const session = await readActiveSession(event);
  if (event.req.headers.has('purpose') || event.req.headers.has('sec-purpose')) return invalid();
  const rawQuery =
    original !== undefined
      ? original.includes('?')
        ? original.slice(original.indexOf('?') + 1)
        : undefined
      : event.url.search
        ? event.url.search.slice(1)
        : undefined;
  const page = notificationQuery(operation, rawQuery);
  const includeWatchlistOwner =
    operation === 'list' && event.req.headers.get(NOTIFICATION_OWNER_HEADER) === '1';
  if (
    event.req.headers.has('transfer-encoding') ||
    (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
  )
    return invalid();
  try {
    if (await boundedBody(event, 0, true)) return invalid();
  } catch {
    return invalid();
  }
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  target.search = page.query;
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${session.secure.accessToken}`,
        ...(includeWatchlistOwner ? { [NOTIFICATION_OWNER_HEADER]: '1' } : {}),
      },
    });
  } catch {
    throw createError({ status: 502, message: 'API unavailable' });
  }
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401) revokeSession(session.user.generation, session.user.expiresAt);
    throw createError({
      status: [400, 401, 403, 404].includes(response.status) ? response.status : 502,
      message: 'Notification operation unavailable',
    });
  }
  const raw = await boundedResponse(response);
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (operation === 'read') {
    if (response.status !== 204 || raw !== '') return invalidResponse();
    setResponseStatus(event, 204);
    return null;
  }
  if (response.status !== 200) return invalidResponse();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalidResponse();
  }
  const valid =
    operation === 'count'
      ? readNotificationCount(data)
      : readNotificationPage(data, page.limit, page.after, includeWatchlistOwner);
  if (!valid) return invalidResponse();
  return valid;
});
