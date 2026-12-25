import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { GitChange, ReadFileLinesRequest } from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import {
  lineHash,
  newLineOf,
  oldLineOf,
  parseFileDiff,
  pinsOf,
} from './review-diff-model';
import { isOutdated, placeInDiff, standingOnDisk } from './review-outdated';
import type { ReviewComment } from './use-review-comments';

const diffOf = (rows: readonly string[], start = 1): string =>
  [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    `@@ -${start},${rows.length} +${start},${rows.length} @@`,
    ...rows.map((row) => ` ${row}`),
  ].join('\n');

const change = (rows: readonly string[], start = 1): GitChange => ({
  path: 'src/a.ts',
  oldPath: null,
  status: 'modified',
  added: 0,
  removed: 0,
  diff: diffOf(rows, start),
});

/** A comment added on `line` while the diff showed `rows` from line 1. */
function picked(
  rows: readonly string[],
  line: number,
  over: Partial<ReviewComment> = {},
): ReviewComment {
  return {
    id: 'c1',
    number: 1,
    folder: '/repo',
    path: 'src/a.ts',
    pullRequest: null,
    side: 'new',
    startLine: line,
    endLine: line,
    quote: rows[line - 1]!,
    context: {
      diff: hashText(diffOf(rows)),
      above: rows
        .slice(Math.max(0, line - 4), line - 1)
        .reverse()
        .map(lineHash),
      below: rows.slice(line, line + 3).map(lineHash),
      pins: null,
    },
    body: 'Why?',
    status: 'draft',
    sentSeq: null,
    sentAt: null,
    agentStatus: null,
    agentReply: null,
    agentRepliedAt: null,
    agentMemberId: null,
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    ...over,
  };
}

const placed = (comment: ReviewComment, now: GitChange) =>
  placeInDiff(comment, now, parseFileDiff(now.diff));

const readerOf =
  (disk: readonly string[]) => async (request: ReadFileLinesRequest) => ({
    lines: disk.slice(request.from - 1, request.to),
    total: disk.length,
    unavailableReason: null,
  });

const ROWS = ['one', 'two', 'three', 'total();', 'five', 'six', 'seven'];
const COPIED = [...ROWS.slice(0, 4), ...ROWS.slice(3)];

describe('placeInDiff', () => {
  it('leaves a comment where it was while the diff is as it was, among copies too', () => {
    const rows = ['a', 'x', 'b', 'a', 'x', 'b'];

    expect(placed(picked(rows, 5), change(rows))).toEqual({
      standing: 'stands',
      start: 5,
      inHunks: true,
    });
  });

  it('calls a comment outdated when a copy of its line took its old number', () => {
    expect(placed(picked(ROWS, 4), change(COPIED))).toMatchObject({
      standing: 'outdated',
      start: null,
    });
  });

  it('calls a comment in one of two identical blocks outdated once the file changed elsewhere', () => {
    const block = ['a', 'b', 'c', 'x', 'd', 'e', 'f'];
    const rows = [...block, ...block, 'tail'];

    expect(
      placed(picked(rows, 4), change([...block, ...block, 'TAIL'])),
    ).toMatchObject({ standing: 'outdated', start: null });
  });

  it('keeps the nearest matching line for a comment with no context', () => {
    const comment = picked(ROWS, 4, { context: null });

    expect(placed(comment, change(COPIED))).toMatchObject({
      standing: 'stands',
      start: 4,
    });
  });

  it('says outdated, never unchecked, for a removed line or one of a pull request read from its host', () => {
    const shown = change(['total();', 'five'], 4);
    for (const over of [
      { side: 'old' as const },
      { folder: 'pull-request:acme/web#1' },
    ]) {
      expect(placed(picked(ROWS, 4, over), shown).standing).toBe('outdated');
    }
  });
});

describe('a comment on a line that reads like one in a hunk elsewhere', () => {
  const disk = Array.from({ length: 60 }, (_, at) =>
    at === 3 || at === 49 ? '}' : `line ${at + 1}`,
  );
  const comment = picked(disk, 50);
  const shown = change(disk.slice(0, 7));

  it('is left to the file, which has it where it was', async () => {
    expect(placed(comment, shown).standing).toBe('unchecked');
    await expect(
      isOutdated(comment, { folder: '/repo', change: shown }, readerOf(disk)),
    ).resolves.toBe(false);
    await expect(
      isOutdated(comment, { folder: '/repo', change: shown }, undefined),
    ).resolves.toBe(false);
  });
});

describe('a comment the hunks alone cannot tell', () => {
  const shown = change(['total();', 'five'], 4);
  const comment = picked(ROWS, 4);

  it('is left to the file when a neighbour is outside every hunk', () => {
    expect(placed(comment, shown).standing).toBe('unchecked');
  });

  it('stands when the file has it among its neighbours', async () => {
    await expect(
      standingOnDisk(comment, '/repo', 'src/a.ts', readerOf(ROWS)),
    ).resolves.toBe('stands');
  });

  it('is outdated when the file has a copy at its old number', async () => {
    await expect(
      standingOnDisk(comment, '/repo', 'src/a.ts', readerOf(COPIED)),
    ).resolves.toBe('outdated');
    await expect(
      isOutdated(comment, { folder: '/repo', change: shown }, readerOf(COPIED)),
    ).resolves.toBe(true);
  });

  it('is not called outdated where the file cannot be read', async () => {
    await expect(
      isOutdated(comment, { folder: '/repo', change: shown }, undefined),
    ).resolves.toBe(false);
  });
});

const repo = mkdtempSync(join(tmpdir(), 'review-diff-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** The diff git itself shows between two versions of a file; a null base is a new file. */
function gitDiff(
  base: readonly string[] | string | null,
  now: readonly string[] | string,
): string {
  const write = (name: string, rows: readonly string[] | string): string => {
    const text =
      typeof rows === 'string' ? rows : rows.map((row) => `${row}\n`).join('');
    writeFileSync(join(repo, name), text);
    return name;
  };
  const { stdout } = spawnSync(
    'git',
    [
      'diff',
      '--no-index',
      '--no-color',
      '--',
      base === null ? '/dev/null' : write('a', base),
      write('b', now),
    ],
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
  return stdout;
}

function edited(
  base: readonly string[] | null,
  now: readonly string[],
): GitChange {
  return {
    ...change([]),
    status: base === null ? 'added' : 'modified',
    diff: gitDiff(base, now),
  };
}

/** A comment added on new lines `line`–`end` of `now`, as the screen adds it. */
function added(
  base: readonly string[] | null,
  now: readonly string[],
  line: number,
  end = line,
): ReviewComment {
  const shown = edited(base, now);
  return picked(now, line, {
    endLine: end,
    quote: now.slice(line - 1, end).join('\n'),
    context: {
      diff: hashText(shown.diff!),
      above: now
        .slice(Math.max(0, line - 4), line - 1)
        .reverse()
        .map(lineHash),
      below: now.slice(end, end + 3).map(lineHash),
      pins: pinsOf(parseFileDiff(shown.diff), 'new', line, end),
    },
  });
}

const numbered = (count: number, word = 'base'): string[] =>
  Array.from({ length: count }, (_, at) => `${word} ${at + 1}`);
const FUNCTION = [
  'function total() {',
  '  let sum = 0;',
  '  for (const item of items) {',
  '    sum += item;',
  '  }',
  '  return sum;',
  '}',
];

describe('a comment whose block has gone from the diff', () => {
  const base = numbered(50);
  const picking = [...base.slice(0, 9), ...FUNCTION, ...base.slice(16)];
  const copied = [...base.slice(0, 41), ...FUNCTION, ...base.slice(41)];
  const comment = added(base, picking, 13);
  const file = (now: readonly string[]) => ({
    folder: '/repo',
    change: edited(base, now),
  });

  it('is outdated, not moved onto the one copy of the block left to see', async () => {
    expect(placed(comment, edited(base, copied))).toMatchObject({
      standing: 'outdated',
      start: null,
    });
    await expect(
      isOutdated(comment, file(copied), readerOf(copied)),
    ).resolves.toBe(true);
    await expect(isOutdated(comment, file(copied), undefined)).resolves.toBe(
      true,
    );
  });

  it('is back on its line once the diff is as it was', () => {
    expect(placed(comment, edited(base, picking))).toMatchObject({
      standing: 'stands',
      start: 13,
    });
  });

  it('follows its line past an edit elsewhere in the file', () => {
    const elsewhere = ['import a;', 'import b;', ...picking];

    expect(placed(comment, edited(base, elsewhere))).toMatchObject({
      standing: 'stands',
      start: 15,
    });
  });

  it('follows its line past lines added above it in the same block', () => {
    const grown = [...picking.slice(0, 9), '// total', ...picking.slice(9)];

    expect(placed(comment, edited(base, grown))).toMatchObject({
      standing: 'stands',
      start: 14,
    });
  });

  it('stays on the block it was picked in while a copy appears elsewhere', () => {
    const both = [...picking.slice(0, 41), ...FUNCTION, ...picking.slice(41)];

    expect(placed(comment, edited(base, both))).toMatchObject({
      standing: 'stands',
      start: 13,
    });
  });

  it('is outdated beside a copy of its own line, above or below', () => {
    for (const at of [12, 13]) {
      const doubled = [
        ...picking.slice(0, at),
        picking[12]!,
        ...picking.slice(at),
      ];

      expect(placed(comment, edited(base, doubled)).standing).toBe('outdated');
    }
  });

  it('is outdated when a copy is added and the base line under it goes', () => {
    const now = [...copied.slice(0, 9), ...copied.slice(17)];

    expect(placed(comment, edited(base, now)).standing).toBe('outdated');
  });

  it('is not followed once the base is another file, wherever the numbers fall', () => {
    const moved = { ...comment, context: { ...comment.context! } };
    moved.context.pins = { ...moved.context.pins!, base: 'fffffff' };
    const elsewhere = ['import a;', ...picking];

    expect(placed(moved, edited(base, elsewhere)).standing).toBe('outdated');
    expect(placed(comment, edited(base, elsewhere)).standing).toBe('stands');
  });

  it('takes one abbreviation of the base for another', () => {
    const pins = comment.context!.pins!;
    for (const base_ of [pins.base.slice(0, 5), `${pins.base}`]) {
      const kept = {
        ...comment,
        context: { ...comment.context!, pins: { ...pins, base: base_ } },
      };

      expect(
        placed(kept, edited(base, ['import a;', ...picking])),
      ).toMatchObject({ standing: 'stands', start: 14 });
    }
  });

  it('is not followed in a diff that names no base, as a pull request read from its host', () => {
    const now = edited(base, ['import a;', ...picking]);
    const unnamed = { ...now, diff: now.diff!.replace(/^index .*\n/m, '') };

    expect(placed(comment, unnamed).standing).not.toBe('stands');
  });
});

describe('a comment in a file the thread added', () => {
  const rows = numbered(30, 'line');
  const comment = added(null, rows, 20);

  it('follows its line when lines are added above it', () => {
    expect(placed(comment, edited(null, ['import a;', ...rows]))).toMatchObject(
      { standing: 'stands', start: 21 },
    );
  });

  it('is outdated when its block is moved within the file', () => {
    const moved = [
      ...rows.slice(0, 2),
      ...rows.slice(16, 23),
      ...rows.slice(2, 16),
      ...rows.slice(23),
    ];

    expect(placed(comment, edited(null, moved))).toMatchObject({
      standing: 'outdated',
      start: null,
    });
  });
});

describe('a comment on lines the base has', () => {
  const base = numbered(60);
  const now = [...base.slice(0, 4), 'changed 5', ...base.slice(5)];
  const comment = added(base, now, 40);

  it('stands where the base line went without reading the file, no hunk showing it', async () => {
    const shifted = ['import a;', ...now];

    expect(placed(comment, edited(base, shifted))).toEqual({
      standing: 'stands',
      start: 41,
      inHunks: false,
    });
    await expect(
      isOutdated(
        comment,
        { folder: '/repo', change: edited(base, shifted) },
        undefined,
      ),
    ).resolves.toBe(false);
  });

  it('is outdated once its line is rewritten', () => {
    const rewritten = [...now.slice(0, 39), 'other', ...now.slice(40)];

    expect(placed(comment, edited(base, rewritten)).standing).toBe('outdated');
  });

  it('is outdated beside a second copy the neighbours cannot rule out', () => {
    const twin = [
      ...numbered(4, 'head'),
      'a',
      'total();',
      'b',
      'a',
      'total();',
      'b',
      ...numbered(4, 'tail'),
    ];
    const picking = added(twin, ['edited', ...twin.slice(1)], 6);
    const around = twin.map((line, at) =>
      at === 3 || at === 10 ? `${line} edited` : line,
    );

    expect(placed(picking, edited(twin, around))).toMatchObject({
      standing: 'outdated',
      start: null,
    });
  });
});

describe('a comment on a removed line', () => {
  const base = numbered(30);
  const now = [...base.slice(0, 11), ...base.slice(12)];
  const shown = edited(base, now);
  const comment = picked(base, 12, {
    side: 'old',
    context: {
      diff: hashText(shown.diff!),
      above: [base[10]!, base[9]!, base[8]!].map(lineHash),
      below: [base[12]!, base[13]!, base[14]!].map(lineHash),
      pins: pinsOf(parseFileDiff(shown.diff), 'old', 12, 12),
    },
  });

  it('keeps its number through an edit elsewhere', () => {
    expect(placed(comment, edited(base, ['import a;', ...now]))).toMatchObject({
      standing: 'stands',
      start: 12,
    });
  });

  it('is outdated once the line is restored', () => {
    const restored = ['import a;', ...base];

    expect(placed(comment, edited(base, restored)).standing).toBe('outdated');
  });

  it('is outdated once the line is restored in a diff that names no base', () => {
    const restored = edited(base, [
      ...base.slice(0, 9),
      'changed',
      ...base.slice(10),
    ]);
    const unnamed = {
      ...restored,
      diff: restored.diff!.replace(/^index .*\n/m, ''),
    };

    expect(placed(comment, unnamed).standing).toBe('outdated');
  });
});

describe('the base lines behind a diff of git’s own', () => {
  const rows = (diff: string) =>
    parseFileDiff(diff).hunks.flatMap((hunk) => hunk.rows);

  it('gives every context line its own number on both sides', () => {
    const base = numbered(60);
    const now = [
      'first',
      ...base.slice(0, 9),
      ...base.slice(12, 30),
      'a',
      'b',
      ...base.slice(30, 50),
      'changed',
      ...base.slice(51),
    ];
    const diff = gitDiff(base, now);
    const { hunks } = parseFileDiff(diff);
    const context = rows(diff).filter((row) => row.kind === 'context');

    expect(context.length).toBeGreaterThan(10);
    for (const row of context) {
      expect(newLineOf(hunks, row.oldLine!)).toBe(row.newLine);
      expect(oldLineOf(hunks, row.newLine!)).toBe(row.oldLine);
    }
    expect(newLineOf(hunks, 11)).toBeNull();
    expect(oldLineOf(hunks, 1)).toBeNull();
    expect(newLineOf(hunks, 0)).toBe(0);
    expect(newLineOf(hunks, 60)).toBe(now.length);
  });

  it('reads an empty side and a last line with no newline', () => {
    const fresh = parseFileDiff(gitDiff(null, ['one', 'two']));
    expect(fresh.base).toMatch(/^0+$/);
    expect(newLineOf(fresh.hunks, 0)).toBe(0);
    expect(oldLineOf(fresh.hunks, 2)).toBeNull();

    const emptied = parseFileDiff(gitDiff(['one', 'two'], ''));
    expect(newLineOf(emptied.hunks, 2)).toBeNull();

    const open = parseFileDiff(gitDiff('one\ntwo', 'zero\none\ntwo'));
    expect(newLineOf(open.hunks, 2)).toBe(3);
    expect(oldLineOf(open.hunks, 2)).toBe(1);
  });
});
