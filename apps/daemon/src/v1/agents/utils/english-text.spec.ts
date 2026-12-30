import { describe, expect, it } from 'vitest';

import { notEnglishIn, notEnglishInEdits } from './english-text';

describe('notEnglishIn', () => {
  it.each([
    ['Cyrillic', 'Проверь код перед сдачей.'],
    ['Greek', 'Ελέγξτε τον κώδικα πριν από την παράδοση.'],
    ['Chinese', '提交前检查代码。'],
    ['Japanese', 'コードを確認してください。'],
    ['Korean', '제출 전에 코드를 확인하세요.'],
  ])('finds %s text', (_script, text) => {
    expect(notEnglishIn(text)).toBe(text);
  });

  it('finds a foreign word inside an English sentence', () => {
    expect(notEnglishIn('Always run the тесты before handing over.')).toBe(
      'Always run the тесты before handing over.',
    );
  });

  it('answers the first foreign line only, trimmed and clipped to 120 characters', () => {
    const long = 'Проверь'.repeat(40);

    expect(notEnglishIn(`Keep commits small.\n  ${long}  \nЕщё.`)).toBe(
      long.slice(0, 120),
    );
  });

  it.each([
    ['backticks', 'When the user types `продолжай`, resume the task.'],
    ['straight quotes', 'Copy the heading "Проверка" exactly.'],
    ['curly quotes', 'Copy the heading “Проверка” exactly.'],
    ['guillemets', 'The phone button reads «Отправить».'],
  ])('passes a literal phrase in %s', (_marks, text) => {
    expect(notEnglishIn(text)).toBeNull();
  });

  it('still finds foreign text outside the quoted literal of the same line', () => {
    const line = 'Copy the heading "Проверка" и затем отправь отчёт.';

    expect(notEnglishIn(line)).toBe(line);
  });

  it('passes English with accented Latin words, names and symbols', () => {
    expect(
      notEnglishIn(
        'Ask the réviseur (naïve façade) — run `pnpm lint:fix` → 100% ≥ 90.',
      ),
    ).toBeNull();
    expect(notEnglishIn('')).toBeNull();
  });
});

describe('notEnglishInEdits', () => {
  const RU = 'Всегда проверяй тесты перед сдачей.';

  it('refuses foreign text a find/replace would write', () => {
    expect(
      notEnglishInEdits([{ find: 'Always run tests.', replace: RU }]),
    ).toBe(RU);
  });

  it('passes a find/replace that translates foreign text into English', () => {
    expect(
      notEnglishInEdits([{ find: RU, replace: 'Always check the tests.' }]),
    ).toBeNull();
  });

  it('refuses foreign text set as a value string', () => {
    expect(
      notEnglishInEdits([{ path: 'members/builder/instructions', value: RU }]),
    ).toBe(RU);
  });

  it('refuses foreign text nested in a member or a block set whole', () => {
    expect(
      notEnglishInEdits([
        {
          path: 'members/-',
          value: { id: 'qa', name: 'QA', agent: 'claude', role: RU },
        },
      ]),
    ).toBe(RU);
    expect(
      notEnglishInEdits([
        {
          path: 'instructionBlocks/-',
          value: { id: 'x', title: 'Settings', text: RU, audience: 'everyone' },
        },
      ]),
    ).toBe(RU);
    expect(
      notEnglishInEdits([
        { path: 'stages', value: [{ id: 's', title: 'Review', goal: RU }] },
      ]),
    ).toBe(RU);
  });

  it('looks at every edit, not only the first', () => {
    expect(
      notEnglishInEdits([
        { path: 'members/builder/model', value: 'opus' },
        { path: 'members/builder/role', remove: true },
        { find: 'a', replace: RU },
      ]),
    ).toBe(RU);
  });

  it('passes member names, ids, avatars and profile folders', () => {
    expect(
      notEnglishInEdits([
        { path: 'members/builder/name', value: 'Аня Инженер' },
        { path: 'members/builder/configDir', value: '/Users/Проект/.claude' },
        {
          path: 'members/-',
          value: { id: 'anya', name: 'Аня', agent: 'claude', role: 'Builds.' },
        },
      ]),
    ).toBeNull();
  });

  it('passes removals and values that carry no text', () => {
    expect(
      notEnglishInEdits([
        { path: 'instructionBlocks/x', remove: true },
        { path: 'members/builder/autoCompactPercent', value: 60 },
        { path: 'stages/review/requireGoals', value: true },
        { path: 'instructionBlocks/x/audience', value: ['builder'] },
      ]),
    ).toBeNull();
  });
});
