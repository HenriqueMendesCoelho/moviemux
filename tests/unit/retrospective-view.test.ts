import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { describe, expect, test, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import en from '../../i18n/locales/en';
import View from '../../src/pages/retrospective.vue';

const kit = vi.hoisted(() => ({ user: null as any, get: vi.fn(), list: vi.fn() }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('~/core/http', () => ({ default: { get: kit.get } }));
vi.mock('~/modules/ranking/services/RankingService', () => ({ default: { list: kit.list } }));
vi.stubGlobal('definePageMeta', () => undefined);

const collection = '11111111-1111-4111-8111-111111111111';
const year = new Date().getUTCFullYear();
function data(scope: string | null, film: string) {
  return {
    year,
    collection_id: scope,
    partial: true,
    rating_count: 1,
    film_count: 1,
    rated_round_count: 1,
    estimated_minutes: 100,
    average_rating: 9,
    months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: i === 0 ? 1 : 0 })),
    top_films: [
      {
        movie_id: '22222222-2222-4222-8222-222222222222',
        portuguese_title: film,
        english_title: film,
        poster_path: '/synthetic.jpg',
        rating_count: 1,
        average_rating: 9,
      },
    ],
  };
}
function options() {
  return {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        BaseCardImage: true,
        BaseSelect: {
          props: ['modelValue', 'options', 'label'],
          emits: ['update:modelValue'],
          template:
            '<select :aria-label="label" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in options" :key="item.value" :value="item.value">{{item.label}}</option></select>',
        },
      },
    },
  };
}
describe('retrospective scope lifecycle', () => {
  test('switching scope clears old data, account change aborts stale response and reloads once', async () => {
    kit.user = reactive({ user: { generation: 'a', isLoged: true } });
    kit.get.mockReset().mockResolvedValueOnce({ data: data(null, 'Personal Film') });
    kit.list
      .mockReset()
      .mockResolvedValue({
        items: [
          {
            ranking_id: collection,
            name: 'Synthetic Collection',
            archived: false,
            owned: false,
            capabilities: ['READ'],
          },
        ],
        next_cursor: null,
      });
    const w = mount(View, options());
    await flushPromises();
    expect(w.text()).toContain('Personal Film');
    expect(w.findAll('base-card-image-stub')).toHaveLength(1);
    const pending = Promise.withResolvers<{ data: ReturnType<typeof data> }>();
    kit.get.mockReturnValueOnce(pending.promise);
    await w.get('select[aria-label="Scope"]').setValue(collection);
    expect(w.text()).not.toContain('Personal Film');
    expect(kit.get.mock.calls[1]?.[0]).toBe('/retrospectives/collections/' + collection);
    kit.get.mockResolvedValueOnce({ data: data(null, 'New Account Film') });
    kit.user.user = { generation: 'b', isLoged: true };
    pending.resolve({ data: data(collection, 'Old Collection Film') });
    await flushPromises();
    expect(w.text()).toContain('New Account Film');
    expect(w.text()).not.toContain('Old Collection Film');
    expect(kit.get).toHaveBeenCalledTimes(3);
    kit.user.user.isLoged = false;
    await flushPromises();
    expect(w.text()).not.toContain('New Account Film');
    w.unmount();
  });
});
