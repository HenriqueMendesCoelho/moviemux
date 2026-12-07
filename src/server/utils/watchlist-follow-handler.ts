import { createError, defineEventHandler, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { boundedBody } from './body';
import { isActiveSession, readActiveSession } from './session';
import { fixedUpstream } from './security';
import { revokeSession } from './session-registry';
import {
  FOLLOWED_LIMIT,
  isWatchlistId,
  isFollowLimit,
  readFollowStatus,
  readFollowedPage,
  readFollowerPage,
} from '../../modules/movie-watchlist/follow-contract';

export function watchlistFollowOperation(path: string, method: string) {
  if (path === '/user/wishlist/followed' && method === 'GET') return 'list';
  const followers = /^\/user\/wishlist\/([^/]+)\/followers$/.exec(path);
  if (followers && isWatchlistId(followers[1]) && method === 'GET') return 'followers';
  const match = /^\/user\/wishlist\/([^/]+)\/follow$/.exec(path);
  if (match && isWatchlistId(match[1])) {
    if (method === 'GET') return 'status';
    if (method === 'PUT') return 'follow';
    if (method === 'DELETE') return 'unfollow';
  }
}
function invalid(): never {
  throw createError({ status: 400, message: 'Invalid follow request' });
}
function badResponse(): never {
  throw createError({ status: 502, message: 'Invalid follow response' });
}
export function followQuery(operation: string, raw?: string) {
  const result: { query: string; limit: number; after?: string } = {
    query: '',
    limit: FOLLOWED_LIMIT,
  };
  if (raw === undefined) return result;
  if ((operation !== 'list' && operation !== 'followers') || !raw || raw.length > 100)
    return invalid();
  const params = new URLSearchParams();
  for (const pair of raw.split('&')) {
    const [key, value, ...extra] = pair.split('=');
    if (!key || value === undefined || extra.length || params.has(key)) return invalid();
    if (key === 'limit' && /^[1-9][0-9]?$/.test(value) && isFollowLimit(Number(value)))
      result.limit = Number(value);
    else if (key === 'after' && isWatchlistId(value)) result.after = value;
    else return invalid();
    params.set(key, value);
  }
  return { ...result, query: params.toString() };
}
export function parseFollowBody(raw: string) {
  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : {};
  } catch {
    return invalid();
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  const keys = Object.keys(row);
  if (!keys.length) return {};
  if (keys.length !== 1 || keys[0] !== 'muted' || typeof row.muted !== 'boolean') return invalid();
  return { muted: row.muted };
}
async function readBody(response: Response): Promise<string> {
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
        return badResponse();
      }
      chunks.push(value);
    }
  } catch {
    return badResponse();
  }
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  const path = event.url.pathname.slice(4);
  const method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  const operation = watchlistFollowOperation(path, method);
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
  const page = followQuery(operation, rawQuery);
  let body: string | undefined;
  if (operation === 'follow') {
    const contentType = event.req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType !== undefined && contentType !== 'application/json') return invalid();
    try {
      body = JSON.stringify(parseFollowBody(await boundedBody(event, 1024, true)));
    } catch {
      return invalid();
    }
  } else {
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
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body,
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
      message: 'Follow operation unavailable',
    });
  }
  const raw = await readBody(response);
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (operation === 'unfollow') {
    if (response.status !== 204 || raw !== '') return badResponse();
    setResponseStatus(event, 204);
    return null;
  }
  if (response.status !== 200) return badResponse();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return badResponse();
  }
  const valid =
    operation === 'list'
      ? readFollowedPage(data, page.limit, page.after)
      : operation === 'followers'
        ? readFollowerPage(data, page.limit, page.after)
        : readFollowStatus(data);
  if (!valid || (operation === 'follow' && 'following' in valid && !valid.following))
    return badResponse();
  return valid;
});
