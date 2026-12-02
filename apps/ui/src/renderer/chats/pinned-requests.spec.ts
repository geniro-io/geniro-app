import { describe, expect, it } from 'vitest';

import { awaitingKindOf, dockTabsOf, waitingNoteOf } from './pinned-requests';

const approval = { payload: { toolName: 'Bash' } };
const question = { payload: { questions: [{ question: 'Which font size?' }] } };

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

describe('waitingNoteOf', () => {
  it('names an approval as the thing waited on, whether its card is pinned or not', () => {
    expect(waitingNoteOf(approval, true)).toBe(
      '🛡 waiting on your approval — the card is pinned below',
    );
    expect(waitingNoteOf(approval, false)).toBe(
      '🛡 waiting on your approval — its card opens below once it has a place',
    );
  });

  it('keeps the answer wording for a question', () => {
    expect(waitingNoteOf(question, true)).toBe(
      '❓ waiting on your answer — the card is pinned below',
    );
  });
});

describe('dockTabsOf', () => {
  const asker = (by: Record<string, string>) => (request: { id: string }) =>
    by[request.id] ?? null;

  it('names a question by its headers, a header-less one by its words, and an approval by its tool', () => {
    const tabs = dockTabsOf(
      [
        {
          id: 'q1',
          payload: {
            questions: [
              { header: 'Fix', question: 'Which fix?' },
              { header: 'Scope', question: 'Which devices?' },
            ],
          },
        },
        {
          id: 'q2',
          payload: {
            questions: [
              {
                question:
                  'Should the release notes mention the redirect change at all?',
              },
            ],
          },
        },
        { id: 'a1', payload: { toolName: 'Bash' } },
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

  it('puts who asks first only when the docked requests come from more than one asker', () => {
    const requests = [
      {
        id: 'q1',
        payload: { questions: [{ header: 'Scope', question: 'a' }] },
      },
      {
        id: 'q2',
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
