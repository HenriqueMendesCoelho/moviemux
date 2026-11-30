export function isNeutralCollectionRoute(route: {
  name?: unknown;
  path?: unknown;
  meta?: unknown;
}): boolean {
  // Routes with a malformed ID or trailing slash still render the anonymous
  // unavailable state, not a session bootstrap. Only this named page bypasses it.
  return (
    ['public-collection', 'shared-collection', 'public-collection-directory'].includes(
      String(route.name),
    ) &&
    typeof route.meta === 'object' &&
    route.meta !== null &&
    'publicCollection' in route.meta &&
    route.meta.publicCollection === true &&
    typeof route.path === 'string' &&
    ((route.name === 'public-collection' &&
      /^\/public\/movies\/collections\/[^/?#]+\/?$/.test(route.path)) ||
      (route.name === 'shared-collection' && route.path === '/movies/collections/shared') ||
      (route.name === 'public-collection-directory' && route.path === '/public/movies/collections'))
  );
}
