import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { GitChange } from '../../shared/contracts';
import { parseFileDiff } from './review-diff-model';
import { contextOf, type PlacedLines, placeInDiff } from './review-line-place';

const repo = mkdtempSync(join(tmpdir(), 'review-line-place-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));

type Rows = readonly string[];

/** The change git itself shows between two versions of a file; a null base is a new file. */
function changeOf(base: Rows | null, now: Rows): GitChange {
  const write = (name: string, rows: Rows): string => {
    writeFileSync(join(repo, name), rows.map((row) => `${row}\n`).join(''));
    return name;
  };
  const from = base === null ? '/dev/null' : write('a', base);
  const { stdout } = spawnSync(
    'git',
    ['diff', '--no-index', '--no-color', '--', from, write('b', now)],
    {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    },
  );
  return {
    path: 'src/a.ts',
    oldPath: null,
    status: base === null ? 'added' : 'modified',
    added: 0,
    removed: 0,
    diff: stdout,
  };
}

/** A pull request's host names no blobs. */
const fromHost = (change: GitChange): GitChange => ({
  ...change,
  diff: change.diff!.replace(/^index .*\n/m, ''),
});

/** A comment added on lines `line`–`end` while the screen showed `shown`. */
function commented(
  shown: GitChange,
  rows: Rows,
  line: number,
  { end = line, side = 'new' }: { end?: number; side?: 'new' | 'old' } = {},
): PlacedLines {
  const quote = rows.slice(line - 1, end).join('\n');
  return {
    side,
    folder: '/repo',
    startLine: line,
    endLine: end,
    quote,
    context: contextOf(
      side,
      quote,
      line,
      shown.diff!,
      parseFileDiff(shown.diff!),
    ),
  };
}

const placed = (comment: PlacedLines, now: GitChange) =>
  placeInDiff(comment, now, parseFileDiff(now.diff!));

const OUTDATED = { standing: 'outdated', start: null };
const at = (start: number) => ({ standing: 'stands', start });

const numbered = (count: number, word = 'base'): string[] =>
  Array.from({ length: count }, (_, index) => `${word} ${index + 1}`);

const BODY = [
  '  const a = 1;',
  '  const b = 2;',
  '  const c = 3;',
  '  save(a, b, c);',
  '  const d = 4;',
  '  const e = 5;',
  '}',
];
const TWO = ['function one() {', ...BODY, '', 'function two() {', ...BODY, ''];

describe('a comment in one of two sections with the same code', () => {
  const survivor = ['// x', '// y', 'function second() {', ...BODY, ''];

  it.each([2, 3, 5, 8])(
    'is Outdated, not moved into the other section, once its own is deleted (line %i)',
    (line) => {
      const picking = [...TWO, 'tail edited'];
      const base = [...TWO, 'tail'];

      expect(
        placed(
          commented(changeOf(base, picking), picking, line),
          changeOf(base, [...survivor, 'tail edited']),
        ),
      ).toEqual(OUTDATED);
      expect(
        placed(
          commented(changeOf(null, picking), picking, line),
          changeOf(null, [...survivor, 'tail edited']),
        ),
      ).toEqual(OUTDATED);
    },
  );

  it('is Outdated when the section left was the one the change had added', () => {
    const base = [...TWO.slice(0, 9), 'tail'];
    const picking = [...TWO, 'tail'];

    for (const line of [2, 3, 5, 8]) {
      expect(
        placed(
          commented(changeOf(base, picking), picking, line),
          changeOf(base, [...survivor, 'tail']),
        ),
      ).toEqual(OUTDATED);
    }
  });

  it('stays in its section when the other one is deleted or the file changes elsewhere', () => {
    const base = [...numbered(20), ...TWO, 'tail'];
    const picking = [...base.slice(0, -1), 'tail edited'];
    const comment = commented(changeOf(base, picking), picking, 24);

    expect(placed(comment, changeOf(base, ['// x', ...picking])).start).toBe(
      25,
    );
    expect(
      placed(comment, changeOf(base, [...base.slice(0, 29), 'tail edited']))
        .start,
    ).toBe(24);
  });
});

describe('a comment whose line moved while a copy took its old number', () => {
  const base = numbered(40);
  const picking = [...base.slice(0, 19), 'total();', ...base.slice(19)];
  const moved = [
    ...base.slice(0, 10),
    ...numbered(9, 'new'),
    'total();',
    ...numbered(5, 'more'),
    ...base.slice(10, 19),
    'total();',
    ...base.slice(19),
  ];

  it('goes with its line, in a diff its host sent too', () => {
    const shown = changeOf(base, picking);
    const now = changeOf(base, moved);

    expect(placed(commented(shown, picking, 20), now)).toEqual(at(35));
    expect(
      placed(commented(fromHost(shown), picking, 20), fromHost(now)),
    ).toEqual(at(35));
  });

  it('goes with its line in a file the change added', () => {
    expect(
      placed(
        commented(changeOf(null, picking), picking, 20),
        changeOf(null, moved),
      ),
    ).toEqual(at(35));
  });

  it('goes with a line the base had', () => {
    const edited = [...picking.slice(0, 21), 'edited', ...picking.slice(22)];
    const now = [...moved.slice(0, 36), 'edited', ...moved.slice(37)];

    expect(
      placed(
        commented(changeOf(picking, edited), edited, 20),
        changeOf(picking, now),
      ),
    ).toEqual(at(35));
  });
});

describe('a comment whose line is gone', () => {
  const base = numbered(50);
  const picking = [...base.slice(0, 9), ...BODY, ...base.slice(9)];
  const comment = commented(changeOf(base, picking), picking, 13);

  it('is Outdated when its block was deleted and pasted elsewhere in the file', () => {
    for (const to of [3, 40]) {
      const pasted = [...base.slice(0, to), ...BODY, ...base.slice(to)];

      expect(placed(comment, changeOf(base, pasted))).toEqual(OUTDATED);
    }
  });

  it('is Outdated when one side of its line is rewritten and another line reads the same', () => {
    const now = [...picking];
    now[13] = 'rewritten';
    now.splice(9, 0, BODY[3]!);

    expect(placed(comment, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is Outdated when its line is rewritten and a copy stands nearby', () => {
    const now = [...picking];
    now[12] = '  save(a);';
    now.splice(8, 0, BODY[3]!);

    expect(placed(comment, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is back on its line once the diff is as it was', () => {
    expect(placed(comment, changeOf(base, picking))).toEqual(at(13));
  });

  it('is Outdated once a base line it stood on is removed, though a copy is added', () => {
    const edited = [...base.slice(0, 19), 'edited', ...base.slice(20)];
    const kept = commented(changeOf(base, edited), edited, 18);
    const now = [
      ...base.slice(0, 17),
      ...base.slice(18, 40),
      'base 18',
      ...base.slice(40),
    ];

    expect(placed(kept, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is Outdated when an added copy has more of its neighbours than the line git kept', () => {
    const edited = [...base.slice(0, 23), 'edited', ...base.slice(24)];
    const kept = commented(changeOf(base, edited), edited, 20);
    const now = [
      ...base.slice(0, 10),
      ...base.slice(16, 23),
      ...base.slice(10, 20),
      'rewritten',
      ...base.slice(22),
    ];

    expect(placed(kept, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is Outdated when a line is put in the middle of a range the base had', () => {
    const edited = [...base.slice(0, 19), 'edited', ...base.slice(20)];
    const range = commented(changeOf(base, edited), edited, 21, { end: 23 });
    const split = [...edited.slice(0, 21), 'x', ...edited.slice(21)];

    expect(placed(range, changeOf(base, split))).toEqual(OUTDATED);
  });

  it('is Outdated when a line is put in the middle of its range', () => {
    const range = commented(changeOf(base, picking), picking, 10, { end: 12 });
    const split = [...picking.slice(0, 10), 'x', ...picking.slice(10)];

    expect(placed(range, changeOf(base, split))).toEqual(OUTDATED);
  });
});

describe('a comment while the code around it changes', () => {
  const base = numbered(60);

  it('follows a line the base has past edits above it, shown by no hunk too', () => {
    const picking = [...base.slice(0, 29), 'edited', ...base.slice(30)];
    const comment = commented(changeOf(base, picking), picking, 32);

    expect(placed(comment, changeOf(base, ['a', 'b', ...picking]))).toEqual(
      at(34),
    );
    expect(placed(comment, changeOf(base, ['a', 'b', ...base]))).toEqual({
      standing: 'unchecked',
      start: 34,
    });
    expect(
      placed(
        commented(fromHost(changeOf(base, picking)), picking, 32),
        fromHost(changeOf(base, ['a', 'b', ...base])),
      ),
    ).toEqual(OUTDATED);
  });

  it('follows an added line past lines put right above it and below it', () => {
    const rows = numbered(30, 'line');
    const comment = commented(changeOf(null, rows), rows, 20);
    const now = [
      'import a;',
      ...rows.slice(0, 19),
      'x',
      ...rows.slice(19, 28),
      'y',
      ...rows.slice(28),
    ];

    expect(placed(comment, changeOf(null, now))).toEqual(at(22));
  });

  it('keeps a comment on a brace that was among removed braces from the start', () => {
    const old = ['a {', '}', 'b {', '}', 'c {', '}', ...numbered(20)];
    const picking = ['a1 {', '}', 'c1 {', ...numbered(20)];
    const shown = changeOf(old, picking);
    const now = changeOf(old, [...picking.slice(0, -1), 'edited']);

    expect(placed(commented(shown, picking, 2), now)).toEqual(at(2));
  });

  it('is Outdated once the file is measured against another base', () => {
    const brace = [...base.slice(0, 20), '}', '}', ...base.slice(20)];
    const edit = (rows: Rows) => [
      'edited',
      ...rows.slice(1, 20),
      'x',
      ...rows.slice(20),
    ];
    const comment = commented(changeOf(brace, edit(brace)), edit(brace), 23);
    const rebased = ['new in base', ...brace];
    const now = changeOf(rebased, edit(rebased));

    expect(placed(comment, now)).toEqual(OUTDATED);
  });
});

describe('a comment past what a cut diff shows', () => {
  it('is neither Outdated nor placed', () => {
    const base = numbered(60);
    const picking = [...base.slice(0, 29), 'edited', ...base.slice(30)];
    const now = changeOf(base, ['a', ...picking]);
    const cut = now.diff!.slice(0, now.diff!.lastIndexOf('@@ -'));
    const truncated = {
      ...now,
      diff: `${cut}\n… 9 more lines — open the file to read the rest.`,
    };

    for (const line of [30, 32]) {
      expect(
        placed(commented(changeOf(base, picking), picking, line), truncated),
      ).toEqual({ standing: 'unchecked', start: null });
    }
    expect(
      placed(
        commented(changeOf(base, picking), base, 30, { side: 'old' }),
        truncated,
      ),
    ).toEqual({ standing: 'unchecked', start: null });
  });
});

describe('a comment on a removed line', () => {
  const base = [...numbered(10), '}', ...numbered(20, 'more'), '}', 'tail'];
  const removed = [...base.slice(0, 10), ...base.slice(11)];
  const comment = commented(changeOf(base, removed), base, 11, {
    side: 'old',
  });

  it('keeps its number through an edit elsewhere', () => {
    expect(placed(comment, changeOf(base, ['a', ...removed]))).toEqual(at(11));
  });

  it('is Outdated once it is restored, still shown around another change', () => {
    const now = [...base.slice(0, 9), 'edited', ...base.slice(10)];

    expect(placed(comment, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is Outdated where its host measures the file against another base with the same text at its number', () => {
    const grown = ['}', ...base];
    const now = [...grown.slice(0, 10), ...grown.slice(12)];
    const other = [...numbered(10, 'up'), '}', ...base];
    const without = [...other.slice(0, 10), ...other.slice(11)];
    const made = commented(fromHost(changeOf(base, removed)), base, 11, {
      side: 'old',
    });

    expect(placed(made, fromHost(changeOf(grown, now)))).toEqual(OUTDATED);
    expect(placed(made, fromHost(changeOf(other, without)))).toEqual(OUTDATED);
  });

  it('is Outdated, not moved to another removed line that reads the same, once it is restored', () => {
    const other = [...base.slice(0, 31), ...base.slice(32)];

    expect(placed(comment, changeOf(base, other))).toEqual(OUTDATED);
    expect(
      placed(
        commented(fromHost(changeOf(base, removed)), base, 11, { side: 'old' }),
        fromHost(changeOf(base, other)),
      ),
    ).toEqual(OUTDATED);
  });
});

describe('a comment made before its surroundings were kept', () => {
  it('takes the line nearest its old number that reads the same', () => {
    const rows = ['a', 'total();', 'b', 'c', 'total();'];
    const now = changeOf(null, rows);
    const comment = { ...commented(now, rows, 5), context: null };

    expect(placed({ ...comment, startLine: 4, endLine: 4 }, now)).toEqual(
      at(5),
    );
  });
});
