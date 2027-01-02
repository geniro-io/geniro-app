import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeEntityManager } from '../../agents/__tests__/fake-entity-manager';
import {
  HOST_DELETE_TEAM_TOOL,
  HOST_QUESTION_TOOL,
  HOST_THREAD_QUESTION_CARD,
  type SendExtras,
  type SendMessageImage,
} from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { ChatService } from '../../agents/services/chat.service';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import type { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { noMachineActs } from '../../machines/__tests__/no-machine-acts';
import {
  AnswerImagesService,
  BUSY_RECHECKS_MS,
  QUIT_WAIT_MS,
  QUIT_WITHDRAW_MS,
} from './answer-images.service';
import type { TeamExecutorService } from './team-executor.service';

const IMAGES: SendMessageImage[] = [{ mediaType: 'image/png', data: 'AAAA' }];
const busy = () => new ConflictException('RUN_BUSY', 'a turn is running');
const awaits = () => new ConflictException('RUN_AWAITS_ANSWER', 'a card waits');

function harness(run: { teamId?: string | null; status?: string } = {}) {
  const log: string[] = [];
  const mailbox = { returnsQuestion: vi.fn(() => true) };
  const row = {
    id: 'run-1',
    teamId: run.teamId ?? null,
    status: run.status ?? 'running',
  };
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const sendChat = vi.fn(
    async (
      _runId: string,
      _text: string,
      _images: SendMessageImage[],
      _options?: { sparesQuestion?: boolean } & SendExtras,
    ): Promise<void> => {
      log.push('pictures');
    },
  );
  const sendTeam = vi.fn(
    async (
      _runId: string,
      _images: SendMessageImage[],
      _beforeHandOff?: () => void,
    ): Promise<void> => {
      log.push('pictures');
    },
  );
  const notSent = vi.fn(() => Promise.resolve(true));
  const save = vi.fn((_runId: string, mediaType: string) => ({
    id: 'stored.png',
    mediaType,
  }));
  const undelivered = new Map<string, string | null>();
  const outboxOf = () =>
    new AnswerOutbox(
      fakeEntityManager(),
      {
        setUndeliveredAnswers: async (id: string, value: string | null) => {
          undelivered.set(id, value);
        },
        listRunsWithUndeliveredAnswers: async () =>
          [...undelivered]
            .filter(([, value]) => value !== null)
            .map(([id, undeliveredAnswers]) => ({ id, undeliveredAnswers })),
      } as unknown as RunDao,
      { notSent } as unknown as RunNoticeWriter,
      { save } as unknown as AttachmentStoreService,
    );
  const outbox = outboxOf();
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
    outbox,
    noMachineActs(),
    mailbox as unknown as ThreadInboxService,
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
      origin: 'geniro',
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
    outbox,
    mailbox,
    giveBack: () =>
      service.answer(
        'run-1',
        'q-1',
        {
          text: 'go on by yourself',
          images: [],
          spoken: { userWords: 'merge it', returned: true },
        },
        'manager',
      ),
    relaunch: () => outboxOf().reportLeftOver(),
    answer: (text = 'CSV', images = IMAGES, unsentText?: string) =>
      service.answer('run-1', 'q-1', { text, images, unsentText }, 'remote'),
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
      beforeHandOff: expect.any(Function),
    });
  });

  it('sends a team run its pictures through the team', async () => {
    const h = harness({ teamId: 'team-1' });
    const card = h.ask();

    h.answer();
    card.handOver();
    await drain();

    expect(h.sendTeam).toHaveBeenCalledWith(
      'run-1',
      IMAGES,
      expect.any(Function),
      'agent',
    );
    expect(h.sendChat).not.toHaveBeenCalled();
  });

  it('gives a question back only while what the user allowed stands', () => {
    const h = harness();
    const card = h.ask();

    h.mailbox.returnsQuestion.mockReturnValueOnce(false);
    expect(h.giveBack).toThrow('no longer open');
    expect(card.respond).not.toHaveBeenCalled();

    h.giveBack();
    expect(card.respond).toHaveBeenCalledTimes(1);
  });

  it('takes a worded answer with no picture once, and sends nothing after it', async () => {
    const h = harness();
    const card = h.ask();

    h.answer('CSV', []);
    h.answer('CSV', []);
    card.handOver();
    await drain();

    expect(card.respond).toHaveBeenCalledTimes(1);
    expect(h.sendChat).not.toHaveBeenCalled();
    expect(h.sendTeam).not.toHaveBeenCalled();
  });

  it.each([
    ['answer', (h: ReturnType<typeof harness>) => h.answer('CSV', [])],
    [
      'verdict',
      (h: ReturnType<typeof harness>) =>
        h.service.verdict('run-1', 'q-1', { allow: true }, 'desktop'),
    ],
  ])(
    'sends the same %s again to the card put up once more after the server of its chat did not take it',
    async (_what, give) => {
      const h = harness();
      h.ask().respond.mockReturnValue(Promise.reject(new Error('silent')));
      give(h);
      await drain();
      const again = h.ask();

      give(h);
      give(h);

      expect(again.respond).toHaveBeenCalledTimes(1);
    },
  );

  it('shows a worded answer that was not sent once, in its own words', async () => {
    const h = harness();
    h.ask();
    h.answer('CSV', [], 'a wording for pictures there are none of');
    await h.outbox.accept('run-1', 'q-1', 'CSV');

    await h.outbox.notSent('run-1', ['q-1']);

    expect(h.outbox.takePictures('run-1', 'q-1')).toBeNull();
    expect(h.notSent.mock.calls).toEqual([
      ['run-1', [], undefined, 'CSV', 'q-1'],
    ]);
  });

  it('leaves a card only the Mac may approve open when a paired device answers it in words', () => {
    const h = harness();
    const respond = vi.fn(() => true);
    h.approvals.track({
      runId: 'run-1',
      memberId: 'agent',
      requestId: 'q-1',
      toolName: HOST_DELETE_TEAM_TOOL,
      input: { macOnly: true },
      question: false,
      origin: 'geniro',
      deferred: true,
      respond,
    });

    expect(() => h.answer('apply', [])).toThrow(
      expect.objectContaining({ errorCode: 'QUESTION_CLOSED' }),
    );

    expect(respond).not.toHaveBeenCalled();
    expect(h.approvals.listByRun('run-1')).toHaveLength(1);
  });

  describe('a verdict', () => {
    const closed = expect.objectContaining({ errorCode: 'QUESTION_CLOSED' });

    it.each([
      ['a refusal', { allow: false }, [false]],
      ['an approval', { allow: true }, [true]],
      ['a refusal with a note', { allow: false, answer: 'no' }, [false, 'no']],
      [
        'a picked option',
        { allow: true, optionId: 'session' },
        [true, undefined, 'session'],
      ],
    ] as const)('takes %s once however often it is sent', (_, sent, passed) => {
      const h = harness();
      const card = h.ask();

      h.service.verdict('run-1', 'q-1', sent, 'remote');
      h.service.verdict('run-1', 'q-1', { ...sent }, 'remote');

      expect(card.respond.mock.calls).toEqual([passed]);
    });

    it.each([
      [{ allow: false }, { allow: true }],
      [{ allow: true }, { allow: false }],
      [{ allow: true }, { allow: true, optionId: 'session' }],
    ])('never lets %o give way to %o', (first, second) => {
      const h = harness();
      const card = h.ask();
      h.service.verdict('run-1', 'q-1', first, 'desktop');

      expect(() =>
        h.service.verdict('run-1', 'q-1', second, 'desktop'),
      ).toThrow(closed);
      h.service.verdict('run-1', 'q-1', first, 'desktop');

      expect(card.respond).toHaveBeenCalledTimes(1);
      expect(card.respond.mock.calls[0]![0]).toBe(first.allow);
    });

    it('never turns a refused question into an answered one, nor the other way round', () => {
      const h = harness();
      const card = h.ask();
      h.service.verdict('run-1', 'q-1', { allow: false }, 'remote');
      expect(() => h.answer('CSV', [])).toThrow(closed);

      const other = h.ask('q-2');
      h.service.answer('run-1', 'q-2', { text: 'CSV', images: [] }, 'remote');
      expect(() =>
        h.service.verdict('run-1', 'q-2', { allow: false }, 'remote'),
      ).toThrow(closed);

      expect(card.respond.mock.calls).toEqual([[false]]);
      expect(other.respond.mock.calls).toEqual([[true, 'CSV']]);
    });

    it('answers only the card it names, of two members of one run and of another run', () => {
      const h = harness();
      const named = h.ask('q-1');
      const sibling = h.ask('q-2');
      const elsewhere = h.ask('q-1', 'run-2');

      h.service.verdict('run-1', 'q-1', { allow: true }, 'remote');

      expect(named.respond).toHaveBeenCalledTimes(1);
      expect(sibling.respond).not.toHaveBeenCalled();
      expect(elsewhere.respond).not.toHaveBeenCalled();
    });

    it('keeps a card only the Mac may approve open for a paired device’s approval, and takes its refusal', () => {
      const h = harness();
      const respond = vi.fn(() => true);
      h.approvals.track({
        runId: 'run-1',
        memberId: 'agent',
        requestId: 'q-1',
        toolName: HOST_DELETE_TEAM_TOOL,
        input: { macOnly: true },
        question: false,
        origin: 'geniro',
        deferred: true,
        respond,
      });

      expect(() =>
        h.service.verdict('run-1', 'q-1', { allow: true }, 'remote'),
      ).toThrow(expect.objectContaining({ errorCode: 'WAITS_FOR_MAC' }));
      expect(respond).not.toHaveBeenCalled();
      expect(h.approvals.listByRun('run-1')).toHaveLength(1);

      h.service.verdict('run-1', 'q-1', { allow: false }, 'remote');
      expect(respond.mock.calls).toEqual([[false]]);
    });

    it('says so when the turn that asked could no longer take it', () => {
      const h = harness();
      h.approvals.track({
        runId: 'run-1',
        memberId: 'agent',
        requestId: 'q-1',
        toolName: 'Bash',
        input: {},
        question: false,
        origin: 'geniro',
        respond: () => false,
      });

      for (let press = 0; press < 2; press += 1) {
        expect(() =>
          h.service.verdict('run-1', 'q-1', { allow: true }, 'desktop'),
        ).toThrow(closed);
      }
    });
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
      origin: 'geniro',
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

  describe.each([
    'Keep the copy:\n(1 image attached)',
    'Keep the copy:\n(1 image attached — see the next message)',
  ])('while the agent has not had the answer %j either', (quote) => {
    const NOTED = `${quote}\n(1 image attached — see the next message)`;
    const TOGETHER = `${quote}\n(1 image attached)`;
    const ONE = ['run-1', STORED, undefined, TOGETHER, 'q-1'];

    async function waiting() {
      const h = harness();
      const card = h.ask();
      h.answer(NOTED, IMAGES, TOGETHER);
      await h.outbox.accept('run-1', 'q-1', NOTED);
      await drain();
      return { ...h, card };
    }

    it('shows both as one message not sent after a Stop', async () => {
      const h = await waiting();

      h.settle('cancelled');
      await h.outbox.notSent('run-1', ['q-1']);
      h.card.handOver();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(h.notSent.mock.calls).toEqual([ONE]);
      expect(h.sendChat).not.toHaveBeenCalled();
    });

    it('leaves the answer as it was sent when a client gave no other wording', async () => {
      const h = harness();
      h.ask();
      h.answer(NOTED);
      await h.outbox.accept('run-1', 'q-1', NOTED);

      await h.outbox.notSent('run-1', ['q-1']);

      expect(h.notSent.mock.calls).toEqual([
        ['run-1', STORED, undefined, NOTED, 'q-1'],
      ]);
    });

    it('shows both as one message not sent at the next launch after a quit', async () => {
      const h = await waiting();

      const quit = h.service.beforeApplicationShutdown();
      await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS);
      await quit;
      expect(h.notSent).not.toHaveBeenCalled();

      await h.relaunch();
      await h.relaunch();
      expect(h.notSent.mock.calls).toEqual([ONE]);
      expect(h.sendChat).not.toHaveBeenCalled();
    });
  });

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

  describe('when Geniro quits or updates', () => {
    it.each([
      { held: 'the agent has no answer yet', handedOver: false },
      { held: 'the run is busy', handedOver: true, refusal: busy },
      { held: 'the next question stands', handedOver: true, refusal: awaits },
    ])(
      'leaves the pictures in the thread as a message not sent while $held, and sends them no more',
      async ({ handedOver, refusal }) => {
        const h = harness();
        if (refusal) {
          h.sendChat.mockRejectedValueOnce(refusal());
        }
        const card = h.ask();
        h.answer();
        if (handedOver) {
          card.handOver();
        }
        await drain();
        const tried = h.sendChat.mock.calls.length;
        let written = false;
        h.notSent.mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 50);
          });
          written = true;
          return true;
        });

        const quit = h.service.beforeApplicationShutdown().then(() => written);
        await vi.advanceTimersByTimeAsync(50);
        expect(await quit).toBe(true);

        card.handOver();
        h.settle('completed');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.sendChat).toHaveBeenCalledTimes(tried);
        expect(h.notSent).toHaveBeenCalledTimes(1);
        expect(h.notSent).toHaveBeenCalledWith('run-1', STORED, undefined);
      },
    );

    it.each([
      { outcome: 'went out', refused: false },
      { outcome: 'was refused', refused: true },
    ])(
      'waits for a send under way that $outcome, and keeps its pictures only when they were refused',
      async ({ refused }) => {
        const h = harness();
        let end = (): void => undefined;
        h.sendChat.mockImplementationOnce(
          () =>
            new Promise<void>((resolve, reject) => {
              end = () => (refused ? reject(busy()) : resolve());
            }),
        );
        const card = h.ask();
        h.answer();
        card.handOver();
        await drain();

        let left = false;
        const quit = h.service.beforeApplicationShutdown().then(() => {
          left = true;
        });
        await drain();
        expect(left).toBe(false);

        end();
        await drain();
        await quit;
        expect(h.sendChat).toHaveBeenCalledTimes(1);
        expect(h.notSent).toHaveBeenCalledTimes(refused ? 1 : 0);
      },
    );

    it('keeps the pictures of an answer that arrives while it is quitting', async () => {
      const h = harness();
      h.ask();
      await h.service.beforeApplicationShutdown();

      h.answer();
      await drain();

      expect(h.sendChat).not.toHaveBeenCalled();
      expect(h.notSent).toHaveBeenCalledTimes(1);
    });

    /** A send that hangs, before or after the agent has the pictures. */
    const hang = (h: ReturnType<typeof harness>, team: boolean) => {
      let handOff = (): void => undefined;
      const hung = new Promise<void>(() => {});
      if (team) {
        h.sendTeam.mockImplementationOnce((_run, _images, before) => {
          handOff = before!;
          return hung;
        });
      } else {
        h.sendChat.mockImplementationOnce((_run, _text, _images, options) => {
          handOff = options!.beforeHandOff!;
          return hung;
        });
      }
      return { handOff: () => handOff() };
    };

    it.each([{ team: false }, { team: true }])(
      'keeps the pictures of a send that hangs before the agent has them, and lets it hand nothing over later (team: $team)',
      async ({ team }) => {
        const h = harness({ teamId: team ? 'team-1' : null });
        const send = hang(h, team);
        const card = h.ask();
        h.answer();
        card.handOver();
        await drain();

        const quit = h.service.beforeApplicationShutdown();
        await vi.advanceTimersByTimeAsync(QUIT_WITHDRAW_MS);
        await quit;

        expect(h.notSent).toHaveBeenCalledTimes(1);
        expect(h.notSent).toHaveBeenCalledWith('run-1', STORED, undefined);
        expect(send.handOff).toThrow(
          expect.objectContaining({ errorCode: 'SEND_WITHDRAWN' }),
        );
      },
    );

    it('does not call pictures the agent already has not sent, though their send never ends', async () => {
      const h = harness();
      const send = hang(h, false);
      const card = h.ask();
      h.answer();
      card.handOver();
      await drain();
      send.handOff();

      const quit = h.service.beforeApplicationShutdown();
      await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS);
      await quit;

      expect(h.notSent).not.toHaveBeenCalled();
    });

    it('keeps them once when their own writing outlasts the time to take them back', async () => {
      const h = harness();
      h.sendChat.mockRejectedValueOnce(busy());
      const card = h.ask();
      h.answer();
      card.handOver();
      await drain();
      h.notSent.mockReturnValueOnce(new Promise<boolean>(() => {}));

      const quit = h.service.beforeApplicationShutdown();
      await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS);
      await quit;

      expect(h.notSent).toHaveBeenCalledTimes(1);
    });
  });

  it('loses pictures it still holds when the daemon crashes: nothing of them is stored, and the same answer is refused', async () => {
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
        origin: 'geniro',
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
        beforeHandOff: expect.any(Function),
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
