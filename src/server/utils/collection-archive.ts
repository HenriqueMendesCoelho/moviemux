import { createError } from 'nuxt/server';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/rankings/${uuid}/settings/archive$`);
export function collectionArchiveOperation(path: string, method: string) {
  return method === 'POST' && pattern.test(path);
}
export function invalidArchive(): never {
  throw createError({ status: 400, message: 'Invalid collection archive request' });
}
export function archiveBody(raw: string | undefined, contentType: string | undefined) {
  if (
    contentType !== 'application/json' ||
    !raw ||
    !/^\s*\{\s*"confirm"\s*:\s*true\s*\}\s*$/.test(raw)
  )
    invalidArchive();
  return '{"confirm":true}';
}
export function archiveResponse(status: number, data: unknown) {
  const v = data as { archived_at?: unknown } | null;
  if (
    status !== 200 ||
    !v ||
    typeof v.archived_at !== 'string' ||
    !Number.isFinite(Date.parse(v.archived_at))
  )
    throw createError({ status: 502, message: 'Unconfirmed collection archive' });
  return { status, data: { archived_at: v.archived_at } };
}
