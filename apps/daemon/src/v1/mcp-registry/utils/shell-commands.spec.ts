import { describe, expect, it } from 'vitest';

import { shellCommands } from './shell-commands';

const wordsOf = (text: string): string[][] =>
  shellCommands(text).map((words) => words.map((word) => word.text));

describe('shellCommands', () => {
  it.each<[string, string[][]]>([
    ['npx -y docs', [['npx', '-y', 'docs']]],
    ['cd /srv && npx docs; true', [['cd', '/srv'], ['npx', 'docs'], ['true']]],
    ['echo \'a; npx b\' "c && d"', [['echo', 'a; npx b', 'c && d']]],
    ['if true; then npx docs; fi', [['true'], ['npx', 'docs'], ['fi']]],
    ['# npx no\nnpx yes', [['npx', 'yes']]],
    [
      'KEY=$(cat "$HOME/a b") npx docs',
      [['KEY=$(cat "$HOME/a b")', 'npx', 'docs']],
    ],
    ['a\\ b "c\\"d"', [['a b', 'c"d']]],
    ['npx docs "left open', [['npx', 'docs']]],
  ])('reads %s', (text, words) => {
    expect(wordsOf(text)).toEqual(words);
  });

  it('keeps where each word stands and whether the shell fills it', () => {
    const [words] = shellCommands(`"$BIN/npx" '$literal' docs`);

    expect(words).toEqual([
      { raw: '"$BIN/npx"', text: '$BIN/npx', expands: true, start: 0, end: 10 },
      {
        raw: "'$literal'",
        text: '$literal',
        expands: false,
        start: 11,
        end: 21,
      },
      { raw: 'docs', text: 'docs', expands: false, start: 22, end: 26 },
    ]);
  });
});
