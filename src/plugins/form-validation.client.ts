import { installNativeConstraintFeedback } from '~/core/validation/nativeConstraints';

export default defineNuxtPlugin((app) => {
  const dispose = installNativeConstraintFeedback(document, (key) => app.$i18n.t(key));
  if (import.meta.hot) import.meta.hot.dispose(dispose);
});
