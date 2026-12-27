import { describe, expect, it } from 'vitest';

import { scheduleProposalInput } from '../__fixtures__/open-requests';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import {
  awaitingKindOf,
  dockTabsOf,
  waitingNoteOf,
  waitingOnYouLabel,
} from './pinned-requests';

const approval = {
  id: 'a',
  kind: 'request' as const,
  payload: { toolName: 'Bash' },
};
const question = {
  id: 'q',
  kind: 'request' as const,
  payload: { questions: [{ question: 'Which font size?' }] },
};
const recommendations = {
  id: 'r',
  kind: 'recommendations' as const,
  count: 3,
};
const lessons = { id: 'l', kind: 'lessons' as const, count: 2 };
const signIns = { id: 's', kind: 'sign-ins' as const, count: 2 };
const relayOf = (id: string, asked: Record<string, unknown>) => ({
  id,
  kind: 'request' as const,
  payload: {
    toolName: THREAD_QUESTION_CARD,
    input: {
      threadRunId: `thread-${id}`,
      handle: id,
      threadTitle: 'Fix the login redirect loop',
      ...asked,
    },
  },
});
const relayedQuestion = relayOf('rq', {
  toolName: 'AskUserQuestion',
  questions: [{ header: 'Scope', question: 'Fix only the redirect?' }],
});
const relayedApproval = relayOf('ra', { toolName: 'Bash' });

describe('a request relayed from a managed thread', () => {
  it('reads as what the thread asks: a question, or an approval of its tool', () => {
    expect(awaitingKindOf([relayedQuestion])).toBe('question');
    expect(waitingNoteOf(relayedQuestion)).toBe(
      '❓ waiting on your answer — the card is pinned below',
    );
    expect(waitingOnYouLabel([relayedQuestion])).toBe(
      'Waiting on you · 1 question',
    );
    expect(awaitingKindOf([relayedApproval])).toBe('approval');
    expect(
      dockTabsOf([relayedQuestion, relayedApproval], () => null).map(
        (tab) => tab.label,
      ),
    ).toEqual(['Scope', 'Bash']);
  });
});

describe('an answer refused because its question had closed', () => {
  const refused = {
    id: 'old',
    kind: 'request' as const,
    payload: { questions: [{ header: 'Fix', question: 'Which fix?' }] },
    notSent: true,
  };

  it('is never counted as a question waiting on the user', () => {
    expect(waitingOnYouLabel([refused])).toBe('Not sent · 1 answer');
    expect(waitingOnYouLabel([refused, { ...refused, id: 'old-2' }])).toBe(
      'Not sent · 2 answers',
    );
    expect(waitingOnYouLabel([refused, question])).toBe(
      'Waiting on you · 1 question · 1 not sent',
    );
    expect(waitingOnYouLabel([signIns, refused])).toBe(
      'Sign-in needed · 2 · 1 not sent',
    );
    expect(waitingNoteOf(refused)).toBe(
      '⚠️ your answer was not sent — the card is pinned below',
    );
  });

  it('is told apart from an open question of the same name by its tab', () => {
    const tabs = dockTabsOf(
      [refused, { ...refused, id: 'new', notSent: false }],
      () => 'claude',
    );

    expect(tabs.map((tab) => tab.label)).toEqual(['Not sent · Fix', 'Fix']);
    expect(tabs[0]!.title).toBe(
      'Your answer was not sent. claude asked: Which fix?',
    );
  });
});

describe('awaitingKindOf', () => {
  it('reads docked approvals as an approval and any docked question as a question', () => {
    expect(awaitingKindOf([approval])).toBe('approval');
    expect(awaitingKindOf([approval, approval])).toBe('approval');
    expect(awaitingKindOf([question])).toBe('question');
    expect(awaitingKindOf([approval, question])).toBe('question');
  });

  it('reads an empty dock as nothing awaited', () => {
    expect(awaitingKindOf([])).toBeNull();
  });
});

describe('dockTabsOf', () => {
  it('names a recommendations or lessons card by what it holds and how many wait', () => {
    const tabs = dockTabsOf([recommendations, lessons], () => null);

    expect(tabs).toEqual([
      {
        id: 'r',
        label: 'Recommendations · 3',
        title: 'Recommendations waiting on you',
      },
      { id: 'l', label: 'Lessons · 2', title: 'Lessons waiting on you' },
    ]);
    expect(dockTabsOf([signIns], () => null)).toEqual([
      { id: 's', label: 'Sign-ins · 2', title: 'Sign-ins waiting on you' },
    ]);
  });

  const asker = (by: Record<string, string>) => (request: { id: string }) =>
    by[request.id] ?? null;

  it('names a question by its headers, a header-less one by its words, and an approval by its tool', () => {
    const tabs = dockTabsOf(
      [
        {
          id: 'q1',
          kind: 'request' as const,
          payload: {
            questions: [
              { header: 'Fix', question: 'Which fix?' },
              { header: 'Scope', question: 'Which devices?' },
            ],
          },
        },
        {
          id: 'q2',
          kind: 'request' as const,
          payload: {
            questions: [
              {
                question:
                  'Should the release notes mention the redirect change at all?',
              },
            ],
          },
        },
        { id: 'a1', kind: 'request' as const, payload: { toolName: 'Bash' } },
      ],
      asker({ q1: 'claude', q2: 'claude', a1: 'claude' }),
    );

    expect(tabs.map((tab) => [tab.id, tab.label])).toEqual([
      ['q1', 'Fix · Scope'],
      ['q2', 'Should the release notes mention the re…'],
      ['a1', 'Bash'],
    ]);
    expect(tabs[0]!.title).toBe('claude asks: Which fix?');
    expect(tabs[2]!.title).toBe('claude asks to run Bash');
  });

  it('names a schedule card in words, and by its schedule in the tooltip', () => {
    const scheduleCard = (id: string, action: 'delete' | 'run_now') => ({
      id,
      kind: 'request' as const,
      payload: {
        toolName: 'propose_schedule',
        input: scheduleProposalInput(action),
      },
    });
    expect(
      dockTabsOf(
        [scheduleCard('d', 'delete'), scheduleCard('r', 'run_now')],
        () => 'Ada',
      ),
    ).toMatchObject([
      {
        label: 'Schedule',
        title: 'Ada asks to delete the schedule Weekly project updates',
      },
      {
        label: 'Schedule',
        title: 'Ada asks to run the schedule Weekly project updates now',
      },
    ]);
  });

  it('puts who asks first only when the docked requests come from more than one asker', () => {
    const requests = [
      {
        id: 'q1',
        kind: 'request' as const,
        payload: { questions: [{ header: 'Scope', question: 'a' }] },
      },
      {
        id: 'q2',
        kind: 'request' as const,
        payload: { questions: [{ header: 'Owner', question: 'b' }] },
      },
    ];

    expect(
      dockTabsOf(requests, asker({ q1: 'Researcher', q2: 'QA' })).map(
        (tab) => tab.label,
      ),
    ).toEqual(['Researcher: Scope', 'QA: Owner']);
    expect(
      dockTabsOf(requests, asker({ q1: 'QA', q2: 'QA' })).map(
        (tab) => tab.label,
      ),
    ).toEqual(['Scope', 'Owner']);
  });
});
