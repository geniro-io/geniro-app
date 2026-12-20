import { describe, expect, it } from 'vitest';

import { TEAM_NOTE_MAX_CHARS } from '../../../agents/chat.types';
import { readTeamNote, teamNoteResultText } from './team-note.reader';
import { teamNoteIndexHint, teamNoteSchema } from './team-note.schema';
import { TeamNoteTool } from './team-note.tool';

describe('team_note in the execute catalog', () => {
  it('shows a pointer with the subject it needs, the forms a subject takes and nothing for the kinds that need none', () => {
    expect(teamNoteIndexHint()).toEqual({
      note: 'pointer needs subject (pr:971, ticket:ABC-12 or type:name): team_note({kind:"pointer",subject:"stand:checkout-fix",text:"…"})',
    });
  });

  it('is what the tool lists its own function with, and no other name', () => {
    const tool = new TeamNoteTool({} as never);
    expect(tool.indexHint('team_note')).toEqual(teamNoteIndexHint());
    expect(tool.indexHint('team_notes')).toBeNull();
  });

  it('shows a call the reader takes, and takes the other kinds with no subject', () => {
    expect(
      readTeamNote({
        kind: 'pointer',
        subject: 'stand:checkout-fix',
        text: '…',
      }),
    ).toEqual({ kind: 'pointer', subject: 'stand:checkout-fix', text: '…' });
    for (const kind of ['contract', 'decision', 'fact', 'pitfall']) {
      expect(readTeamNote({ kind, text: 'x' })).toEqual({ kind, text: 'x' });
    }
  });
});

describe('readTeamNote', () => {
  it('reads a kind, trimmed text and an optional supersedes', () => {
    expect(
      readTeamNote({ kind: 'decision', text: '  use gRPC  ', supersedes: 12 }),
    ).toEqual({ kind: 'decision', text: 'use gRPC', supersedes: 12 });
    expect(readTeamNote({ kind: 'fact', text: 'x', supersedes: null })).toEqual(
      { kind: 'fact', text: 'x' },
    );
  });

  it('reads the subject, also sent as about', () => {
    const read = { kind: 'pointer', subject: 'pr:971', text: 'x' };
    expect(readTeamNote(read)).toEqual(read);
    expect(
      readTeamNote({ kind: 'pointer', about: 'pr:971', text: 'x' }),
    ).toEqual(read);
  });

  it('reads message as the note text, and a title ahead of the text', () => {
    expect(readTeamNote({ kind: 'fact', message: 'CI uses pnpm' })).toEqual({
      kind: 'fact',
      text: 'CI uses pnpm',
    });
    expect(
      readTeamNote({ kind: 'fact', title: 'CI', text: 'uses pnpm' }),
    ).toEqual({ kind: 'fact', text: 'CI\nuses pnpm' });
    expect(readTeamNote({ kind: 'fact', title: 'CI uses pnpm' })).toEqual({
      kind: 'fact',
      text: 'CI uses pnpm',
    });
  });

  it('reads body, note, type and heading as the names they stand for', () => {
    expect(readTeamNote({ kind: 'fact', body: 'x' })).toEqual({
      kind: 'fact',
      text: 'x',
    });
    expect(readTeamNote({ kind: 'fact', note: 'x' })).toEqual({
      kind: 'fact',
      text: 'x',
    });
    expect(readTeamNote({ type: 'pointer', text: 'x' })).toEqual({
      kind: 'pointer',
      text: 'x',
    });
    expect(
      readTeamNote({ kind: 'fact', heading: 'CI', text: 'uses pnpm' }),
    ).toEqual({ kind: 'fact', text: 'CI\nuses pnpm' });
  });

  it('takes the canonical name when a synonym is sent beside it', () => {
    expect(readTeamNote({ kind: 'fact', text: 'a', body: 'b' })).toEqual({
      kind: 'fact',
      text: 'a',
    });
    expect(
      readTeamNote({
        kind: 'fact',
        title: 'CI',
        heading: 'Other',
        text: 'uses pnpm',
      }),
    ).toEqual({ kind: 'fact', text: 'CI\nuses pnpm' });
  });

  it('declares body, note, heading and type in its schema', () => {
    expect(Object.keys(teamNoteSchema().properties as object)).toEqual(
      expect.arrayContaining(['body', 'note', 'heading', 'type']),
    );
  });

  it('accepts write, add and set as the action, and refuses a read', () => {
    for (const action of ['write', 'add', 'set']) {
      expect(readTeamNote({ kind: 'fact', text: 'x', action })).toEqual({
        kind: 'fact',
        text: 'x',
      });
    }
    const read = readTeamNote({ kind: 'fact', text: 'x', action: 'read' });
    expect('error' in read && read.error.split('\n')[0]).toBe(
      'call team_note({kind: "pointer", subject: "pr:971", text: "<the note>"}) (a pointer always takes a subject, any other kind may) — team_notes reads them.',
    );
    expect('error' in read && read.error).toContain(
      'action "read" means nothing here',
    );
  });

  it('refuses an unknown kind, empty or overlong text, a bad supersedes and unknown arguments', () => {
    const error = (args: Record<string, unknown>): string => {
      const read = readTeamNote(args);
      if (!('error' in read)) {
        throw new Error(`expected a refusal for ${JSON.stringify(args)}`);
      }
      return read.error;
    };
    expect(error({ kind: 'progress', text: 'x' })).toContain('kind');
    expect(error({ kind: 'fact', text: '   ' })).toContain('text is empty');
    expect(
      error({ kind: 'fact', text: 'x'.repeat(TEAM_NOTE_MAX_CHARS + 1) }),
    ).toContain(`over ${TEAM_NOTE_MAX_CHARS} characters`);
    expect(error({ kind: 'fact', text: 'x', supersedes: 0 })).toContain(
      'supersedes',
    );
    expect(error({ kind: 'fact', text: 'x', to: 'all' })).toContain('to');
  });
});

describe('teamNoteResultText', () => {
  it('names the note and says how many notes by others are unread', () => {
    const saved = {
      status: 'written',
      seq: 128,
      unread: 0,
      subject: null,
      replaced: null,
    } as const;
    expect(teamNoteResultText(saved)).toBe('Saved as note 128.');
    expect(teamNoteResultText({ ...saved, unread: 2 })).toBe(
      'Saved as note 128. 2 team notes by others you have not read yet — read them with team_notes.',
    );
    expect(
      teamNoteResultText({
        ...saved,
        subject: 'pr:acme/web#971',
        replaced: 90,
      }),
    ).toBe(
      'Saved as note 128 about pr:acme/web#971. It replaces note 90, your earlier pointer about the same subject, which readers no longer see.',
    );
  });

  it('says it was not saved when no pass could record it', () => {
    expect(
      teamNoteResultText({ status: 'unavailable', reason: 'no pass' }),
    ).toBe('Not saved: no pass.');
  });
});
