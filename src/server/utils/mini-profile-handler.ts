import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { readActiveSession, isActiveSession } from './session';
import { fixedUpstream } from './security';
import { boundedBody } from './body';
import { revokeSession } from './session-registry';
import { isMiniProfilePath, readMiniProfile } from '../../modules/profile/mini-profile/contract';

function invalid(): never {
  throw createError({ status: 400, message: 'Invalid mini-profile request' });
}
function upstreamError(): never {
  throw createError({ status: 502, message: 'Invalid mini-profile response' });
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4);
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  if (
    (original !== undefined && original !== '/api' + path) ||
    event.url.search ||
    event.req.method !== 'GET' ||
    !isMiniProfilePath(path) ||
    event.req.headers.has('purpose') ||
    event.req.headers.has('sec-purpose') ||
    event.req.headers.has('transfer-encoding') ||
    (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
  )
    return invalid();
  const session = await readActiveSession(event);
  try {
    if (await boundedBody(event, 0, true)) return invalid();
  } catch {
    return invalid();
  }
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const url = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: {
        accept: 'application/json',
        'x-moviemux-profile-follower-count': 'true',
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
      message: 'Mini-profile unavailable',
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
      if (length > 24 * 1024) {
        await reader.cancel();
        return upstreamError();
      }
      chunks.push(value);
    }
    const valid = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    if (!readMiniProfile(valid)) return upstreamError();
    return valid;
  } catch {
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    return upstreamError();
  }
});
