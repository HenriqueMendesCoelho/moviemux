import { createError, defineEventHandler, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { boundedBody } from './body';
import { readActiveSession, isActiveSession } from './session';
import { revokeSession } from './session-registry';
import { fixedUpstream } from './security';
import {
  intersectionId,
  readIntersectionPage,
  readIntersectionReceipt,
  validIntersectionSelection,
} from '../../modules/movie-watchlist/utils/watchlistIntersection';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(
  `^/movies/collections/${uuid}/watchlists/${uuid}/intersection(/remove)?$`,
);
const bad = () => createError({ status: 400, message: 'Invalid intersection request' });
export function intersectionRequest(
  path: string,
  method: string,
  search: string,
  raw: string,
  contentType: string | null,
) {
  const match = pattern.exec(path);
  if (!match || (match[1] ? method !== 'POST' : method !== 'GET'))
    throw createError({ status: 404, message: 'API route not available' });
  const query = new URLSearchParams(search);
  if (method === 'POST') {
    if (
      search ||
      contentType?.split(';')[0]?.trim().toLowerCase() !== 'application/json' ||
      !/^\s*\{\s*"tmdb_ids"\s*:\s*\[\s*[1-9]\d*(?:\s*,\s*[1-9]\d*)*\s*\]\s*\}\s*$/.test(raw)
    )
      throw bad();
    let ids: unknown;
    try {
      ids = JSON.parse(raw).tmdb_ids;
    } catch {
      throw bad();
    }
    if (!validIntersectionSelection(ids)) throw bad();
    return { ids, query: '', limit: 50, after: 0 };
  }
  if (
    raw ||
    [...query.keys()].some(
      (key) => !['limit', 'after'].includes(key) || query.getAll(key).length !== 1,
    )
  )
    throw bad();
  const number = (key: string, fallback: number) => {
    const value = query.get(key);
    if (value === null) return fallback;
    if (!/^[1-9]\d*$/.test(value) || !intersectionId(Number(value))) throw bad();
    return Number(value);
  };
  const limit = number('limit', 50),
    after = number('after', 0);
  if (limit > 100) throw bad();
  return { ids: undefined, query: `limit=${limit}${after ? `&after=${after}` : ''}`, limit, after };
}
async function readBounded(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty response');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 32768) {
      await reader.cancel();
      throw new Error('Oversized response');
    }
    chunks.push(value);
  }
  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
  ) as unknown;
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4),
    method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  if (!pattern.test(path) || (original !== undefined && original.split('?')[0] !== '/api' + path))
    throw createError({ status: 404, message: 'API route not available' });
  const session = await readActiveSession(event);
  if (event.req.headers.has('purpose') || event.req.headers.has('sec-purpose')) throw bad();
  if (
    method === 'GET' &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0'))
  )
    throw bad();
  let raw: string;
  try {
    raw = await boundedBody(event, method === 'GET' ? 0 : 2048, true);
  } catch {
    throw bad();
  }
  const request = intersectionRequest(
    path,
    method,
    event.url.search,
    raw,
    event.req.headers.get('content-type'),
  );
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  target.search = request.query;
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      body: request.ids ? JSON.stringify({ tmdb_ids: request.ids }) : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${session.secure.accessToken}`,
        ...(request.ids ? { 'content-type': 'application/json' } : {}),
      },
    });
  } catch {
    throw createError({ status: 502, message: 'Intersection unavailable' });
  }
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (!response.ok) {
    if (response.status === 401) revokeSession(session.user.generation, session.user.expiresAt);
    await response.body?.cancel().catch(() => {});
    throw createError({
      status: [400, 401, 403, 404, 409, 503].includes(response.status) ? response.status : 502,
      message: 'Intersection unavailable',
    });
  }
  try {
    if (response.status !== 200) throw new Error('Unconfirmed response');
    const data = await readBounded(response);
    const verified = request.ids
      ? readIntersectionReceipt(data, request.ids)
      : readIntersectionPage(data, request.after, request.limit);
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    setResponseStatus(event, 200);
    return verified;
  } catch {
    throw createError({ status: 502, message: 'Unconfirmed intersection response' });
  }
});
