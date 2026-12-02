import { beforeEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';

const kit = vi.hoisted(() => ({
  username: vi.fn(),
  setUsername: vi.fn(),
  lookupUsername: vi.fn(),
  requestByUsername: vi.fn(),
  user: {
    user: {
      id: 'me',
      generation: 'one',
      isLoged: true,
      name: 'Display Name',
      username: 'secret-email@example.test',
    },
  },
}));
vi.mock('~/modules/friendships/service', () => ({ FriendshipService: kit }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(kit.user) }));
vi.mock('~/modules/progression/components/AccountIdentityBadges.vue', () => ({
  default: { props: ['badge'], template: '<span class="earned-badge" v-if="badge">badge</span>' },
}));
vi.mock('~/modules/progression/components/SelfIdentityBadges.vue', () => ({
  default: { template: '<span class="earned-self-badge">self badge</span>' },
}));
import Own from '../../src/modules/friendships/components/OwnFriendshipUsername.vue';
import Lookup from '../../src/modules/friendships/components/FriendshipUsernameLookup.vue';

const future = new Date(Date.now() + 30 * 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();
const peer = {
  username: 'outsideqa',
  display_name: 'Pessoa QA',
  avatar_url: null,
  progression_badge: { highest_level_badge: 10, legacy_badge: true },
};
beforeEach(() => {
  vi.resetAllMocks();
  reactive(kit.user).user.generation = 'one';
  reactive(kit.user).user.isLoged = true;
  kit.username.mockResolvedValue({ username: null, can_change_at: null });
  kit.setUsername.mockResolvedValue({ username: 'cineqa', can_change_at: future });
  kit.lookupUsername.mockResolvedValue(peer);
  kit.requestByUsername.mockResolvedValue({
    friendship_id: '74000000-0000-4000-8000-000000000001',
  });
});

describe('own friendship identifier', () => {
  test('existing account is unset; no email or display-name inference; explicit normalized setup and cooldown', async () => {
    const wrapper = mount(Own);
    await flushPromises();
    expect(wrapper.text()).toContain('Você ainda não definiu seu @');
    expect(wrapper.text()).not.toContain('secret-email');
    expect(wrapper.text()).not.toContain('Display Name');
    expect(kit.setUsername).not.toHaveBeenCalled();
    await wrapper.get('.mm-username-edit').trigger('click');
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('');
    await wrapper.get('input').setValue('@a');
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined();
    await wrapper.get('input').setValue('  @CineQA  ');
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(kit.setUsername).toHaveBeenCalledExactlyOnceWith('cineqa');
    expect(wrapper.get('.mm-own-username-value').text()).toBe('@cineqa');
    expect(wrapper.get('.mm-own-username-identity .earned-self-badge').exists()).toBe(true);
    expect(wrapper.get('.mm-username-cooldown').exists()).toBe(true);
    expect(wrapper.get('.mm-username-edit').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  test('expired cooldown permits editing, same current handle cannot write again', async () => {
    kit.username.mockResolvedValue({ username: 'oldname', can_change_at: past });
    const wrapper = mount(Own);
    await flushPromises();
    await wrapper.get('.mm-username-edit').trigger('click');
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('oldname');
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined();
    await wrapper.get('input').setValue('@new.name');
    kit.setUsername.mockResolvedValue({ username: 'new.name', can_change_at: future });
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(kit.setUsername).toHaveBeenCalledExactlyOnceWith('new.name');
    expect(wrapper.get('.mm-own-username-value').text()).toBe('@new.name');
    wrapper.unmount();
  });

  test('lost mutation receipt reconciles by own GET before retry and confirms only verified state', async () => {
    kit.username
      .mockResolvedValueOnce({ username: null, can_change_at: null })
      .mockResolvedValueOnce({ username: 'cineqa', can_change_at: future });
    kit.setUsername.mockRejectedValue(new Error('offline'));
    const wrapper = mount(Own);
    await flushPromises();
    await wrapper.get('.mm-username-edit').trigger('click');
    await wrapper.get('input').setValue('cineqa');
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(kit.setUsername).toHaveBeenCalledOnce();
    expect(kit.username).toHaveBeenCalledTimes(2);
    expect(wrapper.get('.mm-own-username-value').text()).toBe('@cineqa');
    expect(wrapper.text()).toContain('Seu @ foi atualizado.');
    expect(wrapper.get('.mm-username-edit').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  test('account generation change clears previous handle, ignores stale read completion', async () => {
    let finish!: (value: unknown) => void;
    kit.username
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce({ username: null, can_change_at: null });
    const wrapper = mount(Own);
    reactive(kit.user).user.generation = 'two';
    await flushPromises();
    finish({ username: 'previous', can_change_at: future });
    await flushPromises();
    expect(wrapper.text()).not.toContain('@previous');
    expect(wrapper.text()).toContain('Você ainda não definiu seu @');
    wrapper.unmount();
  });
});

describe('exact outside-collection lookup', () => {
  test('typing never queries; exact explicit lookup and a separate explicit request only', async () => {
    const wrapper = mount(Lookup);
    await wrapper.get('input').setValue('@ou');
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined();
    await wrapper.get('input').setValue(' @OutsideQA ');
    expect(kit.lookupUsername).not.toHaveBeenCalled();
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(kit.lookupUsername).toHaveBeenCalledExactlyOnceWith('outsideqa');
    expect(wrapper.get('.mm-username-lookup-result').text()).toContain('Pessoa QA');
    expect(wrapper.get('.mm-username-handle .earned-badge').exists()).toBe(true);
    expect(wrapper.findAll('.earned-badge')).toHaveLength(1);
    expect(kit.requestByUsername).not.toHaveBeenCalled();
    await wrapper.get('.mm-username-request').trigger('click');
    await flushPromises();
    expect(kit.requestByUsername).toHaveBeenCalledExactlyOnceWith('outsideqa');
    expect(wrapper.find('.mm-username-lookup-result').exists()).toBe(false);
    expect(wrapper.emitted('requested')).toEqual([[]]);
    wrapper.unmount();
  });
  test('input edits clear previous result, and generic unavailable feedback never retains identity', async () => {
    const wrapper = mount(Lookup);
    await wrapper.get('input').setValue('outsideqa');
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    await wrapper.get('input').setValue('other');
    expect(wrapper.find('.mm-username-lookup-result').exists()).toBe(false);
    kit.lookupUsername.mockRejectedValue({ response: { status: 404 } });
    await wrapper.get('form').trigger('submit.prevent');
    await flushPromises();
    expect(wrapper.get('[role=alert]').text()).toContain(
      'Não foi possível localizar uma pessoa disponível',
    );
    expect(wrapper.text()).not.toContain('Pessoa QA');
    expect(kit.requestByUsername).not.toHaveBeenCalled();
    wrapper.unmount();
  });
  test('a stale lookup after account rotation cannot expose the result or send', async () => {
    let complete!: (value: unknown) => void;
    kit.lookupUsername.mockReturnValue(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    const wrapper = mount(Lookup);
    await wrapper.get('input').setValue('outsideqa');
    await wrapper.get('form').trigger('submit.prevent');
    reactive(kit.user).user.generation = 'two';
    complete(peer);
    await flushPromises();
    expect(wrapper.find('.mm-username-lookup-result').exists()).toBe(false);
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('');
    expect(kit.requestByUsername).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
