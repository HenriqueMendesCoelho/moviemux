import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { fixedUpstream } from './security';
import { isActiveSession, readActiveSession } from './session';
import { readAvatarBytes } from './avatar';
import { isAvatarMime } from '../../modules/profile/avatar/contract';
import {
  COVER_INPUT_LIMIT,
  COVER_OUTPUT_LIMIT,
  coverEnabled,
  coverState,
  isCoverId,
  validCoverJpeg,
} from '../../core/media-cover/contract';

export function coverOperation(path: string, method: string) {
  const parts = path.split('/');
  if (parts[1] !== 'api') return;
  if (
    parts[2] === 'public' &&
    parts[3] === 'media-cover' &&
    parts.length === 6 &&
    parts[5] === 'image' &&
    method === 'GET' &&
    (isCoverId(parts[4]) || parts[4] === 'shared')
  )
    return {
      public: true,
      shared: parts[4] === 'shared',
      image: true,
      path: '/public/movies/collections/' + parts[4] + '/cover/image',
    };
  if (
    parts[2] !== 'media-cover' ||
    !isCoverId(parts[4]) ||
    !['collection', 'watchlist'].includes(parts[3] ?? '')
  )
    return;
  const base = parts[3] === 'collection' ? '/movies/collections/' : '/user/wishlist/';
  if (parts.length === 6 && parts[5] === 'image' && method === 'GET')
    return { public: false, shared: false, image: true, path: base + parts[4] + '/cover/image' };
  if (parts.length === 5 && ['GET', 'PUT', 'DELETE'].includes(method))
    return { public: false, shared: false, image: false, path: base + parts[4] + '/cover' };
}
function failure(status: number): never {
  throw createError({ status, message: 'Cover unavailable' });
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('x-content-type-options', 'nosniff');
  event.res.headers.set('referrer-policy', 'no-referrer');
  const method = event.req.method,
    path = event.url.pathname;
  const op = coverOperation(path, method);
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  if (
    !op ||
    event.url.search ||
    (original !== undefined && original !== path) ||
    !coverEnabled(useRuntimeConfig().public.coverImagesEnabled)
  )
    return failure(404);
  if (
    event.req.headers.has('purpose') ||
    event.req.headers.has('sec-purpose') ||
    event.req.headers.has('content-encoding')
  )
    return failure(400);
  const session = op.public ? undefined : await readActiveSession(event);
  const share = event.req.headers.get('x-moviemux-share');
  if (op.shared && (!share || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(share)))
    return failure(404);
  if (!op.shared && share !== null) return failure(404);
  let body: Uint8Array<ArrayBuffer> | undefined;
  let mime: string | undefined;
  if (method === 'PUT') {
    mime = event.req.headers.get('content-type') ?? undefined;
    if (!isAvatarMime(mime)) return failure(400);
    const length = event.req.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > COVER_INPUT_LIMIT))
      return failure(413);
    try {
      body = await readAvatarBytes(event.req.body, COVER_INPUT_LIMIT, true);
    } catch (e) {
      if (typeof e === 'object' && e && 'status' in e && e.status === 413) return failure(413);
      return failure(400);
    }
    if (!body.length) return failure(400);
  } else {
    if (
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
    )
      return failure(400);
    try {
      if ((await readAvatarBytes(event.req.body, 0, true)).length) return failure(400);
    } catch {
      return failure(400);
    }
  }
  const upstream = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(upstream.pathname.replace(/\/$/, '') + op.path, upstream.origin);
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      headers: {
        accept: op.image ? 'image/jpeg' : 'application/json',
        ...(session ? { authorization: 'Bearer ' + session.secure.accessToken } : {}),
        ...(op.shared && share ? { 'X-MovieMux-Share': share } : {}),
        ...(mime ? { 'content-type': mime } : {}),
      },
    });
  } catch {
    return failure(502);
  }
  if (session && !isActiveSession(session)) return failure(401);
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    return failure(
      [400, 401, 403, 404, 413, 429, 503].includes(response.status) ? response.status : 502,
    );
  }
  try {
    if (op.image) {
      if (response.headers.get('content-type') !== 'image/jpeg') return failure(502);
      const bytes = await readAvatarBytes(response.body, COVER_OUTPUT_LIMIT);
      if (!validCoverJpeg(bytes)) return failure(502);
      return new Response(bytes, {
        status: 200,
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'no-store, private',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        },
      });
    }
    const bytes = await readAvatarBytes(response.body, 1024);
    const state = coverState(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    if (!state) return failure(502);
    return state;
  } catch {
    return failure(502);
  }
});
