import { beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../../core/stores/UserStore';
import TvScopeRating from '../TvScopeRating.vue';
const api = vi.hoisted(() => ({
  scopeRating: vi.fn(),
  scopeReviews: vi.fn(),
  scopeRate: vi.fn(),
  scopeReveal: vi.fn(),
}));
vi.mock('../api', () => ({ tvApi: api }));
const c = '11111111-1111-4111-8111-111111111111';
const e = '22222222-2222-4222-8222-222222222222';
const s = '33333333-3333-4333-8333-333333333333';
const hidden = {
  own_score: 0,
  revealed: false,
  can_reveal: true,
  review_count: null,
  total_score: null,
  average_rating: null,
};
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const user = useUserStore();
  user.user.isLoged = true;
  user.user.generation = 'fixture';
  api.scopeRating.mockReset().mockResolvedValue({ entry_id: e, ...hidden });
  api.scopeReviews
    .mockReset()
    .mockResolvedValue({ revealed: true, reviews: [{ display_name: 'QA peer', score: 6 }] });
  api.scopeRate.mockReset().mockResolvedValue({});
  api.scopeReveal.mockReset().mockResolvedValue({});
});
function component() {
  return mount(TvScopeRating, {
    props: {
      collectionId: c,
      entryId: e,
      scope: { kind: 'series' },
      title: 'Série completa',
      canRate: true,
    },
    global: {
      plugins: [pinia],
      stubs: {
        AccountIdentityBadges: true,
        SelfIdentityBadges: true,
        BaseSkeleton: true,
        BaseConfirmDialog: {
          template: '<button class="test-confirm" @click="$emit(\'ok\')">Confirm</button>',
          methods: { show: vi.fn() },
        },
      },
    },
  });
}
test('series zero score, no peer read until explicit reveal, exact scoped write', async () => {
  const w = component();
  await flushPromises();
  expect(api.scopeRating).toHaveBeenCalledExactlyOnceWith(c, e, { kind: 'series' });
  expect(api.scopeReviews).not.toHaveBeenCalled();
  expect(
    w
      .findAll('button')
      .find((b) => b.text() === '0')
      ?.attributes('aria-pressed'),
  ).toBe('true');
  expect(w.text()).not.toContain('QA peer');
  await w
    .findAll('button')
    .find((b) => b.text() === 'Salvar')!
    .trigger('click');
  await flushPromises();
  expect(api.scopeRate).toHaveBeenCalledExactlyOnceWith(c, e, { kind: 'series' }, 0);
  expect(api.scopeReviews).not.toHaveBeenCalled();
  await w
    .findAll('button')
    .find((b) => b.text() === 'Revelar notas')!
    .trigger('click');
  expect(api.scopeReveal).not.toHaveBeenCalled();
  api.scopeRating.mockResolvedValue({
    entry_id: e,
    ...hidden,
    revealed: true,
    can_reveal: false,
    review_count: 1,
    total_score: 6,
    average_rating: 6,
  });
  await w.get('.test-confirm').trigger('click');
  await flushPromises();
  expect(api.scopeReveal).toHaveBeenCalledExactlyOnceWith(c, e, { kind: 'series' });
  expect(api.scopeReviews).toHaveBeenCalledExactlyOnceWith(c, e, { kind: 'series' });
  expect(w.text()).toContain('QA peer');
  w.unmount();
});
test('season identity and permissions are scoped; stale prior request cannot render or reveal', async () => {
  let resolve: (value: unknown) => void = () => {};
  api.scopeRating.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const w = component();
  api.scopeRating.mockResolvedValue({
    season_id: s,
    season_number: 1,
    ...hidden,
    can_reveal: false,
    own_score: 7,
  });
  await w.setProps({
    scope: { kind: 'season', seasonId: s },
    title: 'Temporada 1',
    canRate: false,
  });
  await flushPromises();
  resolve({
    entry_id: e,
    ...hidden,
    revealed: true,
    review_count: 1,
    total_score: 9,
    average_rating: 9,
  });
  await flushPromises();
  expect(api.scopeRating).toHaveBeenLastCalledWith(c, e, { kind: 'season', seasonId: s });
  expect(api.scopeReviews).not.toHaveBeenCalled();
  expect(w.text()).toContain('Sua nota: 7');
  expect(w.text()).not.toContain('Salvar');
  expect(w.text()).not.toContain('Revelar notas');
  await w.get('.test-confirm').trigger('click');
  expect(api.scopeReveal).not.toHaveBeenCalled();
  w.unmount();
});
test('account generation invalidates pending reveal confirmation and old data', async () => {
  const w = component();
  await flushPromises();
  await w
    .findAll('button')
    .find((b) => b.text() === 'Revelar notas')!
    .trigger('click');
  const user = useUserStore();
  user.user.generation = 'changed';
  await flushPromises();
  await w.get('.test-confirm').trigger('click');
  expect(api.scopeReveal).not.toHaveBeenCalled();
  user.user.isLoged = false;
  await flushPromises();
  expect(w.text()).not.toContain('Revelar notas');
  w.unmount();
});

test('comment draft saves with zero and clears when scope changes', async () => {
  api.scopeRating.mockResolvedValue({ entry_id: e, ...hidden, own_comment: 'series opinion' });
  const w = component();
  await flushPromises();
  expect(w.get('textarea').element.value).toBe('series opinion');
  await w.get('textarea').setValue('changed');
  await w
    .findAll('button')
    .find((b) => b.text() === 'Salvar')!
    .trigger('click');
  await flushPromises();
  expect(api.scopeRate).toHaveBeenCalledWith(c, e, { kind: 'series' }, 0, 'changed');
  api.scopeRating.mockResolvedValue({
    season_id: s,
    season_number: 1,
    ...hidden,
    own_comment: null,
  });
  await w.setProps({ scope: { kind: 'season', seasonId: s } });
  await flushPromises();
  expect(w.get('textarea').element.value).toBe('');
  w.unmount();
});
