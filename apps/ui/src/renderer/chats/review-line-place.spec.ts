import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { GitChange } from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import { parseFileDiff } from './review-diff-model';
import {
  contextOf,
  contextOfDiff,
  type PlacedLines,
  placeInDiff,
} from './review-line-place';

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
    startLine: line,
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

  it('stays in its section when the file changes elsewhere, and is Outdated when the other one is deleted', () => {
    const base = [...numbered(20), ...TWO, 'tail'];
    const picking = [...base.slice(0, -1), 'tail edited'];
    const comment = commented(changeOf(base, picking), picking, 24);

    expect(placed(comment, changeOf(base, ['// x', ...picking])).start).toBe(
      25,
    );
    expect(
      placed(comment, changeOf(base, [...base.slice(0, 29), 'tail edited'])),
    ).toEqual(OUTDATED);
  });
});

describe('a comment in a function that is copied', () => {
  const fn = (name: string, body: Rows): string[] => [
    `function ${name}() {`,
    ...body,
    '}',
    '',
  ];
  const body = numbered(8, '  step');
  const around = (functions: Rows): string[] => [
    ...numbered(5, 'head'),
    ...functions,
    'tail',
  ];
  const near = body.with(5, '  edited');

  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'is Outdated, not moved into the copy, when line %i of its own is then edited',
    (edited) => {
      const picking = around(fn('checkout', near));
      const copy = fn('quote', near);
      const own = fn('checkout', near.with(edited, '  changed'));

      for (const base of [null, around(fn('checkout', body)), around([])]) {
        const comment = commented(changeOf(base, picking), picking, 10);

        for (const now of [
          [...copy, ...own],
          [...own, ...copy],
        ]) {
          expect(placed(comment, changeOf(base, around(now)))).toEqual(
            OUTDATED,
          );
        }
      }
    },
  );

  it.each([
    ['over', 2],
    ['under', 4],
  ])(
    'is Outdated when its own line is rewritten with the one %s it too',
    (_, beside) => {
      const picking = around(fn('checkout', near));
      const own = near.with(3, '  rewritten').with(beside, '  changed');
      const now = [...fn('quote', near), ...fn('checkout', own)];

      for (const base of [null, around(fn('checkout', body))]) {
        expect(
          placed(
            commented(changeOf(base, picking), picking, 10),
            changeOf(base, around(now)),
          ),
        ).toEqual(OUTDATED);
      }
    },
  );

  it.each([
    ['rewritten', (own: Rows) => own.with(4, '  rewritten')],
    ['deleted with its function', () => []],
  ])(
    'is Outdated when its line is %s and the function had a twin from the start',
    (_, change) => {
      const own = fn('checkout', body);
      const twin = fn('quote', body);
      const picking = around([...own, ...twin]);

      expect(
        placed(
          commented(changeOf(null, picking), picking, 10),
          changeOf(null, around([...change(own), ...twin])),
        ),
      ).toEqual(OUTDATED);
    },
  );

  it('stays on its line when an edit shows an unchanged one elsewhere that reads the same', () => {
    const base = [...numbered(5), 'total();', ...numbered(20, 'mid')];
    const all = [...base, 'total();', ...numbered(5, 'end')];
    const picking = all.with(6, 'edited');

    expect(
      placed(
        commented(changeOf(all, picking), picking, 6),
        changeOf(all, picking.with(28, 'edited too')),
      ),
    ).toEqual(at(6));
  });

  it('follows its line past a line put over it and another right under it', () => {
    const picking = around(fn('checkout', near));
    const own = ['x', ...near.slice(0, 4), 'y'];

    for (const base of [null, around(fn('checkout', body))]) {
      expect(
        placed(
          commented(changeOf(base, picking), picking, 10),
          changeOf(base, around(fn('checkout', [...own, ...near.slice(4)]))),
        ),
      ).toEqual(at(11));
    }
  });
});

describe('a comment on the last line a hunk shows', () => {
  const steps = numbered(6, '  step');
  const quote = ['function quote() {', ...steps, '}', ''];
  const own = ['function checkout() {', ...steps, '}', ''];
  const head = ['import a', 'import b', 'import c', ''];
  const picking = [...head, ...own];

  it.each([
    ['the function’s declaration', 5],
    ['an import over the function', 3],
  ])(
    'is Outdated once the function is copied and the line rewritten, where %s was edited',
    (_, edited) => {
      const base = picking.with(edited - 1, 'before');
      const shown = changeOf(base, picking);
      const line = edited + 3;
      const rewritten = picking
        .with(line - 1, '  rewritten')
        .slice(head.length);

      for (const now of [
        [...quote, ...rewritten],
        [...rewritten, ...quote],
      ]) {
        expect(
          placed(
            commented(shown, picking, line),
            changeOf(base, [...head, ...now]),
          ),
        ).toEqual(OUTDATED);
      }
    },
  );
});

describe('a comment in a function whose twin the change removed', () => {
  it('is Outdated, not moved into an edited copy put above it later', () => {
    const steps = numbered(6, '  step');
    const fn = (name: string, body: Rows): string[] => [
      `function ${name}() {`,
      ...body,
      '}',
      '',
    ];
    const head = ['import a', 'import b', ''];
    const base = [...head, ...fn('checkout', steps), ...fn('refund', steps)];
    const picking = [...head, ...fn('checkout', steps)];
    const shown = changeOf(base, picking);

    for (const line of [5, 6, 7, 8, 9, 10]) {
      const comment: PlacedLines = {
        ...commented(shown, picking, line),
        context: contextOf(
          'new',
          picking[line - 1]!,
          line,
          shown.diff!,
          parseFileDiff(shown.diff!),
          new Map(picking.map((row, index) => [index + 1, row])),
        ),
      };
      const now = [
        ...head,
        ...fn('quote', ['  more', ...steps]),
        ...fn('checkout', steps),
      ];

      expect(placed(comment, changeOf(base, now))).toEqual(OUTDATED);
    }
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

  it('is Outdated, in a diff its host sent too', () => {
    const shown = changeOf(base, picking);
    const now = changeOf(base, moved);

    expect(placed(commented(shown, picking, 20), now)).toEqual(OUTDATED);
    expect(
      placed(commented(fromHost(shown), picking, 20), fromHost(now)),
    ).toEqual(OUTDATED);
  });

  it('is Outdated in a file the change added', () => {
    expect(
      placed(
        commented(changeOf(null, picking), picking, 20),
        changeOf(null, moved),
      ),
    ).toEqual(OUTDATED);
  });

  it('is Outdated on a line the base had', () => {
    const edited = [...picking.slice(0, 21), 'edited', ...picking.slice(22)];
    const now = [...moved.slice(0, 36), 'edited', ...moved.slice(37)];

    expect(
      placed(
        commented(changeOf(picking, edited), edited, 20),
        changeOf(picking, now),
      ),
    ).toEqual(OUTDATED);
  });
});

describe('a comment in one of two functions alike, which are then swapped', () => {
  const fn = (name: string, body: Rows): string[] => [
    `export function ${name}() {`,
    ...body,
    '}',
    '',
  ];
  const body = BODY.slice(0, 4);
  const edited = ['  const a = 9;', ...body.slice(1)];
  const log = fn('log', numbered(4, '  trace'));

  it('is Outdated, not moved into the other one, though git kept its base line there', () => {
    const picking = [...log, ...fn('checkout', edited), ...fn('refund', body)];

    expect(
      placed(
        commented(
          changeOf(
            [...log, ...fn('checkout', body), ...fn('refund', body)],
            picking,
          ),
          picking,
          12,
        ),
        changeOf(
          [...log, ...fn('checkout', body), ...fn('refund', body)],
          [...fn('refund', body), ...fn('checkout', edited)],
        ),
      ),
    ).toEqual(OUTDATED);
  });
});

describe('a comment on a line opened around a hunk', () => {
  const base = [
    ...numbered(12, 'note'),
    'function checkout() {',
    ...BODY,
    ...numbered(12, 'end'),
    'version 1',
  ];
  const picking = [...base.slice(0, -1), 'version 2'];
  const shown = changeOf(base, picking);
  const comment: PlacedLines = {
    ...commented(shown, picking, 17),
    context: contextOf(
      'new',
      picking[16]!,
      17,
      shown.diff!,
      parseFileDiff(shown.diff!),
      new Map(picking.map((row, index) => [index + 1, row])),
    ),
  };

  it('is Outdated when a copy of its function is put above it and its own is edited', () => {
    const now = [
      ...picking.slice(0, 12),
      'function quote() {',
      ...BODY,
      '',
      'function checkout() {',
      ...BODY.with(4, '  const d = 40;'),
      ...picking.slice(20),
    ];

    expect(placed(comment, changeOf(base, now))).toEqual(OUTDATED);
  });

  it('is Outdated when a copy of its function is put above it, its line in no hunk, and the line itself is rewritten', () => {
    const steps = numbered(20, '  step');
    const file = ['function checkout() {', ...steps, '}', 'version 1'];
    const edited = file.with(-1, 'version 2');
    const first = changeOf(file, edited);
    const opened: PlacedLines = {
      ...commented(first, edited, 11),
      context: contextOf(
        'new',
        edited[10]!,
        11,
        first.diff!,
        parseFileDiff(first.diff!),
        new Map(edited.map((row, index) => [index + 1, row])),
      ),
    };
    const now = changeOf(file, [
      'function quote() {',
      ...steps,
      '}',
      'function checkout() {',
      ...steps.with(9, '  rewritten'),
      ...edited.slice(-2),
    ]);

    expect(placed(opened, changeOf(file, ['x', ...edited])).start).toBe(12);
    expect(placed(opened, now)).toEqual(OUTDATED);
  });

  it('follows its line past edits above it', () => {
    expect(placed(comment, changeOf(base, ['x', ...picking])).start).toBe(18);
  });
});

describe('a comment once the base moved under the change', () => {
  const base = numbered(30);
  const mine = base.toSpliced(20, 0, 'added();').toSpliced(9, 1);
  const header = ['// one', '// two', '// three'];
  const shown = changeOf(base, mine);
  const merged = changeOf([...header, ...base], [...header, ...mine]);

  it.each([
    ['an added line', mine, 20, 'new'],
    ['an unchanged line', mine, 19, 'new'],
    ['a removed line', base, 10, 'old'],
  ] as const)('on %s goes with it', (_, rows, line, side) => {
    expect(placed(commented(shown, rows, line, { side }), merged)).toEqual(
      at(line + 3),
    );
    expect(
      placed(
        commented(fromHost(shown), rows, line, { side }),
        fromHost(merged),
      ),
    ).toEqual(at(line + 3));
  });

  it('is Outdated when its section went and another with the same code is left', () => {
    const two = [...TWO, 'tail'];
    const picking = [...TWO, 'tail edited'];

    expect(
      placed(
        commented(
          changeOf(two, ['function one(x) {', ...picking.slice(1)]),
          ['function one(x) {', ...picking.slice(1)],
          4,
        ),
        changeOf(
          [...header, ...two],
          [...header, 'function second() {', ...BODY, '', 'tail edited'],
        ),
      ),
    ).toEqual(OUTDATED);
  });

  it('goes with a line at the edge of what the change shows', () => {
    const comment: PlacedLines = {
      ...commented(shown, mine, 18),
      context: contextOf(
        'new',
        mine[17]!,
        18,
        shown.diff!,
        parseFileDiff(shown.diff!),
        new Map(mine.map((row, index) => [index + 1, row])),
      ),
    };

    expect(placed(comment, merged)).toEqual(at(21));
  });

  it('is Outdated when its added line went, though the base has one that now reads the same all around', () => {
    const twin = [...base.slice(0, 5), ...BODY.slice(0, 6), ...base.slice(5)];
    const picking = [...twin.slice(0, 30), ...BODY, ...twin.slice(30)];
    const now = [
      ...header,
      ...twin.slice(0, 5),
      'x',
      ...BODY,
      ...twin.slice(11),
    ];

    expect(
      placed(
        commented(changeOf(twin, picking), picking, 34),
        changeOf([...header, ...twin], now),
      ),
    ).toEqual(OUTDATED);
  });

  it('is Outdated when its line went and its old number holds one that reads the same', () => {
    const blocks = Array.from({ length: 6 }, (_, k) => [
      `open(${k});`,
      'run();',
      'save();',
      '}',
      '',
      '',
    ]);
    const rows = blocks.flat();
    const picking = rows.with(19, 'rerun();');
    const upstream = ['up();', 'run();', 'save();', '}', '', '', ...rows];

    expect(
      placed(
        commented(changeOf(rows, picking), picking, 22),
        changeOf(upstream, upstream.toSpliced(24, 6)),
      ),
    ).toEqual(OUTDATED);
  });

  it('is Outdated when its line, the first the change showed, went and one like it has other lines above', () => {
    const rows = [
      ...numbered(10),
      'save();',
      'a',
      'b',
      ...numbered(20, 'more'),
    ];
    const picking = rows.with(13, 'edited');
    const now = [
      ...header,
      ...rows.slice(0, 5),
      'save();',
      'a',
      'b',
      'edited',
      ...rows.slice(5, 10),
      ...rows.slice(14),
    ];

    expect(
      placed(
        commented(changeOf(rows, picking), picking, 11),
        changeOf([...header, ...rows], now),
      ),
    ).toEqual(OUTDATED);
  });
});

describe('a comment on a range that runs from an added line into lines no hunk shows', () => {
  it('goes with its first line, for the file to confirm the rest', () => {
    const base = numbered(30);
    const picking = [...base.slice(0, 10), 'added();', ...base.slice(10)];
    const comment = commented(changeOf(base, picking), picking, 11, {
      end: 17,
    });

    expect(placed(comment, changeOf(base, ['x', ...picking]))).toEqual({
      standing: 'unchecked',
      start: 12,
    });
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

  it('goes with its line where its host measures the file against another base, never to the same text at its old number', () => {
    const grown = ['}', ...base];
    const now = [...grown.slice(0, 10), ...grown.slice(12)];
    const other = [...numbered(10, 'up'), '}', ...base];
    const without = [...other.slice(0, 10), ...other.slice(11)];
    const made = commented(fromHost(changeOf(base, removed)), base, 11, {
      side: 'old',
    });

    expect(placed(made, fromHost(changeOf(grown, now)))).toEqual(at(12));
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
  const rows = ['a', 'total();', 'b', 'c', 'total();', ...numbered(8)];
  const createdAt = '2027-01-01T10:00:00.000Z';
  const old = (line: number, side: 'new' | 'old' = 'new'): PlacedLines => ({
    ...commented(changeOf(null, rows), rows, line, { side }),
    context: null,
    createdAt,
  });
  const touched = (change: GitChange, by: number): GitChange => ({
    ...change,
    touchedAt: Date.parse(createdAt) + by,
  });

  it('stands at its own number while its file was not touched since, among copies too', () => {
    const now = touched(changeOf(null, rows), 0);

    expect(placed(old(2), now)).toEqual(at(2));
    expect(placed(old(5), now)).toEqual(at(5));
    expect(
      placed(old(2), touched(changeOf(null, rows.toSpliced(1, 1)), 0)),
    ).toEqual(OUTDATED);
  });

  it('is Outdated, whatever its number holds, once its file was touched or nothing tells', () => {
    const now = changeOf(null, rows);

    expect(placed(old(3), touched(now, 1))).toEqual(OUTDATED);
    expect(placed(old(3), now)).toEqual(OUTDATED);
  });

  it('is left to the file where no hunk shows its number', () => {
    const now = changeOf(rows, [...rows.slice(0, -1), 'edited']);

    expect(placed(old(2), touched(now, 0))).toEqual({
      standing: 'unchecked',
      start: 2,
    });
  });

  it('on a removed line stands while that very line is removed', () => {
    const without = (at: number): GitChange =>
      touched(changeOf(rows, rows.toSpliced(at, 1)), 0);

    expect(placed(old(2, 'old'), without(1))).toEqual(at(2));
    expect(placed(old(2, 'old'), without(4))).toEqual(OUTDATED);
  });

  it('in a field left open stands while the diff is the one it was opened in', () => {
    const shown = changeOf(null, rows);
    const field = {
      ...old(2),
      context: contextOfDiff(hashText(shown.diff!)),
    };

    expect(placed(field, shown)).toEqual(at(2));
    for (const now of [
      changeOf(null, [...rows, 'x']),
      fromHost(changeOf(null, [...rows, 'x'])),
      changeOf([...rows.slice(0, 1), ...rows.slice(2)], rows),
    ]) {
      expect(placed(field, now)).toEqual(OUTDATED);
      expect(placed({ ...field, side: 'old' }, now)).toEqual(OUTDATED);
    }
  });
});
