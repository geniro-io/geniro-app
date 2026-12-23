import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeEntityManager } from '../../agents/__tests__/fake-entity-manager';
import {
  HOST_QUESTION_TOOL,
  HOST_THREAD_QUESTION_CARD,
  type SendMessageImage,
} from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { ChatService } from '../../agents/services/chat.service';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { AnswerImagesService, BUSY_RECHECKS_MS } from './answer-images.service';
import type { TeamExecutorService } from './team-executor.service';

const IMAGES: SendMessageImage[] = [{ mediaType: 'image/png', data: 'AAAA' }];
const busy = () => new ConflictException('RUN_BUSY', 'a turn is running');
const awaits = () => new ConflictException('RUN_AWAITS_ANSWER', 'a card waits');

function harness(run: { teamId?: string | null; status?: string } = {}) {
  const log: string[] = [];
  const row = {
    id: 'run-1',
    teamId: run.teamId ?? null,
    status: run.status ?? 'running',
  };
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const sendChat = vi.fn(async () => {
    log.push('pictures');
  });
  const sendTeam = vi.fn(async () => {
    log.push('pictures');
  });
  const notSent = vi.fn(() => Promise.resolve(true));
  const save = vi.fn((_runId: string, mediaType: string) => ({
    id: 'stored.png',
    mediaType,
  }));
  const service = new AnswerImagesService(
    fakeEntityManager(),
    {
      getById: (id: string) => Promise.resolve({ ...row, id }),
    } as unknown as RunDao,
    approvals,
    { sendMessage: sendChat } as unknown as ChatService,
    { sendAnswerImages: sendTeam } as unknown as TeamExecutorService,
    bus,
    { notSent } as unknown as RunNoticeWriter,
    { save } as unknown as AttachmentStoreService,
  );
  const ask = (requestId = 'q-1', runId = 'run-1') => {
    let handOver = (): void => undefined;
    const respond = vi.fn((_allow: boolean, answer?: string) => {
      log.push(`answer ${answer}`);
      return new Promise<void>((resolve) => {
        handOver = resolve;
      });
    });
    approvals.track({
      runId,
      memberId: 'agent',
      requestId,
      toolName: HOST_QUESTION_TOOL,
      input: {},
      question: true,
      deferred: true,
      respond,
    });
    return { respond, handOver: () => handOver() };
  };
  const settle = (status: 'completed' | 'cancelled', runId = 'run-1') =>
    bus.publishRunStatus({ runId, status });
  return {
    service,
    approvals,
    ask,
    settle,
    log,
    row,
    sendChat,
    sendTeam,
    notSent,
    save,
    answer: (text = 'CSV', images = IMAGES) =>
      service.answer('run-1', 'q-1', text, images, 'remote'),
  };
}

const drain = () => vi.advanceTimersByTimeAsync(0);

describe('AnswerImagesService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers first, and sends the pictures only once the agent has the answer', async () => {
    const h = harness();
    const card = h.ask();

    h.answer();
    await drain();
    expect(h.log).toEqual(['answer CSV']);

    card.handOver();
    await drain();
    expect(h.log).toEqual(['answer CSV', 'pictures']);
    expect(h.sendChat).toHaveBeenCalledWith('run-1', '', IMAGES, {
      sparesQuestion: true,
    });
  });

  it('sends a team run its pictures through the team', async () => {
    const h = harness({ teamId: 'team-1' });
    const card = h.ask();

    h.answer();
    card.handOver();
    await drain();

    expect(h.sendTeam).toHaveBeenCalledWith('run-1', IMAGES);
    expect(h.sendChat).not.toHaveBeenCalled();
  });

  it('refuses a question nobody asks any more, sending no picture', async () => {
    const h = harness();
    const closed = expect.objectContaining({ errorCode: 'QUESTION_CLOSED' });

    expect(() => h.answer()).toThrow(closed);

    h.approvals.track({
      runId: 'run-1',
      memberId: 'agent',
      requestId: 'q-1',
      toolName: 'AskUserQuestion',
      input: {},
      question: true,
      respond: () => false,
    });
    expect(() => h.answer()).toThrow(closed);

    await drain();
    expect(h.sendChat).not.toHaveBeenCalled();
  });

  it('takes a repeat of an accepted answer once, and refuses a different one', async () => {
    const h = harness();
    const card = h.ask();
    h.answer();
    h.answer();
    card.handOver();
    await drain();
    h.answer();
    await drain();

    expect(card.respond).toHaveBeenCalledTimes(1);
    expect(h.sendChat).toHaveBeenCalledTimes(1);
    expect(() => h.answer('JSON')).toThrow(
      expect.objectContaining({ errorCode: 'QUESTION_CLOSED' }),
    );
  });

  it('offers pictures a busy run refused again, and delivers them once', async () => {
    const h = harness();
    h.sendChat.mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
    const card = h.ask();
    h.answer();
    card.handOver();
    await drain();
    expect(h.sendChat).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(BUSY_RECHECKS_MS[0]!);
    expect(h.sendChat).toHaveBeenCalledTimes(2);

    h.settle('completed', 'another-run');
    await drain();
    expect(h.sendChat).toHaveBeenCalledTimes(2);

    h.settle('completed');
    await drain();
    expect(h.sendChat).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.sendChat).toHaveBeenCalledTimes(3);
    expect(h.notSent).not.toHaveBeenCalled();
  });

  it('keeps pictures back while the next question stands, until its answer’s turn ends', async () => {
    const h = harness();
    h.sendChat.mockRejectedValueOnce(awaits());
    const card = h.ask();
    h.answer();
    card.handOver();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.sendChat).toHaveBeenCalledTimes(1);

    h.settle('completed');
    await drain();
    expect(h.sendChat).toHaveBeenCalledTimes(2);
  });

  const STORED = [{ id: 'stored.png', mediaType: 'image/png' }];

  it.each([
    { when: 'before the first try', refused: false },
    { when: 'after a refused try', refused: true },
  ])(
    'leaves the pictures in the thread as a message not sent once the user stops it $when, starting nothing',
    async ({ refused }) => {
      const h = harness();
      if (refused) {
        h.sendChat.mockRejectedValueOnce(busy());
      }
      const card = h.ask();
      h.answer();
      if (refused) {
        card.handOver();
        await drain();
      }
      h.settle('cancelled');
      card.handOver();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(h.sendChat).toHaveBeenCalledTimes(refused ? 1 : 0);
      expect(h.notSent).toHaveBeenCalledTimes(1);
      expect(h.notSent).toHaveBeenCalledWith('run-1', STORED, undefined);

      h.answer();
      await drain();
      expect(card.respond).toHaveBeenCalledTimes(1);
      expect(h.notSent).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves pictures the thread refuses in it too, with the reason', async () => {
    const h = harness();
    h.sendChat.mockRejectedValueOnce(
      new ConflictException('RUN_ARCHIVED', 'this chat is archived'),
    );
    const card = h.ask();
    h.answer();
    card.handOver();
    await drain();

    expect(h.notSent).toHaveBeenCalledWith(
      'run-1',
      STORED,
      'this chat is archived',
    );
  });

  it('loses pictures it still holds when the daemon restarts: nothing of them is stored, and the same answer is refused', async () => {
    const before = harness();
    before.sendChat.mockRejectedValue(busy());
    const card = before.ask();
    before.answer();
    card.handOver();
    await drain();
    expect(card.respond).toHaveBeenCalledTimes(1);
    expect(before.sendChat).toHaveBeenCalledTimes(1);
    expect(before.save).not.toHaveBeenCalled();
    expect(before.notSent).not.toHaveBeenCalled();

    const after = harness();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(after.sendChat).not.toHaveBeenCalled();
    expect(after.notSent).not.toHaveBeenCalled();
    expect(() => after.answer()).toThrow(
      expect.objectContaining({ errorCode: 'QUESTION_CLOSED' }),
    );
  });

  describe('a thread’s question relayed to the manager', () => {
    const relay = (h: ReturnType<typeof harness>) =>
      h.approvals.track({
        runId: 'run-1',
        memberId: 'agent',
        requestId: 'q-1',
        toolName: HOST_THREAD_QUESTION_CARD,
        input: { threadRunId: 'thread-9', threadRequestId: 'q-9' },
        question: false,
        deferred: true,
        standing: true,
        respond: (allow, answer) => {
          h.approvals.resolve('thread-9', 'q-9', allow, answer);
          return true;
        },
      });

    it('sends the pictures to that thread, after the answer', async () => {
      const h = harness();
      const thread = h.ask('q-9', 'thread-9');
      relay(h);

      h.answer();
      await drain();
      expect(h.log).toEqual(['answer CSV']);

      thread.handOver();
      await drain();
      expect(h.sendChat).toHaveBeenCalledTimes(1);
      expect(h.sendChat).toHaveBeenCalledWith('thread-9', '', IMAGES, {
        sparesQuestion: true,
      });
    });

    it('refuses the answer and leaves the relay open when the thread no longer asks', () => {
      const h = harness();
      relay(h);

      expect(() => h.answer()).toThrow(
        expect.objectContaining({ errorCode: 'QUESTION_CLOSED' }),
      );
      expect(h.approvals.listByRun('run-1')).toHaveLength(1);
    });
  });
});
