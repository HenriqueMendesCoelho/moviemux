import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { afterEach, expect, test, vi } from 'vitest';
import BoardLinks from '~/core/layout/app-with-nav/SidebarRouteButtons.vue';
import en from '../../i18n/locales/en';
import pt from '../../i18n/locales/pt-BR';
import { useRuntimeConfig } from './nuxt-stubs';

const auth = vi.hoisted(() => ({ isAdmin: false, user: { isLoged: true } }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => auth }));
vi.stubGlobal('useRoute', () => ({ path: '/movies/collections' }));
afterEach(() => vi.stubGlobal('useRuntimeConfig', useRuntimeConfig));

test.each([
  ['pt-BR', pt, ['Coleções', 'Descobrir', 'Coleções de séries']],
  ['en', en, ['Collections', 'Discover', 'TV collections']],
] as const)(
  'retains shared links and locales in %s, retired links only when off',
  (locale, messages, labels) => {
    for (const active of [false, true]) {
      for (const tvEnabled of [undefined, false, true]) {
        vi.stubGlobal('useRuntimeConfig', () => ({
          public: { legacyFilmHandoffEnabled: active, tvEnabled },
        }));
        for (const admin of [false, true]) {
          auth.isAdmin = admin;
          const wrapper = mount(BoardLinks, {
            global: {
              plugins: [createI18n({ legacy: false, locale, messages: { [locale]: messages } })],
              stubs: {
                NuxtLink: { props: ['to'], template: '<a :data-route="to.name"><slot /></a>' },
              },
            },
          });
          const names = wrapper.findAll('a').map((node) => node.attributes('data-route'));
          expect(names).toEqual([
            ...(tvEnabled ? ['tv-collections'] : []),
            'collection-start',
            ...(!active ? ['home'] : []),
            'movie-discover',
            'movie-watchlist-list',
            'retrospective',
            'recommendations',
            'friends',
            ...(!active ? ['movie-charts', 'add'] : ['collection-statistics-start']),
            ...(admin ? ['adm'] : []),
          ]);
          expect(wrapper.get('[data-route="collection-start"]').text()).toBe(labels[0]);
          expect(wrapper.get('[data-route="movie-discover"]').text()).toBe(labels[1]);
          if (tvEnabled)
            expect(wrapper.get('[data-route="tv-collections"]').text()).toBe(labels[2]);
          else expect(wrapper.find('[data-route="tv-collections"]').exists()).toBe(false);
          wrapper.unmount();
        }
      }
    }
  },
);

test('statistics uses the active collection instead of the global directory', () => {
  const collection = '11111111-1111-4111-8111-111111111111';
  vi.stubGlobal('useRoute', () => ({
    path: `/movies/collections/${collection}/films/22222222-2222-4222-8222-222222222222`,
  }));
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { legacyFilmHandoffEnabled: true } }));
  const wrapper = mount(BoardLinks, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        NuxtLink: {
          props: ['to'],
          template: '<a :data-route="to.name" :data-collection="to.params?.rankingId"><slot /></a>',
        },
      },
    },
  });
  expect(wrapper.get('[data-route="collection-statistics"]').attributes('data-collection')).toBe(
    collection,
  );
  expect(wrapper.get('[data-route="collection-start"]').classes()).toContain(
    'mm-nav-context-active',
  );
  expect(wrapper.get('[data-route="collection-start"]').attributes('aria-current')).toBe(
    'location',
  );
  wrapper.unmount();
  vi.stubGlobal('useRoute', () => ({ path: '/movies/collections' }));
});

test('collection statistics keeps the statistics destination distinct from collection navigation', () => {
  vi.stubGlobal('useRoute', () => ({
    path: '/movies/collections/11111111-1111-4111-8111-111111111111/statistics',
  }));
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { legacyFilmHandoffEnabled: true } }));
  const wrapper = mount(BoardLinks, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: { NuxtLink: { props: ['to'], template: '<a :data-route="to.name"><slot /></a>' } },
    },
  });
  expect(wrapper.get('[data-route="collection-start"]').classes()).not.toContain(
    'mm-nav-context-active',
  );
  expect(wrapper.get('[data-route="collection-start"]').attributes('aria-current')).toBeUndefined();
  wrapper.unmount();
  vi.stubGlobal('useRoute', () => ({ path: '/movies/collections' }));
});

test('private recommendation link is absent when signed out', () => {
  auth.user.isLoged = false;
  const wrapper = mount(BoardLinks, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: { NuxtLink: { props: ['to'], template: '<a :data-route="to.name"><slot /></a>' } },
    },
  });
  expect(wrapper.find('[data-route="recommendations"]').exists()).toBe(false);
  expect(wrapper.find('[data-route="friends"]').exists()).toBe(false);
  wrapper.unmount();
  auth.user.isLoged = true;
});
