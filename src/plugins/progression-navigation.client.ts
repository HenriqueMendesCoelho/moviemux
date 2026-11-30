import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import { createProgressionNavigationTracker } from '~/modules/progression/utils/navigationTracker';
import { useUserStore } from '~/core/stores/UserStore';

export default defineNuxtPlugin((app) => {
  const router = useRouter();
  const session = useUserStore();
  const store = useProgressionStore();
  const tracker = createProgressionNavigationTracker(
    (action) => {
      void app.runWithContext(() => store.navigate(action));
    },
    () => document.visibilityState === 'visible' && session.user.isLoged,
  );
  app.hook('app:mounted', () => tracker.seed(router.currentRoute.value));
  router.afterEach((to, _from, failure) => tracker.transition(to, Boolean(failure)));
});
