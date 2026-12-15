import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import AdministratorXpEventsTab from '../../src/modules/administrator/components/AdministratorXpEventsTab.vue';

const fake = vi.hoisted(() => ({
  list: vi.fn(),
  schedule: vi.fn(),
  cancel: vi.fn(),
  user: { user: { isLoged: true, generation: 'g1' }, isAdmin: false },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(fake.user) }));
vi.mock('~/modules/progression/services/XpEventService', () => ({
  XpEventService: { list: fake.list, schedule: fake.schedule, cancel: fake.cancel },
}));
afterEach(() => {
  fake.user.isAdmin = false;
  vi.clearAllMocks();
});
it('does not surface admin controls for ordinary sessions', async () => {
  const wrapper = mount(AdministratorXpEventsTab);
  await flushPromises();
  expect(fake.list).not.toHaveBeenCalled();
  expect(wrapper.find('form').exists()).toBe(false);
  wrapper.unmount();
});
it('requires an explicit cancellation after scheduling with local form times', async () => {
  fake.user.isAdmin = true;
  fake.list.mockResolvedValue([]);
  fake.schedule.mockImplementation(async (window) => ({
    ...window,
    id: '28a4a317-4772-4f87-9ee2-60b4c68311bb',
    canceled_at: null,
  }));
  fake.cancel.mockResolvedValue(undefined);
  const wrapper = mount(AdministratorXpEventsTab, { attachTo: document.body });
  try {
    await flushPromises();
    expect(wrapper.text()).toContain('Nenhum evento de XP.');
    const localStart = '2099-12-16T20:30';
    const localEnd = '2099-12-16T21:30';
    await wrapper.get('input[maxlength]').setValue('Festival');
    const times = wrapper.findAll('input[type=datetime-local]');
    await times[0]!.setValue(localStart);
    await times[1]!.setValue(localEnd);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(fake.schedule).toHaveBeenCalledWith(
      {
        title: 'Festival',
        starts_at: new Date(localStart).toISOString(),
        ends_at: new Date(localEnd).toISOString(),
      },
      expect.any(AbortSignal),
    );
    expect(wrapper.text()).toContain('Evento de XP agendado.');
    await wrapper.get('li button').trigger('click');
    expect(fake.cancel).not.toHaveBeenCalled();
    const confirm = wrapper
      .findAll('dialog button')
      .find((button) => button.text() === 'Cancelar evento');
    expect(confirm).toBeDefined();
    await confirm!.trigger('click');
    await flushPromises();
    expect(fake.cancel).toHaveBeenCalledOnce();
    expect(wrapper.get('li').text()).toContain('Cancelado');
  } finally {
    wrapper.unmount();
  }
});
