import { createError } from 'nuxt/server';
const path = '/user/movie-collection-preference';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const valuePattern = new RegExp('^\\s*\\{\\s*"ranking_id"\\s*:\\s*"(' + uuid + ')"\\s*\\}\\s*$');
type Operation = 'GET' | 'PUT' | 'DELETE';
export function preferenceOperation(url: string, method: string): Operation | undefined {
  return url === path && ['GET', 'PUT', 'DELETE'].includes(method)
    ? (method as Operation)
    : undefined;
}
export function invalidPreference(): never {
  throw createError({ status: 400, message: 'Invalid collection preference' });
}
function id(body?: string) {
  return valuePattern.exec(body ?? '')?.[1]?.toLowerCase();
}
export function preferenceBody(method: Operation, body?: string, contentType?: string) {
  if (method !== 'PUT') {
    if (body) invalidPreference();
    return undefined;
  }
  const ranking_id = id(body);
  if (contentType !== 'application/json' || !ranking_id) invalidPreference();
  return JSON.stringify({ ranking_id });
}
export function preferenceResponse(
  method: Operation,
  status: number,
  raw: string,
  request?: string,
) {
  const failed = () => {
    throw createError({ status: 502, message: 'Unconfirmed collection preference' });
  };
  if (method === 'DELETE') {
    if (status !== 204 || raw) return failed();
    return { status: 204, data: null };
  }
  const ranking_id = /^\s*\{\s*"ranking_id"\s*:\s*null\s*\}\s*$/.test(raw) ? null : id(raw);
  if (
    status !== 200 ||
    ranking_id === undefined ||
    (method === 'PUT' && ranking_id !== id(request))
  )
    return failed();
  return { status: 200, data: { ranking_id } };
}
