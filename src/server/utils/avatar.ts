import { createError, useRuntimeConfig } from 'nuxt/server';
import { fixedUpstream } from './security';
import {
  AVATAR_INPUT_LIMIT,
  AVATAR_OUTPUT_LIMIT,
  isAvatarMime,
  isAvatarPath,
  readAvatarState,
} from '../../modules/profile/avatar/contract';

export type AvatarOperation = 'state' | 'upload' | 'remove' | 'image';
export function avatarOperation(path: string, method: string): AvatarOperation | undefined {
  if (path === '/user/avatar') {
    if (method === 'GET') return 'state';
    if (method === 'PUT') return 'upload';
    if (method === 'DELETE') return 'remove';
  }
  if (method === 'GET' && isAvatarPath(path)) return 'image';
}
export function avatarError(status: number, code?: string): never {
  throw createError({
    status,
    message:
      status === 401
        ? 'Session expired'
        : status === 404
          ? 'Avatar unavailable'
          : status === 413
            ? 'Avatar too large'
            : 'Avatar request unavailable',
    ...(code ? { data: { code } } : {}),
  });
}
export const invalidAvatar = () => avatarError(400, 'avatar.invalid_image');
export const oversizedAvatar = () => avatarError(413, 'avatar.too_large');
function invalidResponse(): never {
  return avatarError(502);
}
export async function readAvatarBytes(
  body: ReadableStream<Uint8Array> | null | undefined,
  limit: number,
  request = false,
) {
  const reader = body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > limit) {
      await reader.cancel();
      if (request) return oversizedAvatar();
      return invalidResponse();
    }
    chunks.push(chunk.value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
// Only exact flat primitives; reject decoded duplicate/error keys and malformed JSON.
const stringToken = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
const ws = String.raw`[ \t\r\n]*`;
const field = new RegExp(
  `${ws}(${stringToken})${ws}:${ws}(${stringToken}|true|false|null)${ws}`,
  'y',
);
function parseFlat(raw: string): unknown {
  const first = /^[ \t\r\n]*\{/.exec(raw);
  if (!first) return;
  let pos = first[0].length;
  const data: Record<string, unknown> = Object.create(null);
  while (Object.keys(data).length < 2) {
    field.lastIndex = pos;
    const match = field.exec(raw);
    if (!match?.[1] || !match[2]) return;
    const key = JSON.parse(match[1]);
    if (Object.hasOwn(data, key)) return;
    data[key] = JSON.parse(match[2]);
    pos = field.lastIndex;
    if (raw[pos] === '}' && /^[ \t\r\n]*$/.test(raw.slice(pos + 1))) return data;
    if (raw[pos++] !== ',') return;
  }
}
function validJpeg(data: Uint8Array): boolean {
  return (
    data.length >= 4 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff &&
    data[data.length - 2] === 0xff &&
    data[data.length - 1] === 0xd9
  );
}
export async function avatarUpstream(
  path: string,
  method: string,
  op: AvatarOperation,
  token: string,
  body?: Uint8Array<ArrayBuffer>,
  contentType?: string,
) {
  if (avatarOperation(path, method) !== op) return invalidAvatar();
  if (
    op === 'upload' &&
    (!body?.length || body.length > AVATAR_INPUT_LIMIT || !isAvatarMime(contentType))
  )
    return invalidAvatar();
  const fixed = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(fixed.pathname.replace(/\/$/, '') + path, fixed.origin);
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: {
        authorization: `Bearer ${token}`,
        accept: op === 'image' ? 'image/jpeg' : 'application/json',
        ...(contentType ? { 'content-type': contentType } : {}),
      },
    });
  } catch {
    return avatarError(502);
  }
  if (!response.ok) {
    const status = response.status;
    let code: string | undefined;
    if ([400, 413, 429, 503].includes(status)) {
      try {
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(
          await readAvatarBytes(response.body, 1024),
        );
        const value = parseFlat(raw);
        if (
          value &&
          typeof value === 'object' &&
          Object.keys(value).length === 1 &&
          'code' in value
        ) {
          const v = value.code;
          if (
            (status === 400 && v === 'avatar.invalid_image') ||
            (status === 413 && v === 'avatar.too_large') ||
            (status === 429 && op === 'upload' && v === 'avatar.rate_limit') ||
            (status === 503 && (v === 'avatar.disabled' || v === 'avatar.unavailable'))
          )
            code = v;
        }
      } catch {
        /* keep generic */
      }
    } else await response.body?.cancel().catch(() => {});
    return avatarError(
      [400, 401, 403, 404, 413, 503].includes(status) ||
        (status === 429 && code === 'avatar.rate_limit')
        ? status
        : 502,
      code,
    );
  }
  if (response.status !== 200) return invalidResponse();
  try {
    if (op === 'image') {
      if (sanitizeContentType(response.headers.get('content-type')) !== 'image/jpeg')
        return invalidResponse();
      const bytes = await readAvatarBytes(response.body, AVATAR_OUTPUT_LIMIT);
      if (!validJpeg(bytes)) return invalidResponse();
      return { kind: 'image' as const, bytes };
    }
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(
      await readAvatarBytes(response.body, 1024),
    );
    const state = readAvatarState(parseFlat(raw));
    if (
      !state ||
      (op === 'upload' && (!state.enabled || state.avatar_url === null)) ||
      (op === 'remove' && (!state.enabled || state.avatar_url !== null))
    )
      return invalidResponse();
    return { kind: 'state' as const, state };
  } catch {
    return invalidResponse();
  }
}
export function sanitizeContentType(value: string | null | undefined) {
  return value?.trim().toLowerCase();
}
