import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
export type FilmCardDensity = 'comfortable' | 'compact';
const valid = (value: unknown): value is FilmCardDensity =>
  value === 'comfortable' || value === 'compact';
const key = (account: string) => `moviemux:film-card-density:${account}`;
const eventName = 'mm:film-card-density';
export function readFilmCardDensity(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  account: string,
  legacyCollection?: string,
): FilmCardDensity {
  if (!account) return 'comfortable';
  try {
    const stored = storage.getItem(key(account));
    if (valid(stored)) return stored;
    if (stored === null && legacyCollection) {
      const legacy = JSON.parse(
        storage.getItem(`moviemux:collection-view:${account}:${legacyCollection}`) || 'null',
      )?.density;
      if (valid(legacy)) {
        try {
          storage.setItem(key(account), legacy);
        } catch {
          /* preference degrades locally */
        }
        return legacy;
      }
    }
  } catch {
    /* unavailable or invalid local preference */
  }
  return 'comfortable';
}
export function writeFilmCardDensity(
  storage: Pick<Storage, 'setItem'>,
  account: string,
  value: FilmCardDensity,
) {
  if (!account || !valid(value)) return;
  try {
    storage.setItem(key(account), value);
  } catch {
    /* optional local preference */
  }
}
export function useFilmCardDensity(legacyCollection?: () => string) {
  const user = useUserStore();
  const account = computed(() => (user.user?.isLoged && user.user.id ? user.user.id : ''));
  const value = ref<FilmCardDensity>('comfortable');
  let mounted = false;
  function restore() {
    if (!mounted || !account.value) {
      value.value = 'comfortable';
      return;
    }
    try {
      value.value = readFilmCardDensity(window.localStorage, account.value, legacyCollection?.());
    } catch {
      value.value = 'comfortable';
    }
  }
  function receive(event: Event) {
    const detail = (event as CustomEvent<{ account: string; density: unknown }>).detail;
    if (account.value && detail?.account === account.value && valid(detail.density))
      value.value = detail.density;
  }
  function receiveStorage(event: StorageEvent) {
    if (event.key === key(account.value) || event.key === null) restore();
  }
  onMounted(() => {
    mounted = true;
    restore();
    window.addEventListener(eventName, receive);
    window.addEventListener('storage', receiveStorage);
  });
  onActivated(restore);
  onBeforeUnmount(() => {
    mounted = false;
    window.removeEventListener(eventName, receive);
    window.removeEventListener('storage', receiveStorage);
  });
  watch([account, () => legacyCollection?.()], restore, { flush: 'sync' });
  return computed<FilmCardDensity>({
    get: () => value.value,
    set(density) {
      if (!mounted || !valid(density) || !account.value) return;
      value.value = density;
      try {
        writeFilmCardDensity(window.localStorage, account.value, density);
      } catch {
        /* local state still usable */
      }
      window.dispatchEvent(
        new CustomEvent(eventName, { detail: { account: account.value, density } }),
      );
    },
  });
}
