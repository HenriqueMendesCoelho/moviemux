import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
const mocks = vi.hoisted(() => ({
  credits: vi.fn(),
  user: {} as { generation: string; isLoged: boolean },
}));
vi.mock('#imports', () => ({
  useRuntimeConfig: () => ({ public: { tmdbImageBase: 'https://image.tmdb.org/t/p' } }),
}));
vi.mock('src/core/services/KitService', () => ({ default: { getMovieCredits: mocks.credits } }));
vi.mock('src/core/stores/UserStore', () => ({ useUserStore: () => ({ user: mocks.user }) }));
import CastSection from '../BaseMovieCastSection.vue';

const result = (name = 'Pessoa') => ({
  cast: Array.from({ length: 8 }, (_, index) => ({
    name: name + ' ' + index,
    ...(index ? {} : { character: 'Papel' }),
  })),
  crew: [{ name: 'Equipe' }],
});
function create(tmdbId: number | null = 1) {
  return mount(CastSection, { props: { tmdbId }, global: { stubs: { BaseDialogCast: true } } });
}
beforeEach(() => {
  mocks.credits.mockReset();
  mocks.user = reactive({ generation: 'one', isLoged: true });
});
describe('visible cast section', () => {
  it('previews the first six ordered cast members and offers the full cast', async () => {
    mocks.credits.mockResolvedValue(result());
    const wrapper = create();
    await flushPromises();
    expect(wrapper.findAll('.mm-cast-preview-grid figure')).toHaveLength(6);
    expect(wrapper.text()).toContain('Pessoa 0');
    expect(wrapper.text()).toContain('Papel');
    expect(wrapper.text()).not.toContain('Pessoa 7');
    expect(wrapper.findAll('.mm-person-silhouette')).toHaveLength(6);
    await wrapper.get('.mm-cast-full').trigger('click');
    expect(wrapper.findComponent({ name: 'BaseDialogCast' }).exists()).toBe(true);
    wrapper.unmount();
  });
  it('does not call credits for missing/invalid identity or anonymous session', async () => {
    const wrapper = create(null);
    await wrapper.setProps({ tmdbId: -1 });
    await wrapper.setProps({ tmdbId: 1.5 });
    mocks.user.isLoged = false;
    await wrapper.setProps({ tmdbId: 1 });
    await flushPromises();
    expect(mocks.credits).not.toHaveBeenCalled();
    expect(wrapper.find('.mm-film-cast').exists()).toBe(false);
    wrapper.unmount();
  });
  it('keeps failure and empty state independent and retries explicitly', async () => {
    mocks.credits
      .mockResolvedValueOnce({ cast: null })
      .mockResolvedValueOnce({ cast: [], crew: [] });
    const wrapper = create();
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    await wrapper.get('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('O catálogo ainda não informou');
    expect(wrapper.find('.mm-cast-full').exists()).toBe(false);
    wrapper.unmount();
  });
  it('ignores stale film and login generations', async () => {
    let resolve!: (value: ReturnType<typeof result>) => void;
    mocks.credits
      .mockReturnValueOnce(
        new Promise((r) => {
          resolve = r;
        }),
      )
      .mockResolvedValue(result('Atual'));
    const wrapper = create();
    await nextTick();
    expect(wrapper.find('[role="status"]').exists()).toBe(true);
    await wrapper.setProps({ tmdbId: 2 });
    await flushPromises();
    resolve(result('Antigo'));
    await flushPromises();
    expect(wrapper.text()).toContain('Atual 0');
    expect(wrapper.text()).not.toContain('Antigo');
    mocks.user.isLoged = false;
    await flushPromises();
    expect(wrapper.find('.mm-film-cast').exists()).toBe(false);
    wrapper.unmount();
  });
});
