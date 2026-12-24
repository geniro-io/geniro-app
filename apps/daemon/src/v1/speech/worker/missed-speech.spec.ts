import { describe, expect, it } from 'vitest';

import { type SampleRange, SPEECH_SAMPLE_RATE } from '../speech.types';
import { fullerOf, type Heard } from './missed-speech';

const at = (start: number, end: number): SampleRange => ({
  start: start * SPEECH_SAMPLE_RATE,
  end: end * SPEECH_SAMPLE_RATE,
});
const heard = (
  language: string,
  start: number,
  end: number,
  text: string,
): Heard => ({
  text,
  language,
  stretches: [{ ...at(start, end), text: ` ${text}` }],
});

describe('fullerOf', () => {
  it.each([
    ['a first sound', 'включи насос.', 'Отключи насос.', 'ru'],
    [
      'a last word',
      'A sparrow landed on the garden',
      'A sparrow landed on the garden chair.',
      'en',
    ],
    [
      'first words',
      'нарисован фиолетовый корабль.',
      'На обложке нарисован фиолетовый корабль.',
      'ru',
    ],
  ])('gives back %s a cut took off', (_what, clipped, whole, language) => {
    expect(
      fullerOf(clipped, [at(10.1, 12)], [heard(language, 10, 12, whole)]),
    ).toBe(whole);
  });

  it.each([
    [
      'a sentence that began before this part, which the part before it holds',
      'Пока лодка появится у маяка.',
      heard('ru', 8.9, 12, 'Подожди, пока лодка появится у маяка.'),
    ],
    [
      'other words of the same moment',
      'Дверь закрыта.',
      heard('ru', 10, 12, 'Проверь, закрыта ли дверь.'),
    ],
    [
      'words Whisper made up in the other language',
      'Проверь питание.',
      heard('en', 10, 12, 'Проверь питание вентиляции.'),
    ],
    [
      'a text a whole phrase longer',
      'Stop the pump.',
      heard('en', 10, 12, 'Stop the pump. Then close the big door.'),
    ],
    [
      'less than the part holds',
      'Отключи насос.',
      heard('ru', 10, 12, 'насос'),
    ],
  ])('leaves alone %s', (_what, text, other) => {
    expect(fullerOf(text, [at(10.1, 12)], [other])).toBe(text);
  });
});
