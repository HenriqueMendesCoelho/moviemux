import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { describe, expect, test, vi } from 'vitest';
import {
  readRoom,
  readLobby,
  rouletteOperation,
  rouletteRequest,
  readMemberPage,
  readOwnLists,
} from '../../src/modules/roulette/contract';
import en from '../../i18n/locales/en';
import BaseDialogFormMovieSummary from '../../src/core/components/BaseDialogFormMovieSummary.vue';
import View from '../../src/modules/roulette/RouletteView.vue';

const collection = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const list = '33333333-3333-4333-8333-333333333333';
const person = '44444444-4444-4444-8444-444444444444';
const summary = {
  id,
  rule: 'SELECTED',
  host: true,
  state: 'INVITED',
  expires_at: '2026-12-07T01:00:00Z',
};
const room = {
  ...summary,
  revision: 0,
  ready_count: 0,
  participants: [{ membership_id: person, name: 'Owner', state: 'INVITED', host: true }],
  selected_lists: [],
  winner: null,
};

describe('roulette transport contract', () => {
  test('accepts scoped room and bounded consent', () => {
    expect(readRoom(room, id)).toEqual(room);
    expect(readLobby({ can_create: true, events: [summary] })).toBeDefined();
    expect(rouletteRequest('consent', { accepted: true, list_ids: [list] })).toEqual({
      accepted: true,
      list_ids: [list],
    });
    expect(readOwnLists([{ id: list, name: 'Mine', shareable: false }])).toHaveLength(1);
    expect(
      readMemberPage({ items: [{ membership_id: person, name: 'Member' }], next_cursor: null }),
    ).toBeDefined();
  });
  test('fails closed for extra fields and invalid consent or revision', () => {
    expect(readRoom({ ...room, other_lists: [list] }, id)).toBeUndefined();
    expect(readRoom(room, list)).toBeUndefined();
    expect(rouletteRequest('consent', { accepted: false, list_ids: [list] })).toBeUndefined();
    expect(rouletteRequest('consent', { accepted: true, list_ids: [list, list] })).toBeUndefined();
    expect(rouletteRequest('spin', { expected_revision: 200 })).toBeUndefined();
    expect(rouletteRequest('create', { rule: 'UNKNOWN', invitees: [] })).toBeUndefined();
  });
  test('fixed method/path mapping and list privacy response schema', () => {
    expect(
      rouletteOperation('/movies/collections/' + collection + '/roulette/' + id + '/spin', 'POST'),
    ).toEqual({ operation: 'spin', event: id });
    expect(
      rouletteOperation('/movies/collections/' + collection + '/roulette/' + id + '/spin', 'GET'),
    ).toBeUndefined();
    expect(
      readOwnLists([{ id: list, name: 'Mine', shareable: true, account_id: person }]),
    ).toBeUndefined();
    expect(readRoom({ ...room, winner: { tmdb_id: 1 } }, id)).toBeUndefined();
  });
});
const kit = vi.hoisted(() => ({
  user: null as any,
  service: {
    lobby: vi.fn(),
    candidates: vi.fn(),
    lists: vi.fn(),
    create: vi.fn(),
    room: vi.fn(),
    consent: vi.fn(),
    spin: vi.fn(),
    close: vi.fn(),
    leave: vi.fn(),
  },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/roulette/service', () => ({ RouletteService: kit.service }));
test('host explicitly consents, draws, then clears on account change', async () => {
  kit.user = reactive({ user: { id: person, generation: 'a', isLoged: true } });
  kit.service.lobby.mockResolvedValue({ can_create: true, events: [] });
  kit.service.candidates.mockResolvedValue({ items: [], next_cursor: null });
  kit.service.create.mockResolvedValue(room);
  kit.service.lists.mockResolvedValue([{ id: list, name: 'Mine', shareable: false }]);
  const ready = {
    ...room,
    state: 'READY',
    ready_count: 1,
    participants: [{ ...room.participants[0], state: 'READY' }],
    selected_lists: [list],
  };
  kit.service.consent.mockResolvedValue(ready);
  kit.service.spin.mockResolvedValue({
    ...ready,
    revision: 1,
    winner: {
      tmdb_id: 1,
      title: 'Winning film',
      title_english: 'Winning film',
      poster_path: null,
      revision: 1,
    },
  });
  vi.stubGlobal('useNuxtApp', () => ({ runWithContext: (fn: () => unknown) => fn() }));
  const w = mount(View, {
    props: { collectionId: collection },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        BaseContainerMain: { template: '<main><slot/></main>' },
        BaseIcon: true,
        NuxtLink: { template: '<a><slot/></a>' },
      },
    },
  });
  function button(label: string) {
    const b = w.findAll('button').find((b) => b.text() === label);
    if (!b) throw new Error('Missing ' + label);
    return b;
  }
  await flushPromises();
  const strings = en.roulette as any;
  await button(strings.create).trigger('click');
  await flushPromises();
  await button(strings.create).trigger('click');
  await flushPromises();
  expect(kit.service.create).toHaveBeenCalledWith(collection, 'SELECTED', []);
  expect(w.text()).toContain('Mine');
  const boxes = w.findAll('input[type=checkbox]');
  await boxes[0].setValue(true);
  expect(kit.service.consent).not.toHaveBeenCalled();
  await boxes[1].setValue(true);
  await button(strings.confirm).trigger('click');
  await flushPromises();
  expect(kit.service.consent).toHaveBeenCalledWith(collection, id, [list]);
  await button(strings.spin).trigger('click');
  await flushPromises();
  expect(w.text()).toContain('Winning film');
  kit.user.user = { id: list, generation: 'b', isLoged: true };
  await flushPromises();
  expect(w.text()).not.toContain('Winning film');
  w.unmount();
});

test('opens the visible winner in the shared summary and preserves the draw on close', async () => {
  const winner = {
    tmdb_id: 291272,
    title: 'Ainda Estamos Aqui',
    title_english: 'We Are Still Here',
    poster_path: null,
    revision: 1,
  };
  const drawn = {
    ...room,
    state: 'READY',
    revision: 1,
    ready_count: 1,
    participants: [{ ...room.participants[0], state: 'READY' }],
    winner,
  };
  kit.user = reactive({ user: { id: person, generation: 'a', isLoged: true } });
  kit.service.lobby.mockResolvedValue({ can_create: true, events: [drawn] });
  kit.service.room.mockResolvedValue(drawn);
  vi.stubGlobal('useNuxtApp', () => ({ runWithContext: (fn: () => unknown) => fn() }));
  const w = mount(View, {
    props: { collectionId: collection },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        BaseContainerMain: { template: '<main><slot /></main>' },
        BaseDialogFormMovieSummary: true,
        NuxtLink: true,
      },
    },
  });
  try {
    await flushPromises();
    expect(w.find('.roulette-winner').exists()).toBe(false);
    await w.get('.roulette-event').trigger('click');
    await flushPromises();
    expect(w.get('.roulette-winner').text()).toContain('We Are Still Here');
    const dialog = w.getComponent(BaseDialogFormMovieSummary);
    expect(dialog.props('modelValue')).toBe(false);
    await w.get('.roulette-winner').trigger('click');
    expect(dialog.props('modelValue')).toBe(true);
    expect(dialog.props('movieId')).toBe(291272);
    dialog.vm.$emit('update:modelValue', false);
    await flushPromises();
    expect(dialog.props('modelValue')).toBe(false);
    expect(w.get('.roulette-winner').text()).toContain('We Are Still Here');
    await w.get('.roulette-winner').trigger('click');
    kit.user.user.generation = 'b';
    await flushPromises();
    expect(dialog.props('modelValue')).toBe(false);
    expect(dialog.props('movieId')).toBeUndefined();
  } finally {
    w.unmount();
  }
});
