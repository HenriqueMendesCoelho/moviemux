import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
const browse = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/ranking/services/CollectionLibraryService', () => ({
  default: { browse },
}));
import Cover from '../../src/modules/ranking/components/CollectionCover.vue';
const id = '11111111-1111-4111-8111-111111111111';
afterEach(() => {
  vi.unstubAllGlobals();
  browse.mockReset();
});
test('loads recent posters only when visible and stays decorative', async () => {
  let visible: () => void = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IntersectionObserverCallback) {
        visible = () =>
          cb(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { tmdbImageBase: 'https://image.tmdb.org/t/p' },
  }));
  browse.mockResolvedValue({
    items: [
      { url_image: '/one.jpg' },
      { url_image: '/two.jpg' },
      { url_image: '/one.jpg' },
      { url_image: null },
      { url_image: 'https://invalid.example/dummy.jpg' },
    ],
  });
  const w = mount(Cover, { props: { collectionId: id, generation: 'one' } });
  expect(browse).not.toHaveBeenCalled();
  expect(w.find('.cover-icon').exists()).toBe(true);
  visible();
  await flushPromises();
  expect(browse).toHaveBeenCalledWith(
    id,
    { sort: 'ADDED_DESC', page: 1, size: 6 },
    expect.any(AbortSignal),
  );
  expect(w.findAll('img').map((x) => x.attributes('src'))).toEqual([
    'https://image.tmdb.org/t/p/w342/one.jpg',
    'https://image.tmdb.org/t/p/w342/two.jpg',
  ]);
  expect(w.attributes('aria-hidden')).toBe('true');
  await w.findAll('img')[0]!.trigger('error');
  expect(w.findAll('img')).toHaveLength(1);
  w.unmount();
});
