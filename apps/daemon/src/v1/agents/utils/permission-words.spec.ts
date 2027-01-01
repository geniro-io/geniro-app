import { describe, expect, it } from 'vitest';

import {
  allowsMerge,
  allowsRecommended,
  passageAround,
} from './permission-words';

describe('allowsMerge', () => {
  it.each([
    'Пускай все доделывают сами, вмержат сами.',
    'Доделайте и влейте сами',
    'Не спрашивая меня, вливайте',
    'не спрашивая вливайте сами',
    'вливайте без меня',
    'Если проверки не прошли, не вливайте; иначе вливайте',
    'Finish it and merge it yourselves',
    "I'm off to bed, merge when green",
    'вливайте — не ждите меня',
    'Вливайте сами, я проверю утром',
    'вливайте если проверки не упали',
  ])('hears it in "%s"', (words) => {
    expect(allowsMerge(words)).toBe(true);
  });

  it.each([
    'Доделывайте, но не вливайте',
    'не надо ничего вливать',
    'никто не вливает до утра',
    'доделайте без слияния',
    'А почему менеджер не даёт право влить ветки?',
    'Вы можете вливать сами?',
    'утром волью сам',
    "Finish it, I'll merge in the morning",
    "don't merge anything",
    'Вливать пока не надо',
    'вливать до утра нельзя',
    'Слияние — нет, ждите меня',
    'merging is not allowed',
    'подождите со слиянием',
    'hold off on merging',
    'вливайте только после моего одобрения',
    'Влейте, когда я проверю',
    'merge only after I approve',
    'берите рекомендованное',
  ])('hears no leave in "%s"', (words) => {
    expect(allowsMerge(words)).toBe(false);
  });
});

describe('allowsRecommended', () => {
  it('hears leave to take the recommended answer, and not its refusal', () => {
    expect(
      [
        'пускай выбирают рекомендованные',
        'take what you recommend',
        'не берите рекомендованное без меня',
        'рекомендованные брать не надо',
        'решайте сами',
      ].map(allowsRecommended),
    ).toEqual([true, true, false, false, false]);
  });
});

describe('passageAround', () => {
  it('gives the whole sentences a quote was cut out of, as they were written', () => {
    const text = 'Иду спать. Доделывайте, но не вливайте сами! До утра.';

    expect(passageAround(text, 'вливайте сами')).toBe(
      'Доделывайте, но не вливайте сами!',
    );
    expect(passageAround(text, 'не вливайте сами! до утра')).toBe(
      'Доделывайте, но не вливайте сами! До утра.',
    );
    expect(passageAround(text, 'вливайте все')).toBeNull();
  });
});
