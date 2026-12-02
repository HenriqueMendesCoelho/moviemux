import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en/ranking-integrations.json';
import pt from '../../i18n/locales/pt-BR/ranking-integrations.json';
import type {
  DiscordBackfillItem,
  DiscordBackfillRequest,
} from '../../src/modules/ranking/utils/discordBackfillContract';

const mocks = vi.hoisted(() => ({
  user: null as { user: { generation: string; isLoged: boolean } } | null,
  preview: vi.fn(),
  submit: vi.fn(),
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/DiscordBackfillService', () => ({ default: mocks }));
import History from '../../src/modules/ranking/components/CollectionDiscordBackfillButton.vue';
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const rank = id(1),
  other = id(2),
  revision = id(3),
  entry = id(4);
const films = (count: number, start = 10): DiscordBackfillItem[] =>
  Array.from({ length: count }, (_, i) => ({
    roundId: id(start + i),
    entryId: entry,
    title: `Synthetic film ${i + start}`,
    roundNumber: 1,
    status: 'UNSENT',
  }));
const page = (items: DiscordBackfillItem[], nextAfter: string | null = null, rev = revision) => ({
  revision: rev,
  dispatchEnabled: true,
  items,
  nextAfter,
});
let wrapper: VueWrapper | undefined;
function labels(locale = 'en') {
  return createI18n({
    legacy: false,
    locale,
    messages: {
      en: { rankingIntegrations: en, components: { closeDialog: 'Close' } },
      'pt-BR': { rankingIntegrations: pt, components: { closeDialog: 'Fechar' } },
    },
  });
}
async function render(entryId?: string, locale = 'en') {
  wrapper = mount(History, {
    props: { rankingId: rank, ...(entryId ? { entryId } : {}) },
    global: { plugins: [labels(locale)] },
  });
  await wrapper.get('.mm-discord-history-trigger').trigger('click');
  await flushPromises();
  return wrapper;
}
async function click(label: string) {
  const button = wrapper!
    .get('dialog')
    .findAll('button')
    .find((x) => x.text() === label);
  if (!button) throw new Error('Missing action ' + label);
  await button.trigger('click');
  await flushPromises();
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = reactive({ user: { generation: 'a', isLoged: true } });
  mocks.preview.mockResolvedValue(page(films(1)));
  mocks.submit.mockImplementation(async (_rank, request: DiscordBackfillRequest) => ({
    revision: request.revision,
    items: request.roundIds.map((roundId) => ({ roundId, status: 'QUEUED' })),
  }));
  if (!HTMLDialogElement.prototype.showModal)
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  if (!HTMLDialogElement.prototype.close)
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});
test('single-film PT scope opens preview, requires review and explicit confirmation, never claims delivery', async () => {
  const view = await render(entry, 'pt-BR');
  expect(mocks.preview).toHaveBeenCalledExactlyOnceWith(
    rank,
    { limit: 50, entryId: entry },
    expect.any(AbortSignal),
  );
  expect(mocks.submit).not.toHaveBeenCalled();
  await view.get('.mm-history-row').trigger('click');
  await click(pt.history.review);
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(view.text()).toContain(pt.history.audience);
  await click(pt.history.confirmQueue);
  expect(mocks.submit).toHaveBeenCalledExactlyOnceWith(rank, {
    revision,
    mode: 'SEND_MISSING',
    roundIds: [id(10)],
  });
  expect(view.text()).toContain(pt.history.notDelivered);
  expect(view.emitted('pending')).toEqual([[true], [false]]);
});
test('select all traverses every page and one confirmation sends sequential 50,50,21', async () => {
  const a = films(50, 10),
    b = films(50, 60),
    c = films(21, 110);
  mocks.preview
    .mockReset()
    .mockResolvedValueOnce(page(a, a.at(-1)!.roundId))
    .mockResolvedValueOnce(page(b, b.at(-1)!.roundId))
    .mockResolvedValueOnce(page(c));
  const view = await render();
  await click(en.history.selectAll);
  expect(mocks.preview).toHaveBeenCalledTimes(3);
  expect(view.findAll('[role="checkbox"][aria-checked="true"]')).toHaveLength(121);
  await click(en.history.review);
  expect(mocks.submit).not.toHaveBeenCalled();
  const held = Promise.withResolvers<{
    revision: string;
    items: { roundId: string; status: string }[];
  }>();
  mocks.submit.mockReturnValueOnce(held.promise);
  const confirm = view
    .get('dialog')
    .findAll('button')
    .find((x) => x.text() === en.history.confirmQueue)!;
  await confirm.trigger('click');
  await flushPromises();
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  held.resolve({ revision, items: a.map((x) => ({ roundId: x.roundId, status: 'QUEUED' })) });
  await flushPromises();
  expect(mocks.submit.mock.calls.map((call) => call[1].roundIds.length)).toEqual([50, 50, 21]);
  expect(view.text()).toContain(en.history.notDelivered);
});
test('unknown second batch stops the remaining submissions and requires fresh preview', async () => {
  const a = films(50, 10),
    b = films(50, 60),
    c = films(5, 110);
  mocks.preview
    .mockReset()
    .mockResolvedValueOnce(page(a, a.at(-1)!.roundId))
    .mockResolvedValueOnce(page(b, b.at(-1)!.roundId))
    .mockResolvedValueOnce(page(c));
  const view = await render();
  await click(en.history.selectAll);
  await click(en.history.review);
  mocks.submit
    .mockResolvedValueOnce({
      revision,
      items: a.map((x) => ({ roundId: x.roundId, status: 'QUEUED' })),
    })
    .mockRejectedValueOnce(new Error('network outcome unknown'));
  await click(en.history.confirmQueue);
  expect(mocks.submit).toHaveBeenCalledTimes(2);
  expect(view.text()).toContain(en.history.submissionUncertain);
  expect(view.findAll('[data-status="SUBMISSION_UNCERTAIN"]')).toHaveLength(50);
  expect(view.findAll('[data-status="NOT_SUBMITTED"]')).toHaveLength(5);
  mocks.preview.mockResolvedValueOnce(page([]));
  await click(en.history.reload);
  expect(mocks.preview).toHaveBeenCalledTimes(4);
  expect(mocks.submit).toHaveBeenCalledTimes(2);
});
test('revision changes during page scan invalidate selection and never send', async () => {
  const a = films(50, 10);
  mocks.preview
    .mockReset()
    .mockResolvedValueOnce(page(a, a.at(-1)!.roundId))
    .mockResolvedValueOnce(page(films(1, 60), null, id(99)));
  const view = await render();
  await click(en.history.selectAll);
  expect(view.text()).toContain(en.history.destinationChanged);
  expect(mocks.submit).not.toHaveBeenCalled();
});
test('session/collection scope switch during a write stops remaining batches and clears results', async () => {
  const a = films(50, 10),
    b = films(1, 60);
  mocks.preview
    .mockReset()
    .mockResolvedValueOnce(page(a, a.at(-1)!.roundId))
    .mockResolvedValueOnce(page(b));
  const view = await render();
  await click(en.history.selectAll);
  await click(en.history.review);
  const held = Promise.withResolvers<{
    revision: string;
    items: { roundId: string; status: string }[];
  }>();
  mocks.submit.mockReturnValueOnce(held.promise);
  await view
    .get('dialog')
    .findAll('button')
    .find((x) => x.text() === en.history.confirmQueue)!
    .trigger('click');
  await flushPromises();
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  await view.setProps({ rankingId: other });
  held.resolve({ revision, items: a.map((x) => ({ roundId: x.roundId, status: 'QUEUED' })) });
  await flushPromises();
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  expect(view.findAll('.mm-history-row')).toHaveLength(0);
});
test('unconfigured, disabled and concealed status remain safe; hidden retry not available', async () => {
  mocks.preview.mockResolvedValueOnce({
    revision: null,
    dispatchEnabled: false,
    items: [],
    nextAfter: null,
  });
  const view = await render();
  expect(view.text()).toContain(en.history.notConfigured);
  expect(mocks.submit).not.toHaveBeenCalled();
  wrapper!.unmount();
  wrapper = undefined;
  mocks.preview.mockResolvedValueOnce(page([{ ...films(1)[0]!, status: 'CONCEALED' }]));
  const otherView = await render();
  await click(en.history.modes.RETRY_FAILED);
  expect(otherView.get('.mm-history-row').attributes('disabled')).toBeDefined();
  expect(otherView.text()).toContain(en.history.statuses.CONCEALED);
  expect(mocks.submit).not.toHaveBeenCalled();
});
