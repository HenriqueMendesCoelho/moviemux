export function discordDiagnostics(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid diagnostics');
  const v = value as Record<string, unknown>;
  if (typeof v.configured !== 'boolean' || typeof v.dispatch_enabled !== 'boolean')
    throw new Error('Invalid diagnostics');
  const count = (x: unknown) => {
    if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0)
      throw new Error('Invalid diagnostic count');
    return x;
  };
  return {
    configured: v.configured,
    dispatch_enabled: v.dispatch_enabled,
    pending_count: count(v.pending_count),
    exhausted_count: count(v.exhausted_count),
    reserved_count: count(v.reserved_count),
  };
}
