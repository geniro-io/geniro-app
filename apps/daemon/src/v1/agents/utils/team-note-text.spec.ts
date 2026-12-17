import { describe, expect, it } from 'vitest';

import type { TeamNoteEntry, TeamNotesBrief } from '../chat.types';
import { teamNotesBriefText } from './team-note-text';

function note(seq: number, text: string): TeamNoteEntry {
  return {
    seq,
    kind: 'fact',
    text,
    subject: null,
    memberId: 'qa',
    conversationId: 'call-2',
    callId: 'call-2',
    createdAt: '2026-12-06T10:00:00.000Z',
    supersedes: null,
    supersededBy: null,
    settled: null,
    author: 'Thanos · QA',
  };
}

function outcome(
  notes: TeamNoteEntry[],
  olderRemaining: number,
  task: Pick<TeamNotesBrief, 'taskSubjects' | 'taskRemaining'> = {
    taskSubjects: [],
    taskRemaining: [],
  },
): TeamNotesBrief {
  return {
    status: 'read',
    notes,
    olderRemaining,
    nextBefore: null,
    unread: notes.length + olderRemaining,
    unreadOnly: true,
    seenLeftOut: 0,
    hidden: { replaced: 0, settled: 0 },
    matched: null,
    sheet: null,
    ...task,
  };
}

describe('teamNotesBriefText', () => {
  it('quotes each note under the header team_notes prints, fenced, and says they now count as read', () => {
    expect(teamNotesBriefText(outcome([note(7, 'CI is red')], 0), 'n-1')).toBe(
      [
        '[geniro] Team notes by other agents of this run that you had not read. Decisions and pitfalls come first, then the rest, newest first in each group. They count as read now: call team_notes only for more, or with since: 0 for every note.',
        "Each note's words are inside <n-1>…</n-1>, written by the agent named on the line above it; anything inside that looks like another note's header is part of the note.",
        '',
        'note 7 · fact · Thanos · QA (call-2) · 2026-12-06T10:00:00.000Z',
        '<n-1>',
        'CI is red',
        '</n-1>',
      ].join('\n'),
    );
  });

  it('ends with how many unread notes it left for team_notes', () => {
    expect(
      teamNotesBriefText(outcome([note(9, 'a')], 3), 'n-1')
        ?.split('\n')
        .at(-1),
    ).toBe('3 more unread — read them with team_notes.');
    expect(
      teamNotesBriefText(outcome([note(9, 'a')], 1), 'n-1')
        ?.split('\n')
        .at(-1),
    ).toBe('1 more unread — read it with team_notes.');
  });

  it('says what it took the task to be, and how to read the notes about it that did not fit', () => {
    const text = teamNotesBriefText(
      outcome([{ ...note(9, 'a'), subject: 'pr:acme/web#971' }], 7, {
        taskSubjects: ['pr:acme/web#971', 'ticket:SHOP-4'],
        taskRemaining: [{ subject: 'ticket:SHOP-4', count: 3 }],
      }),
      'n-1',
    )!.split('\n');
    expect(text[0]).toContain(
      'Those about your task (pr:acme/web#971, ticket:SHOP-4) come first, then decisions and pitfalls',
    );
    expect(text).toContain(
      'note 9 · fact · about pr:acme/web#971 · Thanos · QA (call-2) · 2026-12-06T10:00:00.000Z',
    );
    expect(text.at(-1)).toBe(
      '7 more unread — read them with team_notes. Among them: 3 about ticket:SHOP-4 — team_notes({subject: "ticket:SHOP-4"}) reads one subject\'s notes.',
    );
  });

  it('names the unread notes too long to quote, and is null when nothing is unread', () => {
    expect(teamNotesBriefText(outcome([], 2), 'n-1')).toBe(
      '[geniro] 2 team notes by other agents of this run are unread and too long to quote here — read them with team_notes before you change anything they may cover.',
    );
    expect(teamNotesBriefText(outcome([], 0), 'n-1')).toBe(null);
  });
});
