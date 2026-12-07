import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { readActiveSession, isActiveSession } from './session';
import { fixedUpstream } from './security';
import { boundedBody } from './body';
import { revokeSession } from './session-registry';
import { readRetrospective, scopeId } from '../../modules/retrospective/contract';

export function retrospectiveRequest(
  path: string,
  method: string,
  query: string,
  currentYear: number,
) {
  const matched = /^\/retrospectives\/collections\/([^/]+)$/.exec(path);
  if (
    method !== 'GET' ||
    !(path === '/retrospectives/me' || (matched && scopeId.test(matched[1]!))) ||
    !/^year=\d{4}$/.test(query)
  )
    return;
  const year = Number(query.slice(5));
  if (year < currentYear - 9 || year > currentYear) return;
  return { year, collection: matched?.[1] ?? null };
}
function invalid(): never {
  throw createError({ status: 400, message: 'Invalid retrospective request' });
}
function upstreamError(): never {
  throw createError({ status: 502, message: 'Invalid retrospective response' });
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4);
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  if (original !== undefined && original.split('?')[0] !== '/api' + path) return invalid();
  const session = await readActiveSession(event);
  const rawQuery =
    original !== undefined ? original.split('?').slice(1).join('?') : event.url.search.slice(1);
  const req = retrospectiveRequest(path, event.req.method, rawQuery, new Date().getUTCFullYear());
  if (
    !req ||
    event.req.headers.has('purpose') ||
    event.req.headers.has('sec-purpose') ||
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
  const url = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  url.search = 'year=' + req.year;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${session.secure.accessToken}`,
      },
    });
  } catch {
    return upstreamError();
  }
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    if (res.status === 401) revokeSession(session.user.generation, session.user.expiresAt);
    throw createError({
      status: [400, 401, 403, 404, 429].includes(res.status) ? res.status : 502,
      message: 'Retrospective unavailable',
    });
  }
  const reader = res.body?.getReader();
  if (!reader) return upstreamError();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 64 * 1024) {
        await reader.cancel();
        return upstreamError();
      }
      chunks.push(value);
    }
    const valid = readRetrospective(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))),
      req.year,
      req.collection,
    );
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    if (!valid) return upstreamError();
    return valid;
  } catch {
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    return upstreamError();
  }
});
