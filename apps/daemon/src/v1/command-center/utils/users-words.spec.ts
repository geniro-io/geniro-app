import { describe, expect, it } from 'vitest';

import { isBareAssent, speaksOfIrreversible, wordsWithin } from './users-words';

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
  ])('hears none in "%s"', (text) => {
    expect(speaksOfIrreversible(text)).toBe(false);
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
