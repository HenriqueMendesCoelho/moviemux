import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import messages from '../../i18n/locales/en/public-collection.json';
const directory = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/ranking/services/PublicCollectionService', () => ({
  default: { directory },
}));
vi.mock('~/core/i18n/LanguageSelector.vue', () => ({ default: { template: '<span/>' } }));
import View from '../../src/modules/ranking/views/PublicCollectionDirectoryView.vue';
const id = 'abcdefab-2222-4222-8222-222222222222';
const second = 'dddddddd-2222-4222-8222-222222222222';
let wrapper: VueWrapper | undefined;
function view() {
  wrapper = mount(View, {
    global: {
      plugins: [
        createI18n({
          legacy: false,
          locale: 'en',
          messages: { en: { publicCollection: messages, catalog: { clearSearch: 'Clear' } } },
        }),
      ],
      stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' } },
    },
  });
  return wrapper;
}
beforeEach(() => directory.mockReset());
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});
test('separate public directory searches and pages minimal readable links', async () => {
  directory
    .mockResolvedValueOnce({
      items: [{ ranking_id: id, ranking_name: 'Public Cinema' }],
      next_cursor: id,
    })
    .mockResolvedValueOnce({
      items: [{ ranking_id: second, ranking_name: 'Second' }],
      next_cursor: null,
    })
    .mockResolvedValueOnce({ items: [], next_cursor: null });
  const w = view();
  await flushPromises();
  expect(w.text()).toContain('Public Cinema');
  expect(w.get(`a[href="/public/movies/collections/${id}"]`).text()).toBe(messages.view);
  expect(w.get(`a[href="/movies/collections/${id}/join"]`).text()).toBe(messages.join);
  await w
    .findAll('button')
    .find((b) => b.text() === messages.more)!
    .trigger('click');
  await flushPromises();
  expect(w.text()).toContain('Second');
  expect(directory).toHaveBeenLastCalledWith('', id, expect.any(AbortSignal));
  await w.get('input').setValue('new public');
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(directory).toHaveBeenLastCalledWith('new public', null, expect.any(AbortSignal));
  expect(w.text()).toContain(messages.discoverEmpty);
  expect(w.text()).not.toContain('Public Cinema');
});
test('search aborts stale directory result', async () => {
  const first = Promise.withResolvers<unknown>();
  directory
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ items: [], next_cursor: null });
  const w = view();
  await w.get('input').setValue('new');
  await w.get('form').trigger('submit');
  await flushPromises();
  first.resolve({ items: [{ ranking_id: id, ranking_name: 'Stale old' }], next_cursor: null });
  await flushPromises();
  expect(w.text()).not.toContain('Stale old');
  expect((directory.mock.calls[0]![2] as AbortSignal).aborted).toBe(true);
});
