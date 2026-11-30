import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import Table from '../../src/modules/ranking/components/CollectionRoundReviewTable.vue';
const kit = vi.hoisted(() => ({ page: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/ranking/services/CollectionRoundReviewsService', () => ({
  default: kit,
}));
const scope = {
  rankingId: '11111111-1111-4111-8111-111111111111',
  entryId: '22222222-2222-4222-8222-222222222222',
  roundId: '33333333-3333-4333-8333-333333333333',
};
test('an already-loaded empty table retains empty geometry during background read and drops concealed rows', async () => {
  kit.user = reactive({ user: { generation: 'a', isLoged: true } });
  const empty = { round_id: scope.roundId, revealed: true, items: [], total: 0 };
  kit.page.mockResolvedValue(empty);
  const w = mount(Table, {
    props: { scope, revision: 0 },
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  });
  await flushPromises();
  const placeholder = w.get('.mm-empty').element;
  const pending = Promise.withResolvers<typeof empty>();
  kit.page.mockReturnValueOnce(pending.promise);
  await w.setProps({ revision: 1 });
  expect(w.get('.mm-empty').element).toBe(placeholder);
  expect(w.find('.mm-review-skeleton').exists()).toBe(false);
  pending.resolve(empty);
  await flushPromises();
  expect(w.get('.mm-empty').element).toBe(placeholder);
  kit.page.mockResolvedValueOnce({ ...empty, revealed: false });
  await w.setProps({ revision: 2 });
  await flushPromises();
  expect(w.emitted('concealed')).toEqual([[false]]);
  expect(w.find('.mm-rating-table').exists()).toBe(false);
  w.unmount();
});
