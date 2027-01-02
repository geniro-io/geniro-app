import { describe, expect, it } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import type { SettingsNoticesStore } from '../chats/settings-notices-context';
import {
  drawsDoneCard,
  newestDoneSeqByRun,
  type ThreadDoneDismissals,
} from '../chats/thread-done-context';
import { attentionCardsOf, attentionCountsOf } from './use-attention-cards';

const DISMISSED_AT = '2026-12-04T10:30:00.000Z';

function doneRow(
  seq: number,
  runId: string,
): { seq: number; payload: unknown } {
  return {
    seq,
    payload: {
      severity: 'info',
      message: `${runId} is done`,
      woke: false,
      threadDone: [
        {
          runId,
          title: runId,
          handle: runId,
          summary: null,
          pullRequest: null,
        },
      ],
    },
  };
}

describe('Needs you and the manager chat feed', () => {
  it('name the same finished threads, dismissals and newer finishes included', () => {
    const boardCards = [
      boardCard('fresh', {
        column: 'done',
        finishKey: 'fk-fresh',
        attentionAt: '2026-12-04T10:00:00.000Z',
        outcome: { summary: 'Ready to merge.', needsYou: 'Merge it.' },
      }),
      boardCard('dismissed', {
        column: 'done',
        finishKey: 'fk-dismissed',
        attentionAt: '2026-12-04T10:00:00.000Z',
      }),
      boardCard('again', {
        column: 'done',
        finishKey: 'fk-again-2',
        attentionAt: '2026-12-04T11:00:00.000Z',
      }),
      boardCard('read-before', {
        column: 'done',
        finishKey: 'fk-read-now',
        attentionAt: '2026-12-04T10:00:00.000Z',
      }),
      boardCard('working', { column: 'working' }),
    ];
    const rows = [
      doneRow(5, 'fresh'),
      doneRow(6, 'dismissed'),
      doneRow(7, 'again'),
      doneRow(8, 'read-before'),
      doneRow(12, 'again'),
    ];
    const dismissals: ThreadDoneDismissals = {
      through: new Map([
        ['dismissed', 10],
        ['again', 10],
        ['read-before', 10],
      ]),
      finishes: new Map([
        ['dismissed', 'fk-dismissed'],
        ['again', 'fk-again-1'],
        ['read-before', 'fk-read-before'],
      ]),
      dismissedAt: new Map([
        ['dismissed', DISMISSED_AT],
        ['again', DISMISSED_AT],
        ['read-before', DISMISSED_AT],
      ]),
      dismiss: () => undefined,
    };
    const finishKeys = new Map(
      boardCards.flatMap((card) =>
        card.finishKey === null || card.finishKey === undefined
          ? []
          : [[card.run.id, card.finishKey] as const],
      ),
    );

    const cards = attentionCardsOf({
      requests: [],
      asking: [],
      boardCards,
      items: [],
      waiting: null,
      notices: {
        notices: new Map(),
        login: { starting: null, login: null },
        detections: [],
      } as unknown as SettingsNoticesStore,
      doneDismissals: dismissals,
      unseen: new Set(boardCards.map((card) => card.run.id)),
    });
    const gallery = cards
      .filter((card) => card.kind === 'finished' || card.kind === 'decision')
      .map((card) =>
        card.kind === 'finished' || card.kind === 'decision'
          ? card.card.run.id
          : '',
      );
    const newest = newestDoneSeqByRun(rows);
    const feed = rows.flatMap((row) => {
      const [done] = (row.payload as { threadDone: { runId: string }[] })
        .threadDone;
      return done !== undefined &&
        drawsDoneCard(newest, dismissals, finishKeys, done.runId, row.seq)
        ? [done.runId]
        : [];
    });

    expect(gallery.sort()).toEqual(['again', 'fresh']);
    expect(feed.sort()).toEqual(gallery.sort());
    const counts = attentionCountsOf(cards);
    expect([counts.finished, counts.decisions]).toEqual([1, 1]);
    expect(counts.finished + counts.decisions).toBe(feed.length);
    expect([counts.needsYou, counts.later]).toEqual([1, 1]);
  });
});
