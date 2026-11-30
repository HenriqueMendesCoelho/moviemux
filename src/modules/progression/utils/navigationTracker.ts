import { navigationForRoute, type Navigation } from './progressionContract';
type Route = Parameters<typeof navigationForRoute>[0];
function identity(action: Navigation | undefined) {
  return action && JSON.stringify(action);
}
function isStartupResolver(route: Route) {
  return route.name === 'login' || route.name === 'collection-start';
}

/** One tracker per hydrated app. Initialization is deliberately read-only. */
export function createProgressionNavigationTracker(
  send: (action: Navigation) => void,
  canAward: () => boolean,
) {
  let initialized = false;
  let startupResolving = false;
  let last: string | undefined;
  return {
    seed(route: Route) {
      if (initialized) return;
      initialized = true;
      startupResolving = isStartupResolver(route);
      last = identity(navigationForRoute(route));
    },
    transition(route: Route, failed = false) {
      if (!initialized || failed) return;
      const action = navigationForRoute(route);
      const key = identity(action);
      // Login/initial preferred collection can resolve asynchronously after mount.
      // Its destination is still the first view, not a deliberate exploration.
      if (startupResolving) {
        last = key;
        startupResolving = isStartupResolver(route);
        return;
      }
      if (key === last) return;
      last = key;
      if (action && canAward()) send(action);
    },
  };
}
