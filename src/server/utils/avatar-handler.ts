import { defineEventHandler, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { isActiveSession, readActiveSession } from './session';
import { revokeSession } from './session-registry';
import {
  avatarFeatureEnabled,
  AVATAR_INPUT_LIMIT,
  isAvatarMime,
} from '../../modules/profile/avatar/contract';
import {
  avatarError,
  avatarOperation,
  avatarUpstream,
  invalidAvatar,
  oversizedAvatar,
  readAvatarBytes,
  sanitizeContentType,
} from './avatar';

export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  event.res.headers.set('x-content-type-options', 'nosniff');
  const path = event.url.pathname.slice(4),
    method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  const op = avatarOperation(path, method);
  if (!op || (original !== undefined && original.split('?')[0] !== '/api' + path))
    return avatarError(404);
  if (
    event.url.search ||
    original?.includes('?') ||
    event.req.headers.has('purpose') ||
    event.req.headers.has('sec-purpose')
  )
    return invalidAvatar();
  const session = await readActiveSession(event);
  if (!avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled)) {
    if (op === 'state') return { enabled: false, avatar_url: null };
    if (op === 'image') return avatarError(404);
    return avatarError(503, 'avatar.disabled');
  }
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  let mime: string | undefined;
  if (op === 'upload') {
    mime = sanitizeContentType(event.req.headers.get('content-type'));
    if (!isAvatarMime(mime) || event.req.headers.has('content-encoding')) return invalidAvatar();
    const declared = event.req.headers.get('content-length');
    if (declared !== null) {
      if (!/^[0-9]+$/.test(declared)) return invalidAvatar();
      if (Number(declared) > AVATAR_INPUT_LIMIT) return oversizedAvatar();
    }
    try {
      bytes = await readAvatarBytes(event.req.body, AVATAR_INPUT_LIMIT, true);
    } catch (e) {
      if (typeof e === 'object' && e && 'status' in e && e.status === 413) throw e;
      return invalidAvatar();
    }
    if (!bytes.length) return invalidAvatar();
  } else {
    if (
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
    )
      return invalidAvatar();
    try {
      const extra = await readAvatarBytes(event.req.body, 0, true);
      if (extra.length) return invalidAvatar();
    } catch {
      return invalidAvatar();
    }
  }
  try {
    const result = await avatarUpstream(path, method, op, session.secure.accessToken, bytes, mime);
    if (!isActiveSession(session)) return avatarError(401);
    if (result.kind === 'image')
      return new Response(result.bytes, {
        status: 200,
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'no-store, private',
          pragma: 'no-cache',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        },
      });
    return result.state;
  } catch (error) {
    if (typeof error === 'object' && error && 'status' in error && error.status === 401)
      revokeSession(session.user.generation, session.user.expiresAt);
    throw error;
  }
});
