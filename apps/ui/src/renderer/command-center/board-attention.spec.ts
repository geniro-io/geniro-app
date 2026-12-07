import { describe, expect, it } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import type { SettingsNoticesStore } from '../chats/settings-notices-context';
import { threadDoneDismissalsOf } from '../chats/thread-done-context';
import type { ManagerNotices } from '../chats/use-manager-notices';
import { boardWaitsOf } from './board-attention';
import { attentionCardsOf } from './use-attention-cards';

function noticesOf(finishes: [string, string][] = []): ManagerNotices {
  return {
    notices: new Map(),
    doneDismissedThrough: new Map(),
    doneDismissedFinish: new Map(finishes),
    doneDismissedAt: new Map(),
    unresolved: 0,
    dismiss: () => undefined,
    dismissDone: () => undefined,
  };
}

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
      boardCards: CARDS,
      waiting: null,
      notices: { notices: new Map() } as unknown as SettingsNoticesStore,
      doneDismissals: threadDoneDismissalsOf(notices, null),
    }).flatMap((card) =>
      card.kind === 'decision' || card.kind === 'failed'
        ? [[card.card.run.id, card.kind] as const]
        : [],
    );

    expect([...waits].sort()).toEqual([
      ['r-decide', 'decision'],
      ['r-failed', 'failed'],
    ]);
    expect([...waits].sort()).toEqual([...inbox].sort());
  });

  it('names no decision before the dismissals were first read, as the Inbox draws none', () => {
    const waits = boardWaitsOf(CARDS, { ...noticesOf(), notices: null });

    expect([...waits]).toEqual([['r-failed', 'failed']]);
  });
});
