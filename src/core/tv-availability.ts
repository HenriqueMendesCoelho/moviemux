/** Installation-wide, explicitly enabled TV capability. Never infer provider readiness. */
export function isTvEnabled(value: unknown): boolean {
  return value === true || value === 'true';
}

const tvPageNames = new Set(['tv-collections', 'tv-collection', 'tv-entry']);
export function isTvPage(route: { path?: unknown; name?: unknown }): boolean {
  return (
    (typeof route.name === 'string' && tvPageNames.has(route.name)) ||
    (typeof route.path === 'string' && /^\/tv(?:\/|$)/i.test(route.path))
  );
}
