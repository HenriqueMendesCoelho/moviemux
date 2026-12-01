import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useRuntimeConfig } from './nuxt-stubs';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import RecommendMediaButton from '../../src/modules/recommendations/components/RecommendMediaButton.vue';
import {
  recommendationPoster,
  recommendationTitle,
} from '../../src/modules/recommendations/utils/mediaSnapshot';
const mock = vi.hoisted(() => ({ recipients: vi.fn(), send: vi.fn() }));
vi.mock('../../src/modules/recommendations/service', () => ({ RecommendationService: mock }));
const peer = {
  recipient_id: '10000000-0000-4000-8000-000000000001',
  display_name: 'Synthetic Peer',
  avatar_url: null,
  progression_badge: null,
};
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const store = useUserStore();
  store.user.isLoged = true;
  store.user.generation = 'fixture';
  mock.recipients.mockReset().mockResolvedValue({ items: [peer], next_cursor: null });
  mock.send.mockReset().mockResolvedValue({});
});
afterEach(() => vi.stubGlobal('useRuntimeConfig', useRuntimeConfig));
function component(mediaType: 'MOVIE' | 'TV' = 'MOVIE') {
  return mount(RecommendMediaButton, {
    props: {
      mediaType,
      tmdbId: 123,
      title: 'Synthetic Movie',
      poster: 'https://image.tmdb.org/t/p/w342/cover.jpg',
    },
    global: {
      plugins: [pinia],
      stubs: {
        BaseModal: { template: '<div><slot /></div>' },
        NuxtLink: { template: '<a><slot /></a>' },
      },
    },
  });
}
test('public snapshots strip external or path-like artwork and bound text', () => {
  expect(recommendationPoster('https://image.tmdb.org/t/p/original/abc.jpg')).toBe('/abc.jpg');
  expect(recommendationPoster('/picture.webp')).toBe('/picture.webp');
  for (const wrong of [
    'https://other.example/abc.jpg',
    '/../a.jpg',
    '/abc.jpg?token=x',
    '//image.tmdb.org/t/p/original/abc.jpg',
  ])
    expect(recommendationPoster(wrong)).toBeNull();
  expect(Array.from(recommendationTitle('🎞'.repeat(160)))).toHaveLength(150);
});
test('authenticated explicit eligible recipient sends only bounded public snapshot', async () => {
  const w = component();
  expect(mock.recipients).not.toHaveBeenCalled();
  await w.get('.mm-recommend-media').trigger('click');
  await flushPromises();
  expect(mock.recipients).toHaveBeenCalledTimes(1);
  expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined();
  await w.get('input[type=radio]').setValue();
  await w.get('textarea').setValue('  Veja depois  ');
  await w.get('form').trigger('submit.prevent');
  await flushPromises();
  expect(mock.send).toHaveBeenCalledExactlyOnceWith({
    recipient_id: peer.recipient_id,
    media_type: 'MOVIE',
    tmdb_id: 123,
    title: 'Synthetic Movie',
    poster_path: '/cover.jpg',
    message: 'Veja depois',
  });
  expect(w.find('form').exists()).toBe(false);
  w.unmount();
});
test('ambiguous write never retries automatically or allows a second submit', async () => {
  mock.send.mockRejectedValue(new Error('offline'));
  const w = component();
  await w.get('.mm-recommend-media').trigger('click');
  await flushPromises();
  await w.get('input[type=radio]').setValue();
  await w.get('form').trigger('submit.prevent');
  await flushPromises();
  expect(w.get('[role=alert]').exists()).toBe(true);
  expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined();
  await w.get('form').trigger('submit.prevent');
  await flushPromises();
  expect(mock.send).toHaveBeenCalledTimes(1);
  w.unmount();
});
test('signed-out and stale generation do not show peer identities', async () => {
  const w = component();
  let finish: (v: unknown) => void = () => {};
  mock.recipients.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await w.get('.mm-recommend-media').trigger('click');
  useUserStore().user.generation = 'new';
  finish({ items: [peer], next_cursor: null });
  await flushPromises();
  expect(w.find('form').exists()).toBe(false);
  useUserStore().user.isLoged = false;
  await flushPromises();
  expect(w.find('.mm-recommend-media').exists()).toBe(false);
  w.unmount();
});

test.each([undefined, false, 'false', 'yes', 1])(
  'TV compose stays unavailable for %s while movie compose remains visible',
  (tvEnabled) => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { tvEnabled } }));
    const series = component('TV');
    const movie = component('MOVIE');
    expect(series.find('.mm-recommend-media').exists()).toBe(false);
    expect(movie.find('.mm-recommend-media').exists()).toBe(true);
    expect(mock.recipients).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    series.unmount();
    movie.unmount();
  },
);
test.each([true, 'true'])(
  'explicit TV flag allows normal authorized compose for %s',
  async (tvEnabled) => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { tvEnabled } }));
    const series = component('TV');
    await series.get('.mm-recommend-media').trigger('click');
    await flushPromises();
    expect(mock.recipients).toHaveBeenCalledOnce();
    await series.get('input[type=radio]').setValue();
    await series.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(mock.send).toHaveBeenCalledWith(expect.objectContaining({ media_type: 'TV' }));
    series.unmount();
  },
);

test('empty recipient list explicitly links to private eligible friendship candidates', async () => {
  mock.recipients.mockResolvedValue({ items: [], next_cursor: null });
  const w = component();
  await w.get('.mm-recommend-media').trigger('click');
  await flushPromises();
  expect(w.get('.mm-recommend-empty-friends').text()).toContain(
    'Você ainda não tem amigos aceitos',
  );
  expect(w.get('.mm-recommend-empty-friends a').text()).toContain('Encontrar amigos');
  expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined();
  expect(mock.send).not.toHaveBeenCalled();
  w.unmount();
});
