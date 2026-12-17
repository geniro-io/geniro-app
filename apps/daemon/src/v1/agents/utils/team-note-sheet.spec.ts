import { describe, expect, it } from 'vitest';

import {
  type ReadPullRequestStanding,
  TEAM_NOTES_SHEET_BUDGET_CHARS,
  TEAM_NOTES_SHEET_POINTER_CHARS,
  type TeamNote,
} from '../chat.types';
import { teamNotesSheet, teamNotesSheetText } from './team-note-sheet';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const web = (number: number, opened = true) => ({
  owner: 'acme',
  repo: 'web',
  number,
  opened,
});

let nextSeq = 1;
function note(overrides: Partial<TeamNote>): TeamNote {
  return {
    seq: (nextSeq += 1),
    kind: 'pointer',
    text: 'results in /tmp/a',
    subject: 'stand:checkout-fix',
    memberId: 'builder',
    conversationId: null,
    callId: null,
    createdAt: '2026-12-16T11:00:00Z',
    supersedes: null,
    supersededBy: null,
    settled: null,
    ...overrides,
  };
}

const standing = (
  over: Partial<ReadPullRequestStanding> = {},
): ReadPullRequestStanding => ({
  state: 'open',
  draft: false,
  checks: null,
  endedAt: null,
  readAt: '2026-12-16T11:57:00Z',
  ...over,
});

const text = (
  sheet: Parameters<typeof teamNotesSheetText>[0],
  over: Partial<Parameters<typeof teamNotesSheetText>[1]> = {},
): string | null =>
  teamNotesSheetText(sheet, {
    agentName: (memberId) => memberId.toUpperCase(),
    taskSubjects: [],
    quoted: new Set(),
    now: NOW,
    ...over,
  });

describe('teamNotesSheet', () => {
  it('holds one line per subject, the bare and the full form of a number as one, each agent’s pointer on it', () => {
    const sheet = teamNotesSheet(
      [
        note({ seq: 4, subject: 'pr:971', text: 'old form' }),
        note({ seq: 9, subject: 'pr:acme/web#971', memberId: 'reviewer' }),
        note({ seq: 12, text: 'port 47625' }),
      ],
      [web(971)],
      () => null,
    );
    expect(
      sheet.map((line) => [line.subject, line.pointers.map(({ seq }) => seq)]),
    ).toEqual([
      ['stand:checkout-fix', [12]],
      ['pr:acme/web#971', [9, 4]],
    ]);
  });

  it('keeps a bare number apart from both repositories that share it', () => {
    const sheet = teamNotesSheet(
      [
        note({ subject: 'pr:acme/api#101' }),
        note({ subject: 'pr:101' }),
        note({ subject: 'pr:acme/web#101' }),
      ],
      [],
      () => null,
    );
    expect(sheet.map((line) => [line.subject, line.pointers.length])).toEqual([
      ['pr:acme/web#101', 1],
      ['pr:101', 1],
      ['pr:acme/api#101', 1],
    ]);
  });

  it('leaves out other kinds, replaced and settled pointers, and a pointer that names no subject', () => {
    expect(
      teamNotesSheet(
        [
          note({ kind: 'decision' }),
          note({ supersededBy: 90 }),
          note({ settled: 'merged' }),
          note({ subject: null, text: 'PR #971 is here' }),
        ],
        [web(971)],
        () => null,
      ),
    ).toEqual([]);
  });

  it('adds the pull requests the run opened whose state is known, and none it only touched', () => {
    const states = new Map([
      [1, standing()],
      [2, standing({ state: 'merged' })],
      [3, standing()],
    ]);
    expect(
      teamNotesSheet(
        [],
        [web(1), web(2), web(3, false), web(4)],
        (row) => states.get(row.number) ?? null,
      ).map((line) => [line.subject, line.pullRequest?.state]),
    ).toEqual([
      ['pr:acme/web#1', 'open'],
      ['pr:acme/web#2', 'merged'],
    ]);
  });
});

describe('teamNotesSheetText', () => {
  it('words the pull request’s state and its age, the task’s subject first, the finished ones last', () => {
    const states = new Map([
      [971, standing({ draft: true, checks: 'failing' })],
      [960, standing({ state: 'merged' })],
    ]);
    const sheet = teamNotesSheet(
      [
        note({ seq: 4, subject: 'pr:971', text: 'shots in\n/tmp/shots' }),
        note({ seq: 9, text: 'port 47625' }),
      ],
      [web(971), web(960)],
      (row) => states.get(row.number) ?? null,
    );
    expect(
      text(sheet, { taskSubjects: ['pr:971'] })!
        .split('\n')
        .slice(1),
    ).toEqual([
      '- pr:acme/web#971 · open, draft, CI failing (read 3 min ago) · BUILDER (note 4): shots in /tmp/shots',
      '- stand:checkout-fix · BUILDER (note 9): port 47625',
      'Finished: pr:acme/web#960 merged.',
    ]);
  });

  it('names a note the same message quotes by its number, and cuts a long pointer', () => {
    const sheet = teamNotesSheet(
      [
        note({ seq: 4 }),
        note({ seq: 9, subject: 'file:a.md', text: 'x'.repeat(500) }),
      ],
      [],
      () => null,
    );
    const said = text(sheet, { quoted: new Set([4]) })!;
    expect(said).toContain('- stand:checkout-fix · BUILDER: note 4 above');
    expect(said).toContain(`${'x'.repeat(TEAM_NOTES_SHEET_POINTER_CHARS)}…`);
    expect(said).not.toContain('x'.repeat(TEAM_NOTES_SHEET_POINTER_CHARS + 1));
  });

  it('stays within its own budget and counts the subjects it left out', () => {
    const sheet = teamNotesSheet(
      Array.from({ length: 60 }, (_, at) =>
        note({ subject: `file:part-${at}.md`, text: 'y'.repeat(300) }),
      ),
      [],
      () => null,
    );
    const said = text(sheet)!;
    expect(said.length).toBeLessThanOrEqual(TEAM_NOTES_SHEET_BUDGET_CHARS);
    const shown = said.split('\n').filter((line) => line.startsWith('- '));
    expect(shown.length).toBeGreaterThan(3);
    expect(said).toContain(`${60 - shown.length} more subjects`);
  });

  it('drops the oldest pointers of the task’s own subject rather than the subject', () => {
    const sheet = teamNotesSheet(
      Array.from({ length: 14 }, (_, at) =>
        note({ seq: 500 + at, memberId: `m${at}`, text: 'z'.repeat(300) }),
      ),
      [],
      () => null,
    );
    const said = text(sheet, { taskSubjects: ['stand:checkout-fix'] })!;
    expect(said.length).toBeLessThanOrEqual(TEAM_NOTES_SHEET_BUDGET_CHARS);
    expect(said).toContain('- stand:checkout-fix · M13 (note 513)');
    const named = said.match(/\(note \d+\)/g)!.length;
    expect(said).toContain(` · ${14 - named} older`);
    expect(said).not.toContain('more subject');
    expect(text(sheet)).toContain('1 more subject ');
  });

  it('is null for an empty sheet', () => {
    expect(text([])).toBeNull();
  });
});
