/** Fixed own-account notification hints. Recommendation contents never use this transport. */
function record(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null
    ? (value as Record<string, unknown>)
    : null;
}

export function recommendationRealtimeEnabled(value: unknown): boolean {
  return value === true || value === 'true';
}

export function recommendationRealtimeEmpty(value: unknown): boolean {
  const data = record(value);
  return Boolean(data && Object.keys(data).length === 0);
}

export function recommendationRealtimeAck(value: unknown): boolean {
  const data = record(value);
  return Boolean(
    data && Object.keys(data).length === 1 && Object.hasOwn(data, 'ok') && data.ok === true,
  );
}

export function recommendationRealtimeUpstreamReady(value: unknown): boolean {
  const data = record(value);
  return Boolean(
    data &&
    Object.keys(data).length === 1 &&
    Object.hasOwn(data, 'connected') &&
    data.connected === true,
  );
}
