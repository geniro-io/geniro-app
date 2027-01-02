import { describe, expect, it } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import type { SettingsNoticesStore } from '../chats/settings-notices-context';
import { threadDoneDismissalsOf } from '../chats/thread-done-context';
import type { ManagerNotices } from '../chats/use-manager-notices';
import {
  boardAttentionOf,
  boardWaitsOf,
  decisionTextOf,
  outcomeOutdatedOf,
} from './board-attention';
import { settledBoardWaits } from './command-center-shared';
import { attentionCardsOf } from './use-attention-cards';

function noticesOf(finishes: [string, string][] = []): ManagerNotices {
  return {
    notices: new Map(),
    read: true,
    doneDismissedThrough: new Map(),
    doneDismissedFinish: new Map(finishes),
    doneDismissedAt: new Map(),
    unresolved: 0,
    reload: () => undefined,
    dismiss: () => undefined,
    dismissDone: () => undefined,
  };
}

const needsDecision = (card: Parameters<typeof boardAttentionOf>[0]) =>
  boardAttentionOf(card, threadDoneDismissalsOf(noticesOf(), null), true) ===
  'decision';

const decision = (runId: string) =>
  boardCard(runId, {
    column: 'done',
    outcome: { summary: 'Restored.', needsYou: 'Share it with Sagar.' },
  });

const CARDS = [
  decision('r-decide'),
  boardCard('r-failed', { status: 'failed' }),
  boardCard('r-finished', {
    column: 'done',
    outcome: { summary: 'Done.', needsYou: '' },
  }),
  decision('r-dismissed'),
  {
    ...decision('r-replied'),
    reply: { text: 'Done, go on', at: '2026-11-27T10:05:00.000Z' },
  },
  { ...decision('r-working'), column: 'working' as const, finishKey: null },
];

describe('boardWaitsOf', () => {
  it("names exactly the Inbox's decision and failed cards: no plain finish, no dismissed, replied or working thread", () => {
    const notices = noticesOf([['r-dismissed', 'fk-r-dismissed']]);

    const waits = boardWaitsOf(CARDS, notices);
    const inbox = attentionCardsOf({
      requests: [],
      asking: [],
      boardCards: CARDS,
      items: [],
      waiting: null,
      notices: { notices: new Map() } as unknown as SettingsNoticesStore,
      doneDismissals: threadDoneDismissalsOf(notices, null),
      unseen: new Set(),
    }).flatMap((card) =>
      card.kind === 'decision' || card.kind === 'failed'
        ? [[card.card.run.id, card.kind] as const]
        : [],
    );

    expect([...waits].sort()).toEqual([
      [
        'r-decide',
        {
          kind: 'decision',
          text: 'Share it with Sagar.',
          finishKey: 'fk-r-decide',
        },
      ],
      ['r-failed', { kind: 'failed' }],
    ]);
    expect(
      [...waits].map(([runId, wait]) => [runId, wait.kind]).sort(),
    ).toEqual([...inbox].sort());
  });

  it('names no decision before the dismissals were first read, as the Inbox draws none', () => {
    const waits = boardWaitsOf(CARDS, { ...noticesOf(), notices: null });

    expect([...waits]).toEqual([['r-failed', { kind: 'failed' }]]);
  });
});

describe('a flag raised after a Dismiss', () => {
  const dismissed = {
    ...noticesOf([['r-again', 'fk-older']]),
    doneDismissedAt: new Map([['r-again', '2026-11-27T10:05:00.000Z']]),
  };
  const finished = (flag: { at: string } | null) =>
    boardCard('r-again', {
      column: 'done',
      attentionAt: '2026-11-27T10:00:00.000Z',
      outcome: { summary: 'Done.', needsYou: 'Share it with Sagar.' },
      flag: flag === null ? null : { message: 'Merge it', seq: 41, ...flag },
    });

  it('waits again in the queue, while the dismissed finish stays away', () => {
    expect(
      boardWaitsOf(
        [finished({ at: '2026-11-27T10:06:00.000Z' })],
        dismissed,
      ).has('r-again'),
    ).toBe(true);
    expect(boardWaitsOf([finished(null)], dismissed).has('r-again')).toBe(
      false,
    );
  });
});

describe('a failed thread the user dismissed', () => {
  const failed = (finishKey: string) =>
    boardCard('r-again', { status: 'failed', finishKey });
  const dismissed = noticesOf([['r-again', 'fk-first']]);

  it('waits on nothing until it fails again, which puts its card back', () => {
    expect(boardWaitsOf([failed('fk-first')], dismissed).has('r-again')).toBe(
      false,
    );
    expect(boardWaitsOf([failed('fk-second')], dismissed).has('r-again')).toBe(
      true,
    );
  });
});

describe('settledBoardWaits', () => {
  it('reads nothing until the board and the notices have both answered, so a count never shows short of them', () => {
    expect(
      settledBoardWaits({ cards: null, error: null }, noticesOf()),
    ).toBeNull();
    expect(
      settledBoardWaits(
        { cards: CARDS, error: null },
        { ...noticesOf(), notices: null, read: false },
      ),
    ).toBeNull();

    const waits = settledBoardWaits({ cards: CARDS, error: null }, noticesOf());
    expect([...(waits ?? [])].sort()).toEqual([
      [
        'r-decide',
        {
          kind: 'decision',
          text: 'Share it with Sagar.',
          finishKey: 'fk-r-decide',
        },
      ],
      [
        'r-dismissed',
        {
          kind: 'decision',
          text: 'Share it with Sagar.',
          finishKey: 'fk-r-dismissed',
        },
      ],
      ['r-failed', { kind: 'failed' }],
    ]);
  });
});

describe('a flag an agent raised', () => {
  const flagged = boardCard('r-flagged', {
    column: 'done',
    outcome: { summary: 'Done.', needsYou: '' },
    flag: { message: 'Try the search page at :4173', seq: 40 },
  });

  it('is a decision, read in the flag words over the outcome', () => {
    expect(needsDecision(flagged)).toBe(true);
    expect(decisionTextOf(flagged.run, outcomeOutdatedOf(flagged))).toBe(
      'Try the search page at :4173',
    );
    expect(boardWaitsOf([flagged], noticesOf()).get('r-flagged')).toEqual({
      kind: 'decision',
      text: 'Try the search page at :4173',
      finishKey: 'fk-r-flagged',
    });
  });

  it('outranks an outcome the user already answered', () => {
    const answered = boardCard('r-answered', {
      column: 'done',
      outcome: { summary: 'Done.', needsYou: 'Merge it' },
      reply: { text: 'ok', at: '2026-11-27T10:05:00.000Z' },
    });
    expect(needsDecision(answered)).toBe(false);
    expect(
      needsDecision({
        ...answered,
        run: { ...answered.run, flag: flagged.run.flag },
      }),
    ).toBe(true);
  });

  it('leaves no decision once a later turn of the thread outdated its outcome, and none in the Needs you count', () => {
    const asked = boardCard('r-later', {
      column: 'done',
      outcome: { summary: 'Done.', needsYou: 'Add the ship label' },
    });
    const outdated = { ...asked, outcomeOutdated: true };

    expect(needsDecision(asked)).toBe(true);
    expect(needsDecision(outdated)).toBe(false);
    expect(
      decisionTextOf(outdated.run, outcomeOutdatedOf(outdated)),
    ).toBeNull();
    expect(boardWaitsOf([outdated], noticesOf()).has('r-later')).toBe(false);
  });
});
