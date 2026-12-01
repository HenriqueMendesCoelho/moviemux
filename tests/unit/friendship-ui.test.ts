import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import type {
  FriendshipCandidate,
  FriendshipItem,
  FriendshipView,
} from '../../src/modules/friendships/contract';

const kit = vi.hoisted(() => ({
  candidates: vi.fn(),
  list: vi.fn(),
  request: vi.fn(),
  accept: vi.fn(),
  decline: vi.fn(),
  remove: vi.fn(),
  block: vi.fn(),
  unblock: vi.fn(),
  username: vi.fn(),
  setUsername: vi.fn(),
  lookupUsername: vi.fn(),
  requestByUsername: vi.fn(),
  user: { user: { id: 'viewer', generation: 'first', isLoged: true } },
}));
vi.mock('~/modules/friendships/service', () => ({ FriendshipService: kit }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(kit.user) }));
vi.mock('~/modules/progression/components/AccountIdentityBadges.vue', () => ({
  default: { props: ['badge'], template: '<span class="earned-badge" v-if="badge">badge</span>' },
}));
import Friends from '../../src/modules/friendships/views/FriendshipsView.vue';

const id = (n: number) => '74000000-0000-4000-8000-' + String(n).padStart(12, '0');
const identity = {
  display_name: 'Ana Cinema',
  avatar_url: null,
  progression_badge: { highest_level_badge: 10, legacy_badge: true },
};
function row(n = 1, name = identity.display_name): FriendshipItem {
  return {
    ...identity,
    display_name: name,
    friendship_id: id(n),
    created_at: '2026-11-30T10:00:00Z',
  };
}
function candidate(n = 101): FriendshipCandidate {
  return { ...identity, recipient_id: id(n) };
}
const page = <T>(items: T[]) => ({ items, next_cursor: null });

beforeEach(() => {
  vi.resetAllMocks();
  const user = reactive(kit.user);
  user.user.id = 'viewer';
  user.user.generation = 'first';
  user.user.isLoged = true;
  kit.list.mockImplementation(async (view: FriendshipView) =>
    page(view === 'FRIENDS' ? [row()] : []),
  );
  kit.candidates.mockResolvedValue(page([candidate()]));
  kit.request.mockResolvedValue({ friendship_id: id(1) });
  kit.accept.mockResolvedValue(undefined);
  kit.decline.mockResolvedValue(undefined);
  kit.remove.mockResolvedValue(undefined);
  kit.block.mockResolvedValue(undefined);
  kit.unblock.mockResolvedValue(undefined);
  kit.username.mockResolvedValue({ username: null, can_change_at: null });
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('authenticated private friendship page', () => {
  test('default friends load only private accepted list and destructive actions require confirmation', async () => {
    const wrapper = mount(Friends, { attachTo: document.body });
    await flushPromises();
    expect(kit.list).toHaveBeenCalledExactlyOnceWith('FRIENDS', undefined, 20);
    expect(wrapper.find('.mm-friend-card').text()).toContain('Ana Cinema');
    expect(wrapper.find('.earned-badge').exists()).toBe(true);
    expect(wrapper.find('.mm-friend-request').exists()).toBe(false);
    await wrapper.get('.mm-friend-remove').trigger('click');
    await flushPromises();
    expect(wrapper.find('.mm-friend-confirmation').text()).toContain('Remover Ana Cinema');
    expect(kit.remove).not.toHaveBeenCalled();
    await wrapper.get('.mm-friend-confirmation button:not(.mm-friend-confirm)').trigger('click');
    expect(wrapper.find('.mm-friend-confirmation').exists()).toBe(false);
    expect(kit.remove).not.toHaveBeenCalled();
    await wrapper.get('.mm-friend-remove').trigger('click');
    kit.list.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-confirm').trigger('click');
    await flushPromises();
    expect(kit.remove).toHaveBeenCalledExactlyOnceWith(id(1));
    expect(kit.list).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain('Amigo removido.');
    expect(wrapper.find('.mm-friend-card').exists()).toBe(false);
    wrapper.unmount();
  });

  test('candidate request sends opaque candidate handle; outgoing cancellation uses remove with confirmation', async () => {
    const wrapper = mount(Friends, { props: { requestedView: 'CANDIDATES' } });
    await flushPromises();
    expect(kit.candidates).toHaveBeenCalledExactlyOnceWith(undefined, 20);
    expect(kit.list).not.toHaveBeenCalled();
    expect(wrapper.find('.mm-friend-block').exists()).toBe(false);
    kit.candidates.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-request').trigger('click');
    await flushPromises();
    expect(kit.request).toHaveBeenCalledExactlyOnceWith(id(101));
    expect(wrapper.text()).toContain('Solicitação enviada.');
    kit.list.mockResolvedValue(page([row()]));
    await wrapper.findAll('[role=tab]')[2]!.trigger('click');
    await flushPromises();
    expect(wrapper.emitted('viewChange')).toEqual([['OUTGOING']]);
    expect(wrapper.find('.mm-friend-accept').exists()).toBe(false);
    expect(wrapper.get('.mm-friend-remove').text()).toBe('Cancelar solicitação');
    await wrapper.get('.mm-friend-remove').trigger('click');
    expect(wrapper.get('.mm-friend-confirmation').text()).toContain('Cancelar sua solicitação');
    kit.list.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-confirm').trigger('click');
    await flushPromises();
    expect(kit.remove).toHaveBeenCalledExactlyOnceWith(id(1));
    wrapper.unmount();
  });

  test('incoming accepts or declines; blocking requires explicit confirmation and blocked view only unblocks', async () => {
    kit.list.mockResolvedValue(page([row(1), row(2, 'Outro QA')]));
    const wrapper = mount(Friends, { props: { requestedView: 'INCOMING' } });
    await flushPromises();
    kit.list.mockResolvedValue(page([row(2, 'Outro QA')]));
    await wrapper.findAll('.mm-friend-accept')[0]!.trigger('click');
    await flushPromises();
    expect(kit.accept).toHaveBeenCalledExactlyOnceWith(id(1));
    kit.list.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-decline').trigger('click');
    await flushPromises();
    expect(kit.decline).toHaveBeenCalledExactlyOnceWith(id(2));
    kit.list.mockResolvedValue(page([row(1)]));
    await wrapper.findAll('[role=tab]')[0]!.trigger('click');
    await flushPromises();
    await wrapper.get('.mm-friend-block').trigger('click');
    expect(kit.block).not.toHaveBeenCalled();
    expect(wrapper.get('.mm-friend-confirmation').text()).toContain('Desbloquear não restaura');
    kit.list.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-confirm').trigger('click');
    await flushPromises();
    expect(kit.block).toHaveBeenCalledExactlyOnceWith(id(1));
    kit.list.mockResolvedValue(page([row(1)]));
    await wrapper.findAll('[role=tab]')[3]!.trigger('click');
    await flushPromises();
    expect(wrapper.find('.mm-friend-block').exists()).toBe(false);
    expect(wrapper.find('.mm-friend-remove').exists()).toBe(false);
    kit.list.mockResolvedValue(page([]));
    await wrapper.get('.mm-friend-unblock').trigger('click');
    await flushPromises();
    expect(kit.unblock).toHaveBeenCalledExactlyOnceWith(id(1));
    wrapper.unmount();
  });

  test('uncertain write requires a fresh read before another attempt; no blind duplicate', async () => {
    kit.list.mockResolvedValue(page([row()]));
    const wrapper = mount(Friends, { props: { requestedView: 'INCOMING' } });
    await flushPromises();
    kit.accept.mockRejectedValue(new Error('offline'));
    kit.list.mockRejectedValue(new Error('offline'));
    await wrapper.get('.mm-friend-accept').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Não foi possível confirmar a ação');
    expect(wrapper.get('.mm-friend-accept').attributes('disabled')).toBeDefined();
    await wrapper.get('.mm-friend-accept').trigger('click');
    expect(kit.accept).toHaveBeenCalledOnce();
    kit.list.mockResolvedValue(page([row()]));
    await wrapper.get('.mm-friends-heading button').trigger('click');
    await flushPromises();
    expect(wrapper.get('.mm-friend-accept').attributes('disabled')).toBeUndefined();
    wrapper.unmount();
  });

  test('stale account list and confirmation disappear before another session can act', async () => {
    const wrapper = mount(Friends);
    await flushPromises();
    await wrapper.get('.mm-friend-remove').trigger('click');
    expect(wrapper.find('.mm-friend-confirmation').exists()).toBe(true);
    kit.list.mockResolvedValue(page([]));
    reactive(kit.user).user.generation = 'next';
    await flushPromises();
    expect(wrapper.find('.mm-friend-confirmation').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Ana Cinema');
    expect(kit.remove).not.toHaveBeenCalled();
    wrapper.unmount();
  });
  test('keyboard tab activation preserves roving tabindex and only loads selected scope', async () => {
    const wrapper = mount(Friends, { attachTo: document.body });
    await flushPromises();
    const tabs = wrapper.findAll('[role=tab]');
    expect(tabs[0]!.attributes('aria-selected')).toBe('true');
    expect(tabs[1]!.attributes('tabindex')).toBe('-1');
    await tabs[0]!.trigger('keydown', { key: 'ArrowRight' });
    await flushPromises();
    expect(tabs[1]!.attributes('aria-selected')).toBe('true');
    expect(tabs[1]!.attributes('tabindex')).toBe('0');
    expect(document.activeElement).toBe(tabs[1]!.element);
    expect(kit.list).toHaveBeenLastCalledWith('INCOMING', undefined, 20);
    wrapper.unmount();
  });
});
