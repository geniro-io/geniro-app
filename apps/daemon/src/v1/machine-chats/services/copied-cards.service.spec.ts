import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { CopiedCards } from './copied-cards.service';

const RUN = 'chat-there';
const request = (id: string) => ({
  kind: 'approval_request',
  memberId: 'agent',
  payload: JSON.stringify({ id, toolName: 'Bash', input: { command: 'make' } }),
});
const verdict = (id: string) => ({
  kind: 'approval_verdict',
  memberId: 'agent',
  payload: JSON.stringify({ id, allow: true, answer: 'Go on' }),
});

describe('CopiedCards', () => {
  let rows: unknown[];
  let approvals: ApprovalRegistry;
  let outbox: AnswerOutbox;
  let cards: CopiedCards;
  const ask = vi.fn(async (_runId: string, _ask: unknown) => ({ taken: true }));
  const open = (): string[] =>
    approvals.listByRun(RUN).map(({ requestId }) => requestId);

  beforeEach(async () => {
    ask.mockReset();
    rows = [request('card-1')];
    approvals = new ApprovalRegistry();
    outbox = new AnswerOutbox(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    cards = new CopiedCards(
      { fork: () => ({}) } as never,
      { rowsOfKinds: async () => rows } as never,
      approvals,
      outbox,
      { ask } as never,
      new AgentEventBus(),
    );
    await cards.refresh(RUN, true);
  });

  it('sends the answer with its pictures and the user’s words, and shows the card no second time before its row comes', async () => {
    const images = [{ mediaType: 'image/png' as const, data: 'cGlj' }];
    outbox.holdPictures(RUN, 'card-1', images, 'Go on, as pictured');
    approvals.resolve(
      RUN,
      'card-1',
      true,
      'Go on',
      undefined,
      'manager',
      { userWords: 'yes, go on', returned: true },
    );

    await cards.refresh(RUN, true);

    expect(open()).toEqual([]);
    expect(ask).toHaveBeenCalledExactlyOnceWith(RUN, {
      kind: 'answerCard',
      request: 'card-1',
      allow: true,
      answer: 'Go on',
      images,
      unsentAnswer: 'Go on, as pictured',
      userWords: 'yes, go on',
      returned: true,
    });
  });

  it('says that an answer was not taken, and puts the card up again', async () => {
    ask.mockRejectedValueOnce(new Error('no answer'));
    const lost = vi.fn();
    outbox.onLost(lost);
    const [card] = approvals.listByRun(RUN);
    approvals.resolve(RUN, 'card-1', true);

    await expect(card!.handedOver).rejects.toThrow('no answer');
    expect(lost).toHaveBeenCalledWith(RUN, 'card-1', 'not-delivered');
    expect(await cards.refresh(RUN, true)).toBe(true);
    expect(open()).toEqual(['card-1']);
  });

  it('takes a card down with the verdict it got elsewhere', async () => {
    const [card] = approvals.listByRun(RUN);
    rows = [request('card-1'), verdict('card-1'), request('card-2')];

    await cards.refresh(RUN, true);

    expect(open()).toEqual(['card-2']);
    expect(card!.given).toEqual({ allow: true, answer: 'Go on' });
    await cards.refresh(RUN, false);
    expect(open()).toEqual([]);
  });
});
