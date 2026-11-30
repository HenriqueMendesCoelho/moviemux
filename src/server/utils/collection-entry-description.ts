import { createError } from 'nuxt/server';
import {
  isValidEntryDescription,
  normalizeEntryDescription,
} from '../../modules/ranking/utils/entryDescription';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const endpoint = new RegExp(`^/rankings/${uuid}/entries/${uuid}/description$`);
export function entryDescriptionOperation(path: string, method: string) {
  return method === 'PUT' && endpoint.test(path);
}
export function invalidEntryDescription(): never {
  throw createError({ status: 400, message: 'Invalid collection entry description' });
}
const string = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
const space = String.raw`[ \t\r\n]*`;
const bodyPattern = new RegExp(
  `^${space}\\{${space}(${string})${space}:${space}(${string}|null)${space}\\}${space}$`,
);
function parse(raw: string | undefined): { entry_description: string | null } | undefined {
  if (!raw || Buffer.byteLength(raw, 'utf8') > 8192) return undefined;
  const m = bodyPattern.exec(raw);
  if (!m || JSON.parse(m[1]!) !== 'entry_description') return undefined;
  const note: unknown = JSON.parse(m[2]!);
  if (!(note === null || (typeof note === 'string' && isValidEntryDescription(note))))
    return undefined;
  return { entry_description: typeof note === 'string' ? normalizeEntryDescription(note) : null };
}
export function entryDescriptionBody(raw: string | undefined, contentType: string | undefined) {
  const body = parse(raw);
  if (contentType !== 'application/json' || !body) return invalidEntryDescription();
  return JSON.stringify(body);
}
export function entryDescriptionResponse(status: number, raw: string) {
  const body = parse(raw);
  if (status !== 200 || !body)
    throw createError({ status: 502, message: 'Unconfirmed collection entry description' });
  return { status, data: body };
}
