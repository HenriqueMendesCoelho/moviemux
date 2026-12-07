import { beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { useUserStore } from '../../../core/stores/UserStore';
import TvView from '../TvView.vue';
import MediaScorePicker from '../../../core/components/MediaScorePicker.vue';
import { readFilmCardDensity } from '../../../core/composables/useFilmCardDensity';
const api = vi.hoisted(() => ({
  get: vi.fn(),
  entries: vi.fn(),
  search: vi.fn(),
  add: vi.fn(),
}));
vi.mock('../api', () => ({ tvApi: api }));
const c = '11111111-1111-4111-8111-111111111111';
const c2 = '22222222-2222-4222-8222-222222222222';
const e = '33333333-3333-4333-8333-333333333333';
const series = {
  tmdb_id: 1,
  name: 'QA Series',
  original_name: null,
  poster_path: null,
  backdrop_path: null,
  first_air_date: null,
};
let pinia: ReturnType<typeof createPinia>;
const route = reactive({ path: '/tv/collections/' + c, params: { collectionId: c } });
const push = vi.fn();
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const user = useUserStore();
  user.user.id = c;
  user.user.isLoged = true;
  user.user.generation = 'fixture';
  localStorage.clear();
  route.path = '/tv/collections/' + c;
  route.params.collectionId = c;
  push.mockReset();
  vi.stubGlobal('useRoute', () => route);
  vi.stubGlobal('useRouter', () => ({ push }));
  api.get.mockReset().mockResolvedValue({
    collection_id: c,
    name: 'QA Collection',
    visibility: 'PRIVATE',
    admission: 'OPEN',
    owned: true,
    capabilities: [],
    member_count: 2,
  });
  api.entries.mockReset().mockResolvedValue({
    items: [{ ...series, entry_id: e, series_id: e }],
    next_cursor: null,
  });
  api.search.mockReset().mockResolvedValue({
    items: [{ ...series, tmdb_id: 2, name: 'Search result' }],
    page: 1,
    total_pages: 2,
  });
  api.add.mockReset().mockResolvedValue({ ...series, entry_id: e, series_id: e });
});
function component() {
  return mount(TvView, {
    global: {
      plugins: [pinia],
      stubs: {
        BaseContainerMain: { template: '<main><slot /></main>' },
        BaseConfirmDialog: true,
        RecommendMediaButton: {
          props: ['mediaType'],
          template: '<i :data-media-type="mediaType" />',
        },
      },
    },
  });
}
async function openSearch(w: ReturnType<typeof component>) {
  const open = w.findAll('button').find((b) => b.text() === 'Adicionar série')!;
  expect(open).toBeDefined();
  await open.trigger('click');
}
test('collection and result density use the film preference; deliberately submitted typed search', async () => {
  const w = component();
  await flushPromises();
  expect(w.find('.mm-poster-fallback').exists()).toBe(true);
  expect(w.get('[data-media-type]').attributes('data-media-type')).toBe('TV');
  await w.get('.mm-density-toggle').trigger('click');
  expect(w.get('.mm-film-grid').classes()).toContain('mm-compact');
  expect(readFilmCardDensity(localStorage, c)).toBe('compact');
  await openSearch(w);
  await w.get('input[type=search]').setValue('alpha');
  expect(api.search).not.toHaveBeenCalled();
  await w.get('form.mm-browse-toolbar').trigger('submit');
  await flushPromises();
  expect(api.search).toHaveBeenCalledExactlyOnceWith('alpha', 'pt-BR', 1);
  expect(w.findAll('.mm-film-grid').every((g) => g.classes().includes('mm-compact'))).toBe(true);
  expect(w.text()).toContain('Search result');
  await w.get('input[type=search]').setValue('draft');
  api.search.mockResolvedValueOnce({ items: [], page: 2, total_pages: 2 });
  await w.get('button[aria-label="Próxima página"]').trigger('click');
  await flushPromises();
  expect(api.search).toHaveBeenLastCalledWith('alpha', 'pt-BR', 2);
  w.unmount();
});
test('clearing or switching scope rejects stale search results and duplicate submit', async () => {
  const w = component();
  await flushPromises();
  await openSearch(w);
  let resolve!: (value: unknown) => void;
  api.search.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await w.get('input[type=search]').setValue('alpha');
  await w.get('form.mm-browse-toolbar').trigger('submit');
  await w.get('form.mm-browse-toolbar').trigger('submit');
  expect(api.search).toHaveBeenCalledTimes(1);
  await w.get('button[aria-label="Limpar busca"]').trigger('click');
  resolve({ items: [{ ...series, name: 'stale data' }], page: 1, total_pages: 3 });
  await flushPromises();
  expect(w.text()).not.toContain('stale data');
  expect(api.search).toHaveBeenCalledTimes(1);
  api.search.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await w.get('input[type=search]').setValue('bravo');
  await w.get('form.mm-browse-toolbar').trigger('submit');
  route.params.collectionId = c2;
  route.path = '/tv/collections/' + c2;
  await flushPromises();
  resolve({ items: [{ ...series, name: 'stale scope' }], page: 1, total_pages: 3 });
  await flushPromises();
  expect(w.text()).not.toContain('stale scope');
  expect(w.find('input[type=search]').exists()).toBe(false);
  w.unmount();
});
test('shared score picker preserves zero, optional deselection and disabled state', async () => {
  const w = mount(MediaScorePicker, { props: { modelValue: 0, label: 'Score' } });
  expect(w.findAll('button')).toHaveLength(11);
  expect(w.findAll('button')[0]!.attributes('aria-pressed')).toBe('true');
  await w.findAll('button')[0]!.trigger('click');
  expect(w.emitted('update:modelValue')).toEqual([[0]]);
  await w.setProps({ allowDeselect: true });
  await w.findAll('button')[0]!.trigger('click');
  expect(w.emitted('update:modelValue')).toEqual([[0], [null]]);
  await w.setProps({ disabled: true });
  await w.findAll('button')[10]!.trigger('click');
  expect(w.emitted('update:modelValue')).toHaveLength(2);
});
