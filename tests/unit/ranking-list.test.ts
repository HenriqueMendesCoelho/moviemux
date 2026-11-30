import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { reactive } from 'vue';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import en from '../../i18n/locales/en/rankings.json';
import pt from '../../i18n/locales/pt-BR/rankings.json';
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  preferenceRead: vi.fn(),
  preferenceSet: vi.fn(),
  preferenceClear: vi.fn(),
  user: null as any,
  leave: null as any,
}));
vi.mock('vue-router', async (original) => ({
  ...(await original<any>()),
  onBeforeRouteLeave: (handler: any) => {
    mocks.leave = handler;
  },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/RankingService', async (original) => ({
  ...(await original<any>()),
  default: mocks,
}));
vi.mock('../../src/modules/ranking/services/PreferredCollectionService', () => ({
  default: { read: mocks.preferenceRead, set: mocks.preferenceSet, clear: mocks.preferenceClear },
}));
import BaseSelect from '../../src/core/components/BaseSelect.vue';
import Inbox from '../../src/modules/ranking/components/RankingInvitationInbox.vue';
import View from '../../src/modules/ranking/views/RankingListView.vue';
const id = '11111111-1111-4111-8111-111111111111';
const item = {
  ranking_id: id,
  name: 'Cinema',
  visibility: 'PRIVATE',
  admission: 'INVITATION',
  capabilities: ['READ'],
};
let wrapper: VueWrapper | undefined;
function deferred() {
  let resolve!: (v: any) => void;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function render(locale = 'en') {
  wrapper = mount(View, {
    global: {
      plugins: [
        createI18n({
          legacy: false,
          locale,
          messages: { en: { rankings: en }, 'pt-BR': { rankings: pt } },
        }),
      ],
      stubs: {
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        BaseSelect: true,
        RankingInvitationInbox: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = reactive({ user: { generation: 'a', isLoged: true } });
  mocks.list.mockResolvedValue({ items: [], next_cursor: null });
  mocks.preferenceRead.mockResolvedValue(null);
  mocks.preferenceSet.mockResolvedValue(id);
  mocks.preferenceClear.mockResolvedValue(undefined);
});
afterEach(() => wrapper?.unmount());
test.each(['en', 'pt-BR'])(
  'empty/create/list translated %s and user name remains verbatim',
  async (locale) => {
    const w = await render(locale);
    expect(w.text()).toContain(locale === 'en' ? en.empty : pt.empty);
    mocks.create.mockResolvedValue(item);
    await w.get('#ranking-name').setValue('Cinema');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(w.get(`a[href="/movies/collections/${id}"] .mm-ranking-name`).text()).toBe('Cinema');
    expect(w.text()).toContain(locale === 'en' ? en.created : pt.created);
  },
);
test('duplicate submits cannot create two rankings', async () => {
  const pending = deferred();
  mocks.create.mockReturnValue(pending.promise);
  const w = await render();
  await w.get('#ranking-name').setValue('Cinema');
  await w.get('form').trigger('submit');
  await w.get('form').trigger('submit');
  expect(mocks.create).toHaveBeenCalledTimes(1);
  pending.resolve(item);
  await flushPromises();
});
test('stale account response cannot display another account rankings', async () => {
  const pending = deferred();
  mocks.list.mockReturnValueOnce(pending.promise);
  const w = await render();
  mocks.user.user.generation = 'b';
  await flushPromises();
  pending.resolve({ items: [item], next_cursor: null });
  await flushPromises();
  expect(w.text()).not.toContain('Cinema');
});
test('quota error preserves form and unknown result prevents blind retry', async () => {
  const w = await render();
  await w.get('#ranking-name').setValue('Cinema');
  mocks.create.mockRejectedValueOnce({
    response: { status: 409, data: { data: { code: 'ranking.creation_limit_reached' } } },
  });
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(w.text()).toContain(en.errors.limitReached);
  expect((w.get('#ranking-name').element as HTMLInputElement).value).toBe('Cinema');
  mocks.create.mockRejectedValueOnce(new Error('network'));
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(w.text()).toContain(en.errors.uncertain);
  await w.get('form').trigger('submit');
  expect(mocks.create).toHaveBeenCalledTimes(2);
});

test('session expiry clears rankings even when generation has not changed', async () => {
  mocks.list.mockResolvedValue({ items: [item], next_cursor: null });
  const w = await render();
  expect(w.text()).toContain('Cinema');
  mocks.user.user.isLoged = false;
  await flushPromises();
  expect(w.text()).not.toContain('Cinema');
});

test('cancelled navigation preserves draft; confirming resolves the guarded navigation', async () => {
  const w = await render();
  await w.get('#ranking-name').setValue('Unsent name');
  const decision = mocks.leave();
  await flushPromises();
  w.findComponent({ name: 'BaseConfirmDialog' }).vm.$emit('cancel');
  expect(await decision).toBe(false);
  expect((w.get('#ranking-name').element as HTMLInputElement).value).toBe('Unsent name');
  const next = mocks.leave();
  await flushPromises();
  w.findComponent({ name: 'BaseConfirmDialog' }).vm.$emit('ok');
  expect(await next).toBe(true);
});

test('verified inbox join resets the ranking cursor, supersedes stale pagination, and keeps draft', async () => {
  const extra = '22222222-2222-4222-8222-222222222222';
  const page = deferred();
  mocks.list.mockResolvedValueOnce({ items: [item], next_cursor: id });
  mocks.list.mockReturnValueOnce(page.promise);
  const w = await render();
  await w.get('#ranking-name').setValue('Keep this draft');
  await w
    .findAll('button')
    .find((b) => b.text() === en.more)!
    .trigger('click');
  const staleSignal = mocks.list.mock.calls[1]![1] as AbortSignal;
  mocks.list.mockResolvedValueOnce({
    items: [{ ...item, ranking_id: extra, name: 'Fresh ranking' }],
    next_cursor: null,
  });
  w.getComponent(Inbox).vm.$emit('joined', { ...item, ranking_id: extra, name: 'Fresh ranking' });
  await flushPromises();
  expect(staleSignal.aborted).toBe(true);
  expect(mocks.list).toHaveBeenCalledTimes(3);
  expect(mocks.list).toHaveBeenLastCalledWith(undefined, expect.any(AbortSignal), 100);
  expect(w.text()).toContain('Fresh ranking');
  expect(w.text()).not.toContain(en.more);
  expect((w.get('#ranking-name').element as HTMLInputElement).value).toBe('Keep this draft');
  page.resolve({ items: [{ ...item, name: 'Stale page' }], next_cursor: id });
  await flushPromises();
  expect(w.text()).not.toContain('Stale page');
  mocks.user.user.isLoged = false;
  await flushPromises();
  expect(w.findComponent(Inbox).exists()).toBe(false);
  expect(w.text()).not.toContain('Fresh ranking');
});

test.each(['en', 'pt-BR'])(
  'approval and unlisted creation are supported, with existing authorized collections linked (%s)',
  async (locale) => {
    const labels = locale === 'en' ? en : pt;
    mocks.list.mockResolvedValue({
      items: [{ ...item, admission: 'APPROVAL' }],
      next_cursor: null,
    });
    const w = await render(locale);
    expect(w.get(`a[href="/movies/collections/${id}"] .mm-ranking-name`).text()).toBe('Cinema');
    expect(w.text()).toContain(labels.admission.APPROVAL);
    const selector = w
      .findAllComponents(BaseSelect)
      .find((s) => s.props('label') === labels.admissionLabel);
    expect(selector?.props('options')).toEqual([
      { value: 'INVITATION', label: labels.admission.INVITATION },
      { value: 'APPROVAL', label: labels.admission.APPROVAL },
      { value: 'OPEN', label: labels.admission.OPEN },
    ]);
    if (!selector) throw new Error('Missing admission control');
    await w.get('#ranking-name').setValue('Keep this draft');
    selector.vm.$emit('update:modelValue', 'APPROVAL');
    const visibility = w
      .findAllComponents(BaseSelect)
      .find((s) => s.props('label') === labels.visibilityLabel);
    expect(visibility?.props('options')).toContainEqual({
      value: 'UNLISTED',
      label: labels.visibility.UNLISTED,
    });
    visibility?.vm.$emit('update:modelValue', 'UNLISTED');
    mocks.create.mockResolvedValue({ ...item, admission: 'APPROVAL', visibility: 'UNLISTED' });
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith({
      name: 'Keep this draft',
      visibility: 'UNLISTED',
      admission: 'APPROVAL',
    });
  },
);

test.each(['en', 'pt-BR'])(
  'membership quota is visible only after rejection (%s)',
  async (locale) => {
    const w = await render(locale);
    const messages = locale === 'en' ? en : pt;
    expect(w.text()).not.toContain(messages.errors.membershipLimitReached);
    await w.get('#ranking-name').setValue('Cinema');
    mocks.create.mockRejectedValueOnce({
      response: { status: 409, data: { data: { code: 'ranking.membership_limit_reached' } } },
    });
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain(messages.errors.membershipLimitReached);
    expect((w.get('#ranking-name').element as HTMLInputElement).value).toBe('Cinema');
    expect(w.text()).not.toContain(messages.errors.uncertain);
  },
);

test('the collection cover and card body share one link; preference is a separate action', async () => {
  mocks.list.mockResolvedValue({ items: [item], next_cursor: null });
  const w = await render();
  const card = w.get('.mm-ranking-card');
  const link = card.get('a');
  expect(link.attributes('href')).toBe(`/movies/collections/${id}`);
  expect(link.find('.collection-cover').exists()).toBe(true);
  expect(link.find('.mm-ranking-copy').exists()).toBe(true);
  expect(link.find('button').exists()).toBe(false);
  const star = card.get('button.mm-collection-favorite');
  expect(star.attributes('aria-pressed')).toBe('false');
  await star.trigger('click');
  await flushPromises();
  expect(mocks.preferenceSet).toHaveBeenCalledWith(id);
  expect(star.attributes('aria-pressed')).toBe('true');
  await star.trigger('click');
  await flushPromises();
  expect(mocks.preferenceClear).toHaveBeenCalledOnce();
  expect(star.attributes('aria-pressed')).toBe('false');
});

test('directory completes bounded pages before sorting and pinning the favorite', async () => {
  const next = '77777777-7777-4777-8777-777777777777';
  const rows = Array.from({ length: 100 }, (_, i) => ({
    ...item,
    ranking_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    name: `Collection ${i + 1}`,
    owned: true,
    archived: false,
  }));
  const last = {
    ...item,
    ranking_id: next,
    name: 'Favorite from next page',
    owned: true,
    archived: false,
  };
  mocks.list.mockResolvedValueOnce({ items: rows, next_cursor: rows.at(-1)!.ranking_id });
  mocks.list.mockResolvedValueOnce({ items: [last], next_cursor: null });
  mocks.preferenceRead.mockResolvedValue(next);
  const w = await render();
  await flushPromises();
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect(w.get('.mm-ranking-card .mm-ranking-name').text()).toBe(last.name);
  await w.get('input[type="search"]').setValue('Favorite from next page');
  expect(w.findAll('.mm-ranking-card')).toHaveLength(1);
});
