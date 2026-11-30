import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import pt from '../../i18n/locales/pt-BR';
import View from '../../src/modules/ranking/views/RankingRatingBatchCopyView.vue';
import { safeReturnPath } from '../../src/modules/login/utils/AccountUtils';

const kit = vi.hoisted(() => ({
  list: vi.fn(),
  summary: vi.fn(),
  entries: vi.fn(),
  rounds: vi.fn(),
  ownRating: vi.fn(),
  preview: vi.fn(),
  batchPreview: vi.fn(),
  batchApply: vi.fn(),
  user: null as { user: { generation: string; isLoged: boolean } } | null,
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/ranking/services/RankingService', () => ({
  default: { list: kit.list },
}));
vi.mock('../../src/modules/ranking/services/RankingCatalogService', () => ({
  default: {
    summary: kit.summary,
    entries: kit.entries,
    rounds: kit.rounds,
    ownRating: kit.ownRating,
  },
  entryTitle: (x: { english_title: string }) => x.english_title,
}));
vi.mock('../../src/modules/ranking/services/RankingRatingCopyService', () => ({
  default: { preview: kit.preview, batchApply: kit.batchApply, batchPreview: kit.batchPreview },
  RankingRatingCopyError: class extends Error {},
}));
const destination = 'destination',
  source = 'source',
  token = 'Ab_-'.repeat(66);
const mapping = {
  source_entry_id: 'entry-source',
  source_round_id: 'round-source',
  destination_entry_id: 'entry-destination',
  destination_round_id: 'round-destination',
};
let view: VueWrapper;
beforeEach(() => {
  vi.resetAllMocks();
  kit.user = reactive({ user: { generation: 'one', isLoged: true } });
  kit.summary.mockImplementation(async (id: string) => ({
    ranking_id: id,
    name: id,
    capabilities: id === destination ? ['READ', 'RATE_OWN'] : ['READ'],
  }));
  kit.list.mockResolvedValue({
    items: [
      { ranking_id: source, name: 'Source', capabilities: ['READ'] },
      { ranking_id: destination, name: 'Destination', capabilities: ['READ'] },
      { ranking_id: 'other', name: 'Other', capabilities: [] },
    ],
    next_cursor: null,
  });
  kit.entries.mockImplementation(async (id: string) => ({
    items: [
      { entry_id: 'entry-' + id, movie_id: 'film', english_title: 'Synthetic Film' },
      { entry_id: 'other-' + id, movie_id: id, english_title: 'Only Here' },
    ],
    next_cursor: null,
  }));
  kit.rounds.mockImplementation(async (id: string) => ({
    items: [{ round_id: 'round-' + id, number: 1, description: null }],
    next_cursor: null,
  }));
  kit.batchPreview.mockResolvedValue([{ index: 0, status: 'READY', source_score: 8 }]);
  kit.preview.mockResolvedValue({
    status: 'READY',
    source_score: 8,
    preview_token: token,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  kit.batchApply.mockResolvedValue([{ index: 0, round_id: 'round-destination', score: 8 }]);
  kit.ownRating.mockResolvedValue({ round_id: 'round-destination', score: 8 });
});
afterEach(() => view?.unmount());
async function render() {
  view = mount(View, {
    props: { rankingId: destination },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en, 'pt-BR': pt } })],
      stubs: {
        NuxtLink: { template: '<a><slot /></a>' },
        BaseSelect: {
          props: ['modelValue', 'label', 'options', 'disabled'],
          emits: ['update:modelValue', 'change'],
          template:
            '<label>{{label}}<select :disabled="disabled" :value="modelValue" @change="$emit(\'update:modelValue\',$event.target.value);$emit(\'change\',$event.target.value)"><option value=""></option><option v-for="option in options" :value="option.value">{{option.label}}</option></select></label>',
        },
      },
    },
  });
  await flushPromises();
}
async function choose(index: number, value: string) {
  await view.findAll('select')[index]!.setValue(value);
  await flushPromises();
}
async function click(text: string) {
  const button = view.findAll('button').find((x) => x.text() === text);
  expect(button).toBeDefined();
  await button!.trigger('click');
  await flushPromises();
}
async function map() {
  await render();
  await choose(0, source);
  await choose(1, 'film');
  await choose(2, 'round-source');
  await choose(3, 'round-destination');
  await click(en.rankingRatingCopy.batch.addMapping);
  await click(en.rankingRatingCopy.batch.preview);
}
async function prepare() {
  await map();
  await click('Select ready (1)');
  await click('Prepare selection (1)');
}
test('explicit mapping, preview, selection, fresh token and atomic confirmation; token never in DOM', async () => {
  await prepare();
  expect(kit.batchPreview).toHaveBeenCalledExactlyOnceWith(
    destination,
    source,
    [mapping],
    expect.any(AbortSignal),
  );
  expect(kit.preview).toHaveBeenCalledTimes(1);
  expect(kit.batchApply).not.toHaveBeenCalled();
  expect(view.html()).not.toContain(token);
  await click('Confirm copy (1)');
  expect(kit.batchApply).toHaveBeenCalledExactlyOnceWith(destination, source, [
    {
      destination_entry_id: mapping.destination_entry_id,
      destination_round_id: mapping.destination_round_id,
      preview_token: token,
    },
  ]);
  expect(view.text()).toContain('Ratings copied successfully: 1');
  expect(view.html()).not.toContain(token);
});
test('conflict rows are not selectable and denied destination exposes no mapping', async () => {
  kit.batchPreview.mockResolvedValue([
    { index: 0, status: 'DESTINATION_EXISTS', source_score: null },
  ]);
  await map();
  expect(view.text()).toContain('Already rated');
  expect(view.text()).not.toContain('Prepare');
  expect(kit.preview).not.toHaveBeenCalled();
  view.unmount();
  kit.summary.mockResolvedValue({ name: destination, capabilities: ['READ'] });
  await render();
  expect(view.findAll('select')).toHaveLength(0);
  expect(view.text()).toContain('Access to the collections');
});
test('unknown result never claims success or automatically retries; explicit own verification', async () => {
  kit.batchApply.mockRejectedValue(new Error('unconfirmed transport'));
  await prepare();
  await click('Confirm copy (1)');
  expect(view.text()).toContain('The outcome could not be confirmed');
  expect(view.text()).not.toContain('Ratings copied successfully');
  expect(kit.ownRating).not.toHaveBeenCalled();
  await click('Verify destination ratings');
  expect(kit.ownRating).toHaveBeenCalledTimes(1);
  expect(kit.batchApply).toHaveBeenCalledTimes(1);
  expect(view.text()).toContain('Your current rating: 8.');
});
test('scope change discards prepared private state before write', async () => {
  await prepare();
  kit.user!.user.generation = 'two';
  await flushPromises();
  expect(view.text()).not.toContain('Confirm copy');
  expect(kit.batchApply).not.toHaveBeenCalled();
  expect(view.html()).not.toContain(token);
});

test('the scoped return after login preserves only a canonical batch-copy path', () => {
  const id = 'ABCDEFAB-2222-4222-8222-222222222222';
  expect(safeReturnPath('/movies/collections/' + id + '/rating-copy?discard=1#discard')).toBe(
    '/movies/collections/' + id.toLowerCase() + '/rating-copy',
  );
});
