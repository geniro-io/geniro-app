import { describe, expect, it } from 'vitest';

import { scheduleProposalInput } from '../__fixtures__/open-requests';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import {
  awaitingKindOf,
  dockNamesOf,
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
    expect(waitingOnYouLabel([relayedQuestion])).toBe(
      'Waiting on you · 1 question',
    );
    expect(awaitingKindOf([relayedApproval])).toBe('approval');
    expect(
      dockNamesOf([relayedQuestion, relayedApproval], () => 'claude').map(
        ({ title }) => title,
      ),
    ).toEqual([
      'claude asks: Fix only the redirect?',
      'claude asks to run Bash',
    ]);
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
    expect(waitingOnYouLabel([refused, question, question], 1)).toBe(
      '2 questions · 1 not sent · 1 replied',
    );
  });

  it('is told apart from an open question of the same name by its name', () => {
    const tabs = dockNamesOf(
      [refused, { ...refused, id: 'new', notSent: false }],
      () => 'claude',
    );

    expect(tabs.map(({ title }) => title)).toEqual([
      'Your answer was not sent. claude asked: Which fix?',
      'claude asks: Which fix?',
    ]);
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

describe('dockNamesOf', () => {
  it('says who asks and what, for each kind of card', () => {
    const cards = [
      recommendations,
      lessons,
      signIns,
      question,
      approval,
      { id: 'n', kind: 'request' as const, payload: {} },
    ];

    expect(dockNamesOf(cards, () => 'claude')).toEqual([
      { id: 'r', title: 'Recommendations waiting on you' },
      { id: 'l', title: 'Lessons waiting on you' },
      { id: 's', title: 'Sign-ins waiting on you' },
      { id: 'q', title: 'claude asks: Which font size?' },
      { id: 'a', title: 'claude asks to run Bash' },
      { id: 'n', title: 'claude asks for your approval' },
    ]);
  });

  it('names a schedule card by its schedule', () => {
    const scheduleCard = (id: string, action: 'delete' | 'run_now') => ({
      id,
      kind: 'request' as const,
      payload: {
        toolName: 'propose_schedule',
        input: scheduleProposalInput(action),
      },
    });
    expect(
      dockNamesOf(
        [scheduleCard('d', 'delete'), scheduleCard('r', 'run_now')],
        () => 'Ada',
      ),
    ).toMatchObject([
      {
        title: 'Ada asks to delete the schedule Weekly project updates',
      },
      {
        title: 'Ada asks to run the schedule Weekly project updates now',
      },
    ]);
  });
});
