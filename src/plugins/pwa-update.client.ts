import { createPwaUpdateController } from '~/core/pwa/UpdateController';

export default defineNuxtPlugin((app) => {
  const controller = createPwaUpdateController(window);
  app.vueApp.onUnmount(controller.dispose);
  if (import.meta.hot) import.meta.hot.dispose(controller.dispose);
  return { provide: { pwaUpdate: controller } };
});
