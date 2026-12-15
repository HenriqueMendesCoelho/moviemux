import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import XpEarningGuide from '../../src/modules/progression/components/XpEarningGuide.vue';
import en from '../../i18n/locales/en/progression.json';

describe('XP earning guide', () => {
  it('explains existing activities without leaking earning internals or claiming new bonuses', () => {
    const wrapper = mount(XpEarningGuide);
    expect(wrapper.get('summary').text()).toBe('Como ganhar XP');
    expect(wrapper.findAll('li').map((item) => item.text())).toEqual([
      'Explore filmes em Descobrir.',
      'Dê uma nota aos filmes que assistiu.',
      'Adicione filmes às suas coleções.',
    ]);
  });

  it('documents additional public actions only when confirmed', () => {
    const wrapper = mount(XpEarningGuide, { props: { extraEarningAvailable: true } });
    expect(
      wrapper
        .findAll('li')
        .slice(-2)
        .map((item) => item.text()),
    ).toEqual([
      'Escreva um comentário na avaliação para ganhar XP extra.',
      'Adicione filmes às suas listas pessoais.',
    ]);
    expect(wrapper.text()).not.toMatch(/\b\d+\b|teto|limite|segundos|cooldown/i);
  });

  it('renders translated guidance in English', () => {
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { progression: en } } });
    const wrapper = mount(XpEarningGuide, {
      props: { extraEarningAvailable: true },
      global: { plugins: [i18n] },
    });
    expect(wrapper.get('summary').text()).toBe('How to earn XP');
    expect(wrapper.text()).toContain('Leave a comment with your rating to earn extra XP.');
    expect(wrapper.text()).not.toMatch(/\b\d+\b|cap|limit|seconds|cooldown/i);
  });
});
