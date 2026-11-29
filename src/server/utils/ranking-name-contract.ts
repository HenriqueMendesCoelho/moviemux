import { createError } from 'nuxt/server';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const pathPattern = new RegExp(`^/rankings/${uuid}/settings/name$`);
const invalidCode = 'ranking.invalid_name';
const notFoundCode = 'ranking.not_found';
const token = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
const ws = String.raw`[ \t\r\n]*`;
// Exactly one decoded string field; duplicate keys, extras and trailing tokens never parse.
const oneStringField = new RegExp(`^${ws}\\{${ws}(${token})${ws}:${ws}(${token})${ws}\\}${ws}$`);
export const RANKING_NAME_BODY_LIMIT = 4096;
type Operation = 'read' | 'write';

export function rankingNameOperation(path: string, method: string): Operation | undefined {
  if (!pathPattern.test(path)) return undefined;
  if (method === 'GET') return 'read';
  if (method === 'PUT') return 'write';
  return undefined;
}
export function invalidNameSettings(): never {
  throw createError({
    status: 400,
    message: 'Invalid name settings',
    data: { code: invalidCode },
  });
}
function field(raw: string, key: string): string | undefined {
  if (Buffer.byteLength(raw, 'utf8') > RANKING_NAME_BODY_LIMIT) return undefined;
  const m = oneStringField.exec(raw);
  return m?.[1] && m[2] && m[0].length === raw.length && JSON.parse(m[1]) === key
    ? (JSON.parse(m[2]) as string)
    : undefined;
}
function name(raw: string): string | undefined {
  const value = field(raw, 'name');
  if (typeof value !== 'string') return undefined;
  if (
    Array.from(value).some((c) => {
      const cp = c.codePointAt(0)!;
      return cp < 32 || (cp >= 127 && cp <= 159) || (cp >= 0xd800 && cp <= 0xdfff);
    })
  )
    return undefined;
  const trimmed = value.trim();
  return Array.from(trimmed).length >= 1 && Array.from(trimmed).length <= 120 ? trimmed : undefined;
}
function nullableName(raw: string): string | null | undefined {
  if (/^\s*\{\s*"name"\s*:\s*null\s*\}\s*$/.test(raw)) return null;
  return name(raw);
}
export function rankingNameBody(operation: Operation, body?: string, contentType?: string) {
  if (operation === 'read') {
    if (body) return invalidNameSettings();
    return undefined;
  }
  const value = contentType === 'application/json' ? name(body ?? '') : undefined;
  if (!value) return invalidNameSettings();
  return JSON.stringify({ name: value });
}
export function rankingNameError(status: number, raw: string) {
  const code = field(raw, 'code');
  if (status === 400 && code === invalidCode) return code;
  if (status === 404 && code === notFoundCode) return code;
  return undefined;
}
export function rankingNameResponse(
  operation: Operation,
  status: number,
  raw: string,
  requestBody?: string,
) {
  const value = nullableName(raw);
  if (
    status !== 200 ||
    value === undefined ||
    (operation === 'write' && name(requestBody ?? '') !== value)
  )
    throw createError({
      status: 502,
      message: 'Unconfirmed name settings',
    });
  return { status: 200, data: { name: value } };
}
