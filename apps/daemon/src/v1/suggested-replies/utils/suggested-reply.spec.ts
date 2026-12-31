import { describe, expect, it } from 'vitest';

import { readSuggestedReply } from './suggested-reply';

const nothing = (chance: number | null) => ({
  status: 'none',
  reason: 'nothing',
  chance,
});

describe('readSuggestedReply', () => {
  it.each([
    ['write the tests and open the PR | 45', 'write the tests and open the PR'],
    ['Теперь тесты и PR | 60', 'Теперь тесты и PR'],
    ['мержи #11571 | 72', 'мержи #11571'],
    ['Готово, проверяй | 41', 'Готово, проверяй'],
    ['Let me know when it is live | 30', 'Let me know when it is live'],
    ['Да | 55', 'Да'],
    ['отлично, продолжай | 50', 'отлично, продолжай'],
    ['go with a | b split | 48', 'go with a | b split'],
    [
      'Теперь запусти тесты и пришли результат | 62',
      'Теперь запусти тесты и пришли результат',
    ],
    ['Кнопку сделай синей | 44', 'Кнопку сделай синей'],
    ['Меню сделай шире | 44', 'Меню сделай шире'],
    ['Новую версию выложи | 44', 'Новую версию выложи'],
    ['Хорошая идея, делай | 51', 'Хорошая идея, делай'],
    ['good, now run the tests | 51', 'good, now run the tests'],
    ['3 теста упали, посмотри | 47', '3 теста упали, посмотри'],
    ['Fix the date-picker - it jumps | 47', 'Fix the date-picker - it jumps'],
  ])('offers %j', (answer, text) => {
    expect(readSuggestedReply(answer, 'Add CSV export')).toMatchObject({
      status: 'ready',
      text,
    });
  });

  it('holds back a fit message below 30 percent, and keeps its number', () => {
    expect(readSuggestedReply('run the tests | 29', null)).toEqual({
      status: 'none',
      reason: 'low_chance',
      chance: 29,
    });
    expect(readSuggestedReply('run the tests | 30', null).status).toBe('ready');
  });

  it.each([
    '',
    'NONE',
    'run the tests',
    'run the tests | 101',
    'run the tests | soon',
    'They will likely ask for tests.\n\nWrite the tests | 45',
    'run the tests\n| 45',
    'run the tests |\n45',
    'run the\u2028tests | 45',
  ])(
    'reads nothing from an answer that is not one line with a number: %j',
    (answer) => {
      expect(readSuggestedReply(answer, null)).toEqual(nothing(null));
    },
  );

  it.each([
    'NONE | 90',
    'нечего предложить | 90',
    'nothing to suggest | 90',
    '(no message) | 90',
    'Reply: | 90',
    "I'll run the tests | 90",
    'Let me check the logs | 90',
    'Сделаю тесты | 90',
    'Сейчас проверю логи | 90',
    'Я запущу тесты | 90',
    'Спасибо, всё хорошо | 90',
    'Всё отлично | 90',
    'Отличная работа! | 90',
    'Отличная работа | 90',
    'Супер, всё получилось, спасибо | 90',
    'Great work, thank you | 90',
    'Looks good to me | 90',
    'Перепроверю тесты и вернусь с результатом | 90',
    'Хорошо, сейчас перезапущу сборку | 90',
    'Протестирую форму ещё раз | 90',
    "Ok, I'll run the tests | 90",
    '- run the tests | 90',
    '• run the tests | 90',
    '1. run the tests | 90',
    '2) run the tests | 90',
    '> run the tests | 90',
    'Thanks, merge it | 90',
    'Looks great | 90',
    '"run the tests" | 90',
    'запусти «тесты» | 90',
    '**run** the tests | 90',
    '/compact now | 90',
    'Run it! | 90',
    'tests | 90',
    'use ‹api key redacted› here | 90',
    'send it to person@example.com | 90',
    'one two three four five six seven eight nine ten eleven twelve thirteen | 90',
    `${'длинное'.repeat(12)} слово | 90`,
  ])('refuses words a person would not send as they stand: %j', (answer) => {
    expect(readSuggestedReply(answer, null)).toEqual(nothing(90));
  });

  it("refuses the person's own last message said again", () => {
    expect(readSuggestedReply('Запусти тесты | 80', 'запусти тесты.')).toEqual(
      nothing(80),
    );
  });
});
