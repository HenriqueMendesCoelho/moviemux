import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import { navigationForRoute } from '~/modules/progression/utils/progressionContract';
import { useUserStore } from '~/core/stores/UserStore';

export default defineNuxtPlugin((app) => {
  const router = useRouter();
  const session = useUserStore();
  const store = useProgressionStore();
  let last: string | undefined;
  let mounted = false;
  const record = (route: Parameters<typeof navigationForRoute>[0]) => {
    const action = navigationForRoute(route);
    const key = action && JSON.stringify(action);
    if (key === last) return;
    last = key;
    if (!action || document.visibilityState !== 'visible' || !session.user.isLoged) return;
    void app.runWithContext(() => store.navigate(action));
  };
  app.hook('app:mounted', () => {
    mounted = true;
    record(router.currentRoute.value);
  });
  router.afterEach((to, _from, failure) => {
    if (mounted && !failure) record(to);
  });
});
