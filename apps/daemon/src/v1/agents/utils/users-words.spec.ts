import { describe, expect, it } from 'vitest';

import {
  isBareAssent,
  isRecommended,
  namesNumber,
  speaksOfIrreversible,
  wordsWithin,
} from './users-words';

describe('wordsWithin', () => {
  it('finds a quote whatever its case, spacing and quote marks, only as whole words', () => {
    const text = 'For the  webhook queue take «Exponential», ok?';

    expect(
      wordsWithin(text, 'webhook queue take "exponential"'),
    ).not.toBeNull();
    expect(wordsWithin(text, 'web')).toBeNull();
    expect(wordsWithin(text, 'take linear')).toBeNull();
    expect(wordsWithin(text, ' .. ')).toBeNull();
  });
});

describe('namesNumber', () => {
  it.each([
    ['do the second one', 2],
    ['третье не нужно', 3],
    ['2 и 4 не нужны', 4],
    ['1–3 are not needed', 2],
  ])('hears in "%s" item %d', (words, number) => {
    expect(namesNumber(words, number)).toBe(true);
  });

  it.each([
    ['do the second one', 1],
    ['item 12', 2],
    ['p2, item 1: not needed', 2],
    ['1-3', 4],
    ['not needed', 1],
    ['всё понятно, спасибо', 1],
    ['в пятницу', 5],
  ])('does not hear in "%s" item %d', (words, number) => {
    expect(namesNumber(words, number)).toBe(false);
  });
});

describe('speaksOfIrreversible', () => {
  it.each([
    'Merge it',
    'смержи',
    'можно сливать',
    'delete the branch',
    'удали это',
    'выпускай релиз',
    'Deploy to staging?',
    'выкатываем',
    'on prod',
    'на проде',
    'да, публикуй',
    'опубликовать',
    'send the email',
    'отправь',
    'pay the invoice',
    'оплати',
    'Force-push?',
    'форс-пуш',
    'git reset',
    'сбрось',
    'влить',
    'влей',
    'вольём',
    'вмержат сами',
    'появится от вашего имени',
    'примерно $140',
  ])('hears it in "%s"', (text) => {
    expect(speaksOfIrreversible(text)).toBe(true);
  });

  it.each([
    'take exponential',
    'show the product page',
    'продолжай',
    'emerge later',
    'enforce the limit',
    'возьми второй вариант',
    'не удалось открыть',
    'что влияет на скорость',
  ])('hears none in "%s"', (text) => {
    expect(speaksOfIrreversible(text)).toBe(false);
  });
});

describe('isRecommended', () => {
  it('reads the mark in the words agents write it in', () => {
    expect(
      ['(Recommended)', '(рекомендую)', '(советую)', '(совет)'].map((mark) =>
        isRecommended(`Да, влить ${mark}`),
      ),
    ).toEqual([true, true, true, true]);
    expect(isRecommended('Да, влить (советский вариант)')).toBe(false);
  });
});

describe('isBareAssent', () => {
  it('tells words that name nothing from words that say what they answer', () => {
    for (const words of ['yes', 'Да.', 'ok, go ahead', '2', 'the first one']) {
      expect(isBareAssent(words), words).toBe(true);
    }
    for (const words of [
      'take exponential',
      'yes for billing',
      'да, на вебхуки',
    ]) {
      expect(isBareAssent(words), words).toBe(false);
    }
  });
});
