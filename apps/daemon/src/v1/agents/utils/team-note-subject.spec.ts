import { describe, expect, it } from 'vitest';

import { TeamNoteKindSchema } from '../chat.types';
import {
  needsSubject,
  pullRequestOfSubject,
  readTeamNoteSubject,
  sameTeamNoteSubject,
  subjectsNamedIn,
  taskSubjects,
  TEAM_NOTE_SUBJECT_EXAMPLES,
} from './team-note-subject';

const RUN = [
  { owner: 'Acme', repo: 'Web', number: 971 },
  { owner: 'acme', repo: 'web', number: 12 },
  { owner: 'acme', repo: 'api', number: 12 },
];

describe('needsSubject', () => {
  it('asks a subject of a pointer alone, the one kind a newer note replaces by it', () => {
    expect(TeamNoteKindSchema.options.filter(needsSubject)).toEqual([
      'pointer',
    ]);
  });
});

describe('the subject forms the catalog shows', () => {
  it.each(Object.values(TEAM_NOTE_SUBJECT_EXAMPLES).flat())(
    'reads %s as itself',
    (example) => {
      expect(readTeamNoteSubject(example, [])).toEqual({ subject: example });
    },
  );
});

describe('readTeamNoteSubject', () => {
  it.each([
    ['971', 'pr:acme/web#971'],
    ['#971', 'pr:acme/web#971'],
    ['pr:971', 'pr:acme/web#971'],
    ['PR #971', 'pr:acme/web#971'],
    ['pull request 971', 'pr:acme/web#971'],
    ['pr:44', 'pr:44'],
    ['pr:acme/api#12', 'pr:acme/api#12'],
    ['acme/api#12', 'pr:acme/api#12'],
    ['https://github.com/Acme/API/pull/12/files', 'pr:acme/api#12'],
    [
      'https://gitlab.example.com/shop/core/web/-/merge_requests/42',
      'pr:gitlab.example.com/shop/core/web!42',
    ],
    ['pr:gitlab.example.com/shop/web!42', 'pr:gitlab.example.com/shop/web!42'],
    ['shop-4', 'ticket:SHOP-4'],
    ['ticket:SHOP-4', 'ticket:SHOP-4'],
    ['Stand: checkout  fix', 'stand:checkout fix'],
    ['file:docs/Api.md', 'file:docs/Api.md'],
    ['https://example.com/report', 'page:https://example.com/report'],
  ])('reads %s as %s', (raw, subject) => {
    expect(readTeamNoteSubject(raw, RUN)).toEqual({ subject });
  });

  it.each([
    ['   ', 'subject is empty'],
    ['the checkout work', 'does not say what kind of thing it is'],
    ['pr:the checkout one', 'does not say what kind of thing it is'],
    [`file:${'x'.repeat(300)}`, 'is over 200 characters'],
    ['#12', 'more than one repository'],
  ])('refuses %j', (raw, reason) => {
    expect(readTeamNoteSubject(raw, RUN)).toMatchObject({
      error: expect.stringContaining(reason),
    });
  });
});

describe('sameTeamNoteSubject', () => {
  it('takes a number with no repository for that pull request in any, and keeps two repositories apart', () => {
    expect(sameTeamNoteSubject('pr:971', 'pr:acme/web#971')).toBe(true);
    expect(sameTeamNoteSubject('pr:acme/api#12', 'pr:acme/web#12')).toBe(false);
    expect(sameTeamNoteSubject('pr:971', 'pr:97')).toBe(false);
    expect(sameTeamNoteSubject('stand:A', 'stand:a')).toBe(true);
    expect(sameTeamNoteSubject('ticket:PR-971', 'pr:971')).toBe(false);
  });
});

describe('subjectsNamedIn', () => {
  it('finds each pull request and ticket named by number, and a bare #n only when the run has it', () => {
    expect(
      subjectsNamedIn(
        'feat/SHOP-4-cart: fix PR #971 and https://github.com/acme/docs/pull/7, see acme/docs#8, pr:44, #12 and item #3',
        RUN,
      ).toSorted(),
    ).toEqual([
      'pr:44',
      'pr:acme/api#12',
      'pr:acme/docs#7',
      'pr:acme/docs#8',
      'pr:acme/web#12',
      'pr:acme/web#971',
      'ticket:SHOP-4',
    ]);
  });

  it('takes no colour, longer number or plain number for one', () => {
    expect(subjectsNamedIn('#971aaa, 971 lines, #9710, X-SHOP-4', RUN)).toEqual(
      [],
    );
  });
});

describe('taskSubjects', () => {
  it('adds any other subject a note names whose whole name the brief says', () => {
    const notes = [
      { subject: 'stand:checkout-fix' },
      { subject: 'stand:checkout' },
      { subject: 'file:docs/api.md' },
      { subject: null },
    ];
    expect(
      taskSubjects('Open the Checkout-Fix stand for #971', notes, RUN),
    ).toEqual(['pr:acme/web#971', 'stand:checkout-fix']);
  });

  it('takes a word shaped like a ticket for one only when a note was filed about it', () => {
    const notes = [{ subject: 'ticket:SHOP-4' }, { subject: 'pr:971' }];
    expect(
      taskSubjects('Ship SHOP-4 on ARM-64, hashed with SHA-256', notes, RUN),
    ).toEqual(['ticket:SHOP-4']);
  });
});

describe('pullRequestOfSubject', () => {
  const web = { owner: 'Acme', repo: 'web', number: 12 };
  const api = { owner: 'acme', repo: 'api', number: 12 };

  it('answers the run’s own row for a full subject and for a number only one repository has', () => {
    expect(pullRequestOfSubject('pr:acme/web#12', [web, api], [])).toBe(web);
    expect(pullRequestOfSubject('pr:12', [web], [])).toBe(web);
  });

  it('answers none for a number two repositories share or none has, and for another kind of subject', () => {
    expect(pullRequestOfSubject('pr:12', [web, api], [])).toBeNull();
    expect(pullRequestOfSubject('pr:13', [web], [])).toBeNull();
    expect(pullRequestOfSubject('ticket:SHOP-12', [web], [])).toBeNull();
  });

  it('reads the notes’ own subjects for a bare number, and gives up once they name it in two repositories', () => {
    const notes = (...subjects: string[]) =>
      subjects.map((subject) => ({ subject }));
    expect(
      pullRequestOfSubject('pr:7', [], notes('pr:7', 'pr:acme/docs#7')),
    ).toEqual({ owner: 'acme', repo: 'docs', number: 7 });
    expect(
      pullRequestOfSubject('pr:12', [web], notes('pr:12', 'pr:acme/api#12')),
    ).toBeNull();
  });

  it('builds one the run never held from its full subject', () => {
    expect(pullRequestOfSubject('pr:acme/docs#3', [web], [])).toEqual({
      owner: 'acme',
      repo: 'docs',
      number: 3,
    });
    expect(
      pullRequestOfSubject('pr:git.acme.dev/shop/apps/web!42', [], []),
    ).toEqual({
      owner: 'shop/apps',
      repo: 'web',
      number: 42,
      kind: 'gitlab',
      host: 'git.acme.dev',
      path: 'shop/apps/web',
    });
  });
});
