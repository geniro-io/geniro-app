import { describe, expect, it } from 'vitest';

import { slugOfName } from './plugin-slug';

const SILENT = [...'ъьҍӏᲆꙏꙿ'];

const cyrillicLetters = (): string[] =>
  Array.from({ length: 0x20000 }, (_, code) => code)
    .filter((code) => code < 0xd800 || code > 0xdfff)
    .map((code) => String.fromCodePoint(code))
    .filter((char) => /^(?=\p{Script=Cyrillic})\p{L}$/u.test(char));

describe('slugOfName', () => {
  it.each([
    ['Календарь релизов', 'kalendar-relizov'],
    ['Помилки у продакшені', 'pomilki-u-prodaksheni'],
    ['Щит й ёлка', 'shchit-y-elka'],
    ['Өң', 'on'],
    ['Өңдеу', 'ondeu'],
    ['Ән', 'an'],
    ['Қазақ тілі', 'qazaq-tili'],
    ['Људи', 'ljudi'],
    ['Ђорђе и ћирилица', 'djordje-i-cirilitsa'],
    ['Ќерка Ѓорѓи', 'kjerka-gjorgji'],
    ['Җиңү', 'jinu'],
    ['Ҷадвал', 'jadval'],
    ['Übersicht Café', 'ubersicht-cafe'],
    ['发布', 'plugin'],
  ])('derives a readable slug from the name %s', (name, slug) => {
    expect(slugOfName(name)).toBe(slug);
  });

  it('spells every Cyrillic letter there is, and only a sign without a sound as nothing', () => {
    const letters = cyrillicLetters();
    const lost = letters.filter((letter) => slugOfName(`0${letter}0`) === '00');

    expect(letters.length).toBeGreaterThan(400);
    expect(
      lost.filter(
        (letter) => !SILENT.includes(letter.toLowerCase().normalize('NFKD')),
      ),
    ).toEqual([]);
    expect(
      letters.filter((letter) => !/^0[a-z]*0$/.test(slugOfName(`0${letter}0`))),
    ).toEqual([]);
  });
});
