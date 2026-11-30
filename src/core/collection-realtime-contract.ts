/** Fixed collection realtime protocol; never accepts arbitrary room names or rating payloads. */
const collectionUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function collectionRealtimeId(value: unknown): string | null {
  return typeof value === 'string' && collectionUuid.test(value) ? value : null;
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function collectionRealtimeScope(value: unknown): string | null {
  const v = record(value);
  return v && Object.keys(v).length === 1 && Object.hasOwn(v, 'collection_id')
    ? collectionRealtimeId(v.collection_id)
    : null;
}
export function collectionRealtimeAck(value: unknown): boolean {
  const v = record(value);
  return Boolean(v && Object.keys(v).length === 1 && v.ok === true);
}
export function collectionRealtimeEmpty(value: unknown): boolean {
  const v = record(value);
  return Boolean(v && Object.keys(v).length === 0);
}
