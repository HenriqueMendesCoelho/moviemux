import { avatarForVisibleName } from '../../modules/profile/avatar/visibleProjection';
import { badgeForVisibleName } from '../../modules/progression/utils/badgeProjection';
import { createError } from 'nuxt/server';

const idPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const root = `/rankings/${idPattern}`;
const scoped = new RegExp(
  `^${root}/(settings/admission|admission|waitlist|waitlist/${idPattern}/(?:approve|reject)|invitations/email|settings/share|settings/share/rotate)$`,
);
export const COLLECTION_SHARE_HEADER = 'X-MovieMux-Share';
const share = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export const validCollectionShareToken = (value: unknown): value is string =>
  typeof value === 'string' && share.test(value);

export type AdmissionOperation =
  | 'settings-read'
  | 'settings-write'
  | 'visitor-state'
  | 'queue-request'
  | 'queue-list'
  | 'queue-decision'
  | 'email-invite'
  | 'share-read'
  | 'share-rotate'
  | 'shared-state'
  | 'shared-request'
  | 'shared-join';

export function collectionAdmissionOperation(
  path: string,
  method: string,
): AdmissionOperation | undefined {
  if (path === '/rankings/shared/admission' && method === 'GET') return 'shared-state';
  if (path === '/rankings/shared/waitlist' && method === 'POST') return 'shared-request';
  if (path === '/rankings/shared/join' && method === 'POST') return 'shared-join';
  const route = scoped.exec(path)?.[1];
  if (route === 'settings/admission') {
    if (method === 'GET') return 'settings-read';
    if (method === 'PUT') return 'settings-write';
  }
  if (route === 'admission' && method === 'GET') return 'visitor-state';
  if (route === 'waitlist') {
    if (method === 'GET') return 'queue-list';
    if (method === 'POST') return 'queue-request';
  }
  if (route?.startsWith('waitlist/') && method === 'POST') return 'queue-decision';
  if (route === 'invitations/email' && method === 'POST') return 'email-invite';
  if (route === 'settings/share' && method === 'GET') return 'share-read';
  if (route === 'settings/share/rotate' && method === 'POST') return 'share-rotate';
}
export const collectionAdmissionBodyless = (op: AdmissionOperation) =>
  !['settings-write', 'email-invite', 'share-rotate'].includes(op);
export const collectionAdmissionShared = (op: AdmissionOperation) => op.startsWith('shared-');

export function invalidCollectionAdmission(): never {
  throw createError({
    status: 400,
    message: 'Invalid collection admission request',
    data: { code: 'ranking.invalid_admission' },
  });
}
export function collectionShareNotFound(): never {
  throw createError({
    status: 404,
    message: 'Collection unavailable',
    data: { code: 'ranking.not_found' },
  });
}
function unconfirmed(): never {
  throw createError({ status: 502, message: 'Unconfirmed collection admission response' });
}

// Accept only flat primitive fields and the expressly allowed badge object on queue reads.
// The scanner rejects duplicate decoded keys, unknown nested data and trailing tokens.
const stringToken = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
const whitespace = String.raw`[ \t\r\n]*`;
const fieldToken = new RegExp(
  `${whitespace}(${stringToken})${whitespace}:${whitespace}(${stringToken}|true|false|null|0|[1-9][0-9]*)${whitespace}`,
  'y',
);
interface Flat {
  [key: string]: string | boolean | number | null | Flat;
}
const badgeToken = new RegExp(`${whitespace}(${stringToken})${whitespace}:${whitespace}`, 'y');
function readObject(
  raw: string,
  offset: number,
  allowBadge = false,
): { value: Flat; end: number } | undefined {
  const start = /^[ \t\r\n]*\{/.exec(raw.slice(offset));
  if (!start) return;
  let pos = offset + start[0].length;
  const value: Flat = Object.create(null);
  while (Object.keys(value).length < (allowBadge ? 5 : 4)) {
    fieldToken.lastIndex = pos;
    const match = fieldToken.exec(raw);
    if (match?.[1] && match[2]) {
      const key: string = JSON.parse(match[1]);
      if (Object.hasOwn(value, key)) return;
      value[key] = JSON.parse(match[2]);
      pos = fieldToken.lastIndex;
    } else {
      if (!allowBadge) return;
      badgeToken.lastIndex = pos;
      const nested = badgeToken.exec(raw);
      if (
        !nested?.[1] ||
        JSON.parse(nested[1]) !== 'progression_badge' ||
        Object.hasOwn(value, 'progression_badge')
      )
        return;
      const badge = readObject(raw, badgeToken.lastIndex);
      if (!badge) return;
      value.progression_badge = badge.value;
      pos = badge.end;
      while (/[ \t\r\n]/.test(raw[pos] ?? '')) pos++;
    }
    if (raw[pos] === '}') return { value, end: pos + 1 };
    if (raw[pos++] !== ',') return;
  }
}
function fields(raw: string): Flat | undefined {
  if (Buffer.byteLength(raw, 'utf8') > 1024) return;
  const result = readObject(raw, 0);
  if (result && /^[ \t\r\n]*$/.test(raw.slice(result.end))) return result.value;
}
function exact(value: Flat | undefined, keys: string[]): value is Flat {
  return (
    !!value &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function admission(value: unknown): value is 'INVITATION' | 'APPROVAL' | 'OPEN' {
  return value === 'INVITATION' || value === 'APPROVAL' || value === 'OPEN';
}
export function collectionAdmissionBody(
  op: AdmissionOperation,
  raw?: string,
  contentType?: string,
): string | undefined {
  if (collectionAdmissionBodyless(op)) {
    if (raw) return invalidCollectionAdmission();
    return;
  }
  if (contentType !== 'application/json') return invalidCollectionAdmission();
  const v = fields(raw ?? '');
  if (
    op === 'settings-write' &&
    exact(v, ['admission', 'confirm']) &&
    admission(v.admission) &&
    v.confirm === true
  )
    return JSON.stringify({ admission: v.admission, confirm: true });
  if (op === 'share-rotate' && exact(v, ['confirm']) && v.confirm === true)
    return JSON.stringify({ confirm: true });
  if (op === 'email-invite' && exact(v, ['email']) && typeof v.email === 'string') {
    const email = v.email.trim().toLowerCase();
    if (
      email.length > 0 &&
      Array.from(email).length <= 100 &&
      !/[\p{Cc}\p{Cs}]/u.test(email) &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      return JSON.stringify({ email });
  }
  return invalidCollectionAdmission();
}

export function collectionAdmissionError(op: AdmissionOperation, status: number, raw: string) {
  const v = fields(raw);
  if (!exact(v, ['code'])) return;
  if (status === 404 && v.code === 'ranking.not_found') return v.code;
  if (status === 400 && v.code === 'ranking.invalid_admission') return v.code;
  if (
    status === 409 &&
    (op === 'queue-request' || op === 'shared-request') &&
    v.code === 'ranking.waitlist_full'
  )
    return v.code;
  if (
    status === 409 &&
    (op === 'queue-decision' || op === 'shared-join') &&
    v.code === 'ranking.membership_limit_reached'
  )
    return v.code;
  if (
    status === 503 &&
    (op === 'share-read' || op === 'share-rotate') &&
    v.code === 'ranking.share_unavailable'
  )
    return v.code;
}

function queue(raw: string) {
  if (Buffer.byteLength(raw, 'utf8') > 64 * 1024) return unconfirmed();
  const start = /^[ \t\r\n]*\[[ \t\r\n]*/.exec(raw);
  if (!start) return unconfirmed();
  let pos = start[0].length;
  const items = [];
  const ids = new Set<string>();
  while (raw[pos] !== ']') {
    if (items.length >= 50) return unconfirmed();
    const row = readObject(raw, pos, true);
    if (!row) return unconfirmed();
    const v = row.value;
    if (
      !(
        exact(v, ['request_id', 'display_name', 'requested_at']) ||
        exact(v, ['request_id', 'display_name', 'requested_at', 'progression_badge']) ||
        exact(v, ['request_id', 'display_name', 'requested_at', 'avatar_url']) ||
        exact(v, ['request_id', 'display_name', 'requested_at', 'progression_badge', 'avatar_url'])
      ) ||
      typeof v.request_id !== 'string' ||
      !new RegExp(`^${idPattern}$`).test(v.request_id) ||
      ids.has(v.request_id) ||
      !(
        v.display_name === null ||
        (typeof v.display_name === 'string' &&
          Array.from(v.display_name).length <= 120 &&
          !/[\p{Cc}\p{Cs}@]/u.test(v.display_name))
      ) ||
      typeof v.requested_at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        v.requested_at,
      ) ||
      !Number.isFinite(Date.parse(v.requested_at))
    )
      return unconfirmed();
    ids.add(v.request_id);
    const badge = badgeForVisibleName(v.progression_badge, v.display_name);
    const avatar = avatarForVisibleName(v.avatar_url, v.display_name);
    items.push({
      ...(badge ? { progression_badge: badge } : {}),
      ...(avatar ? { avatar_url: avatar } : {}),
      request_id: v.request_id,
      display_name: v.display_name,
      requested_at: v.requested_at,
    });
    pos = row.end;
    while (/[ \t\r\n]/.test(raw[pos] ?? '')) pos++;
    if (raw[pos] === ']') break;
    if (raw[pos++] !== ',') return unconfirmed();
    while (/[ \t\r\n]/.test(raw[pos] ?? '')) pos++;
    if (raw[pos] === ']') return unconfirmed();
  }
  if (!/^[ \t\r\n]*$/.test(raw.slice(pos + 1))) return unconfirmed();
  return items;
}

export function collectionAdmissionResponse(
  op: AdmissionOperation,
  status: number,
  raw: string,
  requestBody?: string,
): { status: number; data: unknown } {
  if (op === 'queue-request' || op === 'email-invite' || op === 'shared-request') {
    if (status !== 202 || raw !== '') return unconfirmed();
    return { status, data: null };
  }
  if (op === 'queue-decision' || op === 'shared-join') {
    if (status !== 204 || raw !== '') return unconfirmed();
    return { status, data: null };
  }
  if (status !== 200) return unconfirmed();
  if (op === 'queue-list') return { status, data: queue(raw) };
  const v = fields(raw);
  if (
    (op === 'settings-read' || op === 'settings-write') &&
    exact(v, ['admission', 'pending_count']) &&
    admission(v.admission) &&
    Number.isInteger(v.pending_count) &&
    typeof v.pending_count === 'number' &&
    v.pending_count >= 0 &&
    v.pending_count <= 50 &&
    (op !== 'settings-write' || fields(requestBody ?? '')?.admission === v.admission)
  )
    return { status, data: { admission: v.admission, pending_count: v.pending_count } };
  if (
    (op === 'visitor-state' || op === 'shared-state') &&
    exact(v, ['admission', 'state']) &&
    admission(v.admission) &&
    (v.state === 'MEMBER' || v.state === 'PENDING' || v.state === 'NONE')
  )
    return { status, data: { admission: v.admission, state: v.state } };
  if (
    (op === 'share-read' || op === 'share-rotate') &&
    exact(v, ['token']) &&
    validCollectionShareToken(v.token)
  )
    return { status, data: { token: v.token } };
  return unconfirmed();
}
