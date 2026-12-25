import { describe, expect, it } from 'vitest';

import type { GitChange, ReadFileLinesRequest } from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import { lineHash, parseFileDiff } from './review-diff-model';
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

  it('follows its line while the lines next to it single it out', () => {
    expect(placed(picked(ROWS, 4), change(['zero', ...ROWS]))).toMatchObject({
      standing: 'stands',
      start: 5,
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
