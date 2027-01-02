import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import {
  HOST_THREAD_QUESTION_CARD,
  type RunWire,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ThreadMessageDao } from '../../agents/dao/thread-message.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { STAGE_REMINDER_ROW } from '../../agents/utils/thread-answer';
import { Run } from '../../runs/entity/run.entity';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import { CommandCenterDoneDismissalDao } from '../dao/command-center-done-dismissal.dao';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import { CommandCenterService } from './command-center.service';
import { CommandCenterNoticesService } from './command-center-notices.service';

const HOUR = 60 * 60_000;
const MINUTE = 60_000;

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

/** The run as the chat listing states it, with the fields the board reads. */
function wireOf(run: Run, awaiting: ReadonlySet<string>): RunWire {
  return {
    id: run.id,
    status: run.status,
    title: run.title,
    awaiting: awaiting.has(run.id) ? 'approval' : null,
    outcome: null,
    pullRequests: [],
    lastMessage: null,
    lastActivityAt: null,
    createdAt: run.createdAt.toISOString(),
    taskIdentifier: run.taskIdentifier,
    teamOrigin: run.teamOrigin,
  } as unknown as RunWire;
}

describe('CommandCenterService.board', () => {
  let db: Db;
  let now: number;
  let pending: Set<string>;
  let chats: {
    listChats: ReturnType<typeof vi.fn>;
    findCommandCenterChat: ReturnType<typeof vi.fn>;
  };
  let executor: { listRuns: ReturnType<typeof vi.fn> };
  let service: CommandCenterService;
  let approvals: ApprovalRegistry;

  beforeEach(async () => {
    approvals = new ApprovalRegistry();
    db = await commandCenterDb();
    now = Date.now();
    pending = new Set();
    const runDao = new RunDao(db.em);
    chats = {
      listChats: vi.fn(
        async (scope: 'active', page: { runIds?: string[] } = {}) =>
          (await runDao.listChats(scope, db.em.fork(), page)).map((run) =>
            wireOf(run, pending),
          ),
      ),
      findCommandCenterChat: vi.fn(async () => {
        const [run] = await runDao.listCommandCenterChats(db.em.fork());
        return run === undefined ? null : wireOf(run, pending);
      }),
    };
    executor = {
      listRuns: vi.fn(
        async (scope: 'active', page: { runIds?: string[] } = {}) =>
          (await runDao.listTeamRuns(scope, db.em.fork(), page)).map((run) =>
            wireOf(run, pending),
          ),
      ),
    };
    const bus = new AgentEventBus();
    const inbox = new ThreadInboxService(
      db.em,
      new ThreadMessageDao(db.em),
      runDao,
      bus,
      { oweKeyNote: () => true, readTextThrough: () => undefined } as never,
      { warn: async () => undefined } as never,
    );
    service = new CommandCenterService(
      db.em,
      runDao,
      new ItemDao(db.em),
      new ThreadAnswerService(db.em, new ItemDao(db.em)),
      chats as unknown as ChatService,
      executor as unknown as TeamExecutorService,
      inbox,
      new TaskDao(db.em),
      new CommandCenterRosterDao(db.em),
      new CommandCenterThreadStartDao(db.em),
      undefined,
      approvals,
    );
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  /** A chat whose newest transcript row is `ageMs` old. */
  async function seedChatAged(
    id: string,
    ageMs: number,
    extra: Partial<Run> = {},
  ): Promise<void> {
    await db.seedRun(id, extra);
    await db.seedItem(
      id,
      1,
      new Date(now - ageMs),
      'message',
      { text: 'hi' },
      {
        role: 'user',
      },
    );
  }

  it('shows every active thread however long ago it moved, a finished one included, and none archived', async () => {
    await seedChatAged('recent', HOUR);
    await seedChatAged('two-weeks', 14 * 24 * HOUR);
    await seedChatAged('running-old', 10 * 24 * HOUR, { status: 'running' });
    await seedChatAged('archived', HOUR, { archivedAt: new Date(now) });
    await seedChatAged('finished', HOUR);
    await db.seedTask('finished', 'done');
    await seedChatAged('finished-archived', HOUR, {
      archivedAt: new Date(now),
    });
    await db.seedTask('finished-archived', 'done');

    const board = await service.board();

    expect(board.cards.map((card) => card.run.id).sort()).toEqual([
      'finished',
      'recent',
      'running-old',
      'two-weeks',
    ]);
  });

  it('refuses Retry on a failed chat an agent leads only where its failed turn held no message of the user’s', async () => {
    const ledByRosa: Partial<Run> = {
      status: 'failed',
      teamId: 'agent:rosa',
      teamOrigin: 'agent',
      teamSnapshot: JSON.stringify({
        name: 'Rosa',
        members: [
          {
            id: 'rosa',
            name: 'Rosa',
            role: 'Answers',
            agent: 'claude',
            approval: 'ask',
          },
        ],
        triggers: [{ kind: 'first-message', member: 'rosa' }],
        instructionBlocks: [],
      }),
    };
    const rosa = { memberId: 'rosa' };
    const at = new Date(now - MINUTE);
    await db.seedRun('asked', ledByRosa);
    await db.seedItem(
      'asked',
      1,
      at,
      'message',
      { text: 'go' },
      {
        role: 'user',
      },
    );
    await db.seedItem('asked', 2, at, 'error', { message: 'boom' }, rosa);
    await db.seedRun('woken', ledByRosa);
    await db.seedItem(
      'woken',
      1,
      at,
      'message',
      { text: 'go' },
      {
        role: 'user',
      },
    );
    await db.seedItem('woken', 2, at, 'turn_complete', {}, rosa);
    await db.seedItem('woken', 3, at, 'error', { message: 'boom' }, rosa);

    const board = await service.board();

    expect(
      Object.fromEntries(
        board.cards.map((card) => [card.run.id, card.retryRefused ?? false]),
      ),
    ).toEqual({ asked: false, woken: true });
  });

  it('never shows the manager or an app-own chat, running or not', async () => {
    await db.seedRun('manager', { commandCenter: true, status: 'running' });
    await db.seedItem(
      'manager',
      1,
      new Date(now - MINUTE),
      'message',
      { text: 'x' },
      { role: 'user' },
    );
    await seedChatAged('project-chat', HOUR, {
      editsProjectId: 'p1',
      status: 'running',
    });
    await seedChatAged('builder-chat', HOUR, { editsTeamSlug: 'team-a' });
    await seedChatAged('analysis', HOUR, { analysisSourceRunId: 'thread-x' });
    await seedChatAged('plain-chat', HOUR);
    await db.seedRoster('manager', 'plain-chat', 't1', {
      note: 'waits for schema',
    });

    const board = await service.board();

    expect(board.manager?.id).toBe('manager');
    expect(board.cards.map((card) => card.run.id)).toEqual(['plain-chat']);
    expect(board.cards[0]).toMatchObject({
      handle: 't1',
      note: 'waits for schema',
    });
  });

  it('places each thread in its column, a finished one in done', async () => {
    await seedChatAged('done-card', HOUR);
    await db.seedTask('done-card', 'done');
    await seedChatAged('review-card', HOUR);
    await db.seedTask('review-card', 'in_review');
    await seedChatAged('idle-card', HOUR);

    const board = await service.board();

    expect(
      Object.fromEntries(board.cards.map((card) => [card.run.id, card.column])),
    ).toEqual({
      'done-card': 'done',
      'review-card': 'in_review',
      'idle-card': 'idle',
    });
  });

  it("reports a finished thread's newest agent message, never the user's newer one, and nothing for an unfinished thread", async () => {
    await seedChatAged('done-card', HOUR);
    await db.seedItem(
      'done-card',
      2,
      new Date(now - 30 * MINUTE),
      'message',
      { text: 'Cache cleared, PR is up' },
      { role: 'assistant' },
    );
    await db.seedItem(
      'done-card',
      3,
      new Date(now - 10 * MINUTE),
      'message',
      { text: 'thanks' },
      { role: 'user' },
    );
    await db.seedTask('done-card', 'done');
    await seedChatAged('working-card', HOUR);
    await db.seedItem(
      'working-card',
      2,
      new Date(now - 30 * MINUTE),
      'message',
      { text: 'Still on it' },
      { role: 'assistant' },
    );

    const board = await service.board();

    expect(
      Object.fromEntries(board.cards.map((card) => [card.run.id, card.report])),
    ).toEqual({
      'done-card': 'Cache cleared, PR is up',
      'working-card': null,
    });
  });

  it("shows a finished thread's report on its canvas line, never the user's own message, and an unfinished thread's newest message as it is", async () => {
    const items = new ItemDao(db.em);
    const outcomes = new Map([['with-outcome', 'Shipped PR #12']]);
    const runDao = new RunDao(db.em);
    chats.listChats = vi.fn(
      async (scope: 'active', page: { runIds?: string[] } = {}) => {
        const runs = (await runDao.listChats(scope, db.em.fork(), page)).map(
          (run) => wireOf(run, pending),
        );
        const previews = await items.runPreviews(runs.map((run) => run.id));
        return runs.map((run) => ({
          ...run,
          lastMessage: previews.get(run.id)?.lastMessage ?? null,
          outcome: outcomes.has(run.id)
            ? { summary: outcomes.get(run.id) }
            : null,
        }));
      },
    );
    for (const id of ['no-outcome', 'with-outcome', 'working-card']) {
      await seedChatAged(id, HOUR);
      await db.seedItem(
        id,
        2,
        new Date(now - 30 * MINUTE),
        'message',
        { text: 'Cache cleared, PR is up' },
        { role: 'assistant' },
      );
      await db.seedItem(
        id,
        3,
        new Date(now - 10 * MINUTE),
        'message',
        { text: 'thanks' },
        { role: 'user' },
      );
    }
    await db.seedTask('no-outcome', 'done');
    await db.seedTask('with-outcome', 'done');
    await seedChatAged('user-only', HOUR);
    await db.seedTask('user-only', 'done');
    const longReport = `# Rebased on main\n\n- ${'All checks pass. '.repeat(30)}`;
    await seedChatAged('long-report', HOUR);
    await db.seedItem(
      'long-report',
      2,
      new Date(now - 30 * MINUTE),
      'message',
      { text: longReport },
      { role: 'assistant' },
    );
    await db.seedTask('long-report', 'done');

    const board = await service.board();
    const long = board.cards.find((card) => card.run.id === 'long-report');

    expect(long?.report).toBe(longReport.trim());
    // Line breaks stand, so the card can strip the markdown line by line.
    expect(long?.activity).toBe(`${longReport.slice(0, 400)}…`);
    expect(
      Object.fromEntries(
        board.cards
          .filter((card) => card.run.id !== 'long-report')
          .map((card) => [card.run.id, card.activity]),
      ),
    ).toEqual({
      'no-outcome': 'Cache cleared, PR is up',
      'with-outcome': 'Shipped PR #12',
      'working-card': 'thanks',
      'user-only': null,
    });
    expect(
      Object.fromEntries(
        board.cards
          .filter((card) => card.run.id !== 'long-report')
          .map((card) => [card.run.id, [card.report, card.agentReport]]),
      ),
    ).toEqual({
      'no-outcome': ['Cache cleared, PR is up', null],
      'with-outcome': ['Shipped PR #12', 'Cache cleared, PR is up'],
      'working-card': [null, null],
      'user-only': [null, null],
    });
  });

  it("tells a thread's finish exactly as its card does, answered outcome or not", async () => {
    const outcome = (seq: number) => ({
      kind: 'success',
      summary: 'Shipped',
      source: 'recorded',
      seq,
      at: new Date(now - 20 * MINUTE).toISOString(),
      needsYou: 'Pick the date',
    });
    chats.listChats = vi.fn(async () =>
      (await new RunDao(db.em).listChats('active', db.em.fork(), {})).map(
        (run) => ({ ...wireOf(run, pending), outcome: outcome(2) }) as never,
      ),
    );
    await seedChatAged('standing', HOUR);
    await seedChatAged('answered', HOUR);
    await db.seedItem(
      'answered',
      3,
      new Date(now - 10 * MINUTE),
      'message',
      { text: 'Friday' },
      { role: 'user' },
    );
    await db.seedTask('answered', 'in_progress');

    const { runs } = await service.activeThreads();
    const finishes = await service.finishesOf(runs);
    const cards = new Map(
      (await service.board()).cards.map((card) => [card.run.id, card]),
    );

    expect(finishes.map((f) => [f.run.id, f.outcomeOutdated]).sort()).toEqual([
      ['answered', true],
      ['standing', false],
    ]);
    for (const finish of finishes) {
      const card = cards.get(finish.run.id)!;
      expect([finish.column, finish.finishKey, finish.reply === null]).toEqual([
        card.column,
        card.finishKey,
        card.reply === null,
      ]);
    }
  });

  it('says why a failed thread stopped from its newest error, and nothing for one that did not fail or has no error', async () => {
    await seedChatAged('broken', HOUR, { status: 'failed' });
    await db.seedItem('broken', 2, new Date(now - 40 * MINUTE), 'error', {
      message: 'Rate limited.',
    });
    await db.seedItem('broken', 3, new Date(now - 30 * MINUTE), 'error', {
      message: 'Run interrupted — the CLI exited with code 1.',
    });
    await seedChatAged('silent', HOUR, { status: 'failed' });
    await seedChatAged('fine', HOUR);
    await db.seedItem('fine', 2, new Date(now - 30 * MINUTE), 'error', {
      message: 'A turn failed and was retried.',
    });

    const board = await service.board();

    expect(
      Object.fromEntries(
        board.cards.map((card) => [card.run.id, card.failure]),
      ),
    ).toEqual({
      broken: 'Run interrupted — the CLI exited with code 1.',
      silent: null,
      fine: null,
    });
  });

  it('answers each run’s board column, done for a thread whose card is done', async () => {
    await seedChatAged('done-card', HOUR);
    await db.seedTask('done-card', 'done');
    await seedChatAged('review-card', HOUR);
    await db.seedTask('review-card', 'in_review');
    await seedChatAged('loose', HOUR);
    const { runs } = await service.activeThreads();

    const columns = await service.columnsOf(runs);

    expect(Object.fromEntries(columns)).toEqual({
      'done-card': 'done',
      'review-card': 'in_review',
      loose: 'idle',
    });
  });

  it('names the board card each thread works, and none for a thread no card started', async () => {
    await seedChatAged('card-run', HOUR, { taskIdentifier: 'GEN-12' });
    await db.seedTask('card-run', 'in_progress', { title: 'Fix login' });
    await seedChatAged('loose-run', HOUR);

    const board = await service.board();
    const taskOf = Object.fromEntries(
      board.cards.map((card) => [card.run.id, card.task]),
    );

    expect(taskOf['card-run']).toEqual({
      id: expect.any(String),
      identifier: 'GEN-12',
      title: 'Fix login',
      status: 'in_progress',
    });
    expect(taskOf['loose-run']).toBeNull();
  });

  it('counts the starts the manager asked for that still wait on the user, and no one else’s', async () => {
    await db.seedRun('manager', { commandCenter: true });
    await seedChatAged('thread', HOUR);
    const requested = new Date(now - MINUTE);
    await db.seedTask('a', 'backlog', {
      runId: null,
      startRequestedAt: requested,
      startRequestedByRunId: 'manager',
    });
    await db.seedTask('b', 'backlog', {
      runId: null,
      startRequestedAt: requested,
      startRequestedByRunId: 'manager',
      startApprovedAt: requested,
    });
    await db.seedTask('c', 'backlog', {
      runId: null,
      startRequestedAt: requested,
      startRequestedByRunId: 'someone-else',
    });

    expect((await service.board()).pendingStarts).toBe(1);
  });

  it('says what the manager itself waits on, never a question it relays for a thread', async () => {
    await db.seedRun('manager', { commandCenter: true });
    const open = (requestId: string, toolName: string): void =>
      approvals.track({
        runId: 'manager',
        memberId: 'chat',
        requestId,
        toolName,
        input: null,
        question: true,
        origin: 'geniro',
        respond: () => true,
      });

    open('relayed', HOST_THREAD_QUESTION_CARD);
    expect((await service.board()).managerAwaiting).toBeNull();

    open('own', 'ask_user_question');
    expect((await service.board()).managerAwaiting).toBe('question');
  });

  it('hands over the manager’s own chat as a card with the reason once its turn failed, among no threads', async () => {
    await db.seedRun('manager', { commandCenter: true });
    expect((await service.board()).managerFailed).toBeNull();
    const fork = db.em.fork();
    await fork.nativeUpdate(Run, { id: 'manager' }, { status: 'failed' });
    await db.seedItem('manager', 1, new Date(now), 'error', {
      message: 'Rate limited.',
    });

    const board = await service.board(['some-thread']);

    expect(board.cards).toEqual([]);
    expect(board.managerFailed).toMatchObject({
      run: { id: 'manager' },
      failure: 'Rate limited.',
      finishKey: expect.any(String),
    });
    expect(await service.threadOrManager('manager')).toMatchObject({
      id: 'manager',
      status: 'failed',
    });
  });

  it('counts a cardless start the manager asked for that still waits on the user, and no one else’s', async () => {
    await db.seedRun('manager', { commandCenter: true });
    const requests = new CommandCenterThreadStartDao(db.em);
    const cardless = {
      projectId: 'project-1',
      title: 'Billing cache',
      brief: 'Clear the cache',
      agentKind: null,
      agentId: null,
      teamSlug: null,
      note: null,
      watch: false,
      requestedAt: new Date(now - MINUTE),
    };
    await requests.create({
      ...cardless,
      managerRunId: 'manager',
      approvedAt: null,
    });
    await requests.create({
      ...cardless,
      managerRunId: 'manager',
      approvedAt: new Date(now - MINUTE),
    });
    await requests.create({
      ...cardless,
      managerRunId: 'someone-else',
      approvedAt: null,
    });

    expect((await service.board()).pendingStarts).toBe(1);
  });

  describe('finishKey', () => {
    function finishedRun(
      id: string,
      lastActivityAt: string,
      outcome: unknown = null,
    ): RunWire {
      return {
        id,
        status: 'completed',
        title: id,
        awaiting: null,
        outcome,
        goals: [],
        pullRequests: [],
        lastMessage: null,
        lastActivityAt,
        createdAt: new Date(now - HOUR).toISOString(),
        taskIdentifier: null,
      } as unknown as RunWire;
    }

    function outcomeOf(seq: number, summary: string): unknown {
      return { source: 'outcome', seq, kind: 'done', summary };
    }

    const MOVED_AT = '2026-11-27T10:00:00.000Z';

    it('is null while the thread is not done', async () => {
      const [card] = await service.cardsOf(
        null,
        [{ ...finishedRun('working', MOVED_AT), status: 'running' }],
        now,
      );

      expect(card?.column).not.toBe('done');
      expect(card?.finishKey).toBeNull();
    });

    it('is set while the thread is done, and the same across two board reads of one finish', async () => {
      await db.seedTask('finished', 'done');
      const run = finishedRun('finished', MOVED_AT, outcomeOf(1, 'Shipped'));

      const [first] = await service.cardsOf(null, [run], now);
      const [second] = await service.cardsOf(null, [run], now);

      expect(first?.column).toBe('done');
      expect(first?.finishKey).toMatch(/^[0-9a-f]{16}$/);
      expect(second?.finishKey).toBe(first?.finishKey);
    });

    it('changes when the thread finishes again with a new outcome', async () => {
      await db.seedTask('finished', 'done');
      const [once] = await service.cardsOf(
        null,
        [finishedRun('finished', MOVED_AT, outcomeOf(1, 'Shipped'))],
        now,
      );
      const [again] = await service.cardsOf(
        null,
        [finishedRun('finished', MOVED_AT, outcomeOf(2, 'Shipped again'))],
        now,
      );

      expect(again?.finishKey).not.toBe(once?.finishKey);
    });

    it("carries the user's reply written after the outcome, and names a new finish by it", async () => {
      await db.seedTask('finished', 'done');
      const run = finishedRun('finished', MOVED_AT, outcomeOf(3, 'Restored'));
      const [before] = await service.cardsOf(null, [run], now);
      await db.seedItem(
        'finished',
        2,
        new Date('2026-11-27T09:00:00.000Z'),
        'message',
        { text: 'restore the artifact' },
        { role: 'user' },
      );
      const [briefOnly] = await service.cardsOf(null, [run], now);
      await db.seedItem(
        'finished',
        7,
        new Date('2026-11-27T10:05:00.000Z'),
        'message',
        { text: 'Add the comment for Sagar\nand mention him' },
        { role: 'user' },
      );
      const [answered] = await service.cardsOf(null, [run], now);

      expect(before?.reply).toBeNull();
      expect(briefOnly?.reply).toBeNull();
      expect(briefOnly?.finishKey).toBe(before?.finishKey);
      expect(answered?.reply).toEqual({
        at: '2026-11-27T10:05:00.000Z',
        text: 'Add the comment for Sagar\nand mention him',
      });
      expect(answered?.finishKey).not.toBe(before?.finishKey);
    });

    it("marks the outcome outdated once a later turn of the thread's own ended, never for a callee's turn or the outcome's own turn, and names a new finish by it", async () => {
      await db.seedRun('finished');
      await db.seedTask('finished', 'done');
      const run = finishedRun('finished', MOVED_AT, {
        ...(outcomeOf(3, 'Waiting on review') as object),
        needsYou: 'Add the ship label once it is approved.',
      });
      await db.seedItem(
        'finished',
        4,
        new Date('2026-11-27T10:00:00.000Z'),
        'turn_complete',
        {},
      );
      await db.seedItem(
        'finished',
        6,
        new Date('2026-11-27T10:10:00.000Z'),
        'turn_complete',
        { callId: 'call-1' },
      );
      const [ownTurn] = await service.cardsOf(null, [run], now);
      await db.seedItem(
        'finished',
        8,
        new Date('2026-11-27T10:20:00.000Z'),
        'message',
        { text: 'Merged and cleaned up.' },
        { role: 'assistant' },
      );
      await db.seedItem(
        'finished',
        9,
        new Date('2026-11-27T10:21:00.000Z'),
        'turn_complete',
        {},
      );
      const [later] = await service.cardsOf(null, [run], now);

      expect(ownTurn?.outcomeOutdated).toBe(false);
      expect(ownTurn?.report).toBe('Waiting on review');
      expect(later?.outcomeOutdated).toBe(true);
      expect(later?.reply).toBeNull();
      expect(later?.report).toBe('Merged and cleaned up.');
      expect(later?.finishKey).not.toBe(ownTurn?.finishKey);
    });
  });

  describe('the answer a finished card shows', () => {
    const ANSWER = 'The cache is cleared: 4 keys were stale.';

    function done(outcome: Record<string, unknown> | null = null): RunWire {
      return {
        id: 'finished',
        status: 'completed',
        title: 'finished',
        awaiting: null,
        outcome,
        goals: [],
        pullRequests: [],
        lastMessage: null,
        lastActivityAt: new Date(now - MINUTE).toISOString(),
        createdAt: new Date(now - HOUR).toISOString(),
        taskIdentifier: null,
      } as unknown as RunWire;
    }

    const at = new Date('2026-11-27T10:00:00.000Z');
    const say = (seq: number, text: string) =>
      db.seedItem(
        'finished',
        seq,
        at,
        'message',
        { text },
        { role: 'assistant' },
      );
    const row = (
      seq: number,
      kind: 'turn_complete' | 'system' | 'tool_call' | 'answer_mark',
      payload: unknown = {},
    ) => db.seedItem('finished', seq, at, kind, payload);
    const mark = (seq: number) =>
      row(seq, 'answer_mark', { message: 'previous', nodeId: 'agent' });
    const card = async (run: RunWire) =>
      (await service.cardsOf(null, [run], now))[0]!;

    beforeEach(async () => {
      await db.seedRun('finished');
      await db.seedTask('finished', 'done');
    });

    it('is the marked message, whole, over the recorded outcome', async () => {
      const long = `${ANSWER}\n${'| [a](https://example.test) | ok |\n'.repeat(200)}`;
      await say(1, long);
      await mark(2);

      expect(
        await card(done({ source: 'outcome', seq: 3, summary: 'Done.' })),
      ).toMatchObject({
        report: long.trim(),
        answered: true,
        agentReport: null,
        later: null,
      });
    });

    it('cuts the user’s reply under the card at 2000 characters', async () => {
      await say(1, 'a'.repeat(25_000));
      await mark(2);
      await row(3, 'tool_call', { name: 'Bash' });
      await say(4, 'b'.repeat(5_000));
      await db.seedItem(
        'finished',
        6,
        new Date('2026-11-27T11:00:00.000Z'),
        'message',
        { text: 'c'.repeat(5_000) },
        { role: 'user' },
      );
      const [answered] = await service.cardsOf(
        null,
        [done({ source: 'outcome', seq: 5, summary: 'Done.' })],
        now,
      );

      expect(answered!.reply?.text).toHaveLength(2_000);
    });

    it('cuts a long answer at 20000 characters and the line under it at 2000', async () => {
      await say(1, 'a'.repeat(25_000));
      await mark(2);
      await row(3, 'tool_call', { name: 'Bash' });
      await say(4, 'b'.repeat(5_000));

      const shown = await card(done());

      expect(shown.report).toHaveLength(20_000);
      expect(shown.later).toHaveLength(2_000);
    });

    it('keeps the answer and names real work done after it on a second line', async () => {
      await say(1, ANSWER);
      await mark(2);
      await row(3, 'tool_call', { name: 'Bash' });
      await say(4, 'Pushed the branch too.');

      expect(await card(done())).toMatchObject({
        report: ANSWER,
        answered: true,
        later: 'Pushed the branch too.',
      });
    });

    describe('on the tile of a thread with no recorded outcome', () => {
      const LINE = 'The background ping finished with exit code 0.';
      const idle = (over: Partial<RunWire> = {}) => ({
        ...done(),
        id: 'idle',
        lastMessage: LINE,
        ...over,
      });
      const tile = (
        seq: number,
        kind: Parameters<Db['seedItem']>[3],
        payload: unknown,
        role?: 'user' | 'assistant',
      ) =>
        db.seedItem(
          'idle',
          seq,
          at,
          kind,
          payload,
          role === undefined ? {} : { role },
        );

      beforeEach(async () => {
        await db.seedRun('idle');
        await tile(1, 'message', { text: 'which port?' }, 'user');
        await tile(2, 'answer_mark', { message: 'final', nodeId: 'agent' });
        await tile(3, 'message', { text: ANSWER }, 'assistant');
        await tile(4, 'turn_complete', {});
        await tile(5, 'shell_info', { id: 't1', workId: 'b1' });
        await tile(6, 'message', { text: LINE }, 'assistant');
        await tile(7, 'turn_complete', {});
      });

      it.each([
        ['idle', {}],
        ['in_review', { pullRequests: [{ opened: true }] }],
      ] as const)(
        'keeps the marked answer past a background command’s end, in %s, and names no finish',
        async (column, over) => {
          expect(await card(idle(over as never))).toMatchObject({
            column,
            activity: ANSWER,
            report: null,
            finishKey: null,
          });
        },
      );

      it('is the newest message while the thread works', async () => {
        expect((await card(idle({ status: 'running' }))).activity).toBe(LINE);
      });

      it('is the news that came after the answer', async () => {
        await tile(8, 'system', { wake: [{ member: 'builder' }] });
        await tile(
          9,
          'message',
          { text: 'The port moved to 9411.' },
          'assistant',
        );
        await tile(10, 'turn_complete', {});

        expect((await card(idle())).activity).toBe('The port moved to 9411.');
      });

      it('is the newest message again once the user wrote', async () => {
        await tile(8, 'message', { text: 'and the api?' }, 'user');

        expect(
          (await card(idle({ lastMessage: 'and the api?' }))).activity,
        ).toBe('and the api?');
      });
    });

    it('is the recorded outcome, with the agent’s own message beside it, while nothing is marked', async () => {
      await say(1, ANSWER);

      expect(
        await card(
          done({ source: 'outcome', seq: 2, summary: 'Cache cleared.' }),
        ),
      ).toMatchObject({
        report: 'Cache cleared.',
        agentReport: ANSWER,
        answered: false,
        later: null,
      });
    });

    it('keeps the outcome current, its decision and its finish key through a turn that only closed a stage', async () => {
      const run = done({
        source: 'outcome',
        seq: 3,
        summary: 'Waiting on review.',
        needsYou: 'Add the ship label.',
      });
      await say(1, ANSWER);
      await row(4, 'turn_complete');
      const before = await card(run);
      await row(5, 'system', { message: STAGE_REMINDER_ROW });
      await row(6, 'tool_call', { name: 'mcp__geniro__move_stage' });
      await say(7, 'Stage closed.');
      await row(8, 'turn_complete');

      const after = await card(run);

      expect(after.outcomeOutdated).toBe(false);
      expect(after.report).toBe(before.report);
      expect(after.agentReport).toBe(ANSWER);
      expect(after.finishKey).toBe(before.finishKey);
      expect((after.run.outcome as { needsYou: string }).needsYou).toBe(
        'Add the ship label.',
      );
    });

    it('is not outdated by the second turn end a team run writes for the same turn', async () => {
      const run = done({ source: 'outcome', seq: 2, summary: 'Shipped.' });
      await say(1, ANSWER);
      await row(3, 'turn_complete');
      await row(4, 'turn_complete', { stopReason: 'team_completed' });

      expect((await card(run)).outcomeOutdated).toBe(false);
    });
  });

  it('answers no manager and no pending starts while there is no manager chat', async () => {
    await seedChatAged('thread', HOUR);

    const board = await service.board();

    expect(board.manager).toBeNull();
    expect(board.pendingStarts).toBe(0);
  });
});

describe('CommandCenterService.ownedManagerRunId', () => {
  let db: Db;

  beforeEach(async () => {
    db = await commandCenterDb();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  function boardOwnedBy(profileId: string): CommandCenterService {
    const runDao = new RunDao(db.em);
    return new CommandCenterService(
      db.em,
      runDao,
      new ItemDao(db.em),
      new ThreadAnswerService(db.em, new ItemDao(db.em)),
      {} as ChatService,
      {} as TeamExecutorService,
      {} as ThreadInboxService,
      new TaskDao(db.em),
      new CommandCenterRosterDao(db.em),
      new CommandCenterThreadStartDao(db.em),
      profileOwning(profileId, runDao),
    );
  }

  it("answers the manager chat this profile stamped, and null for one another profile's stamp names", async () => {
    await db.seedRun('manager', { commandCenter: true, profileId: 'own' });
    const board = boardOwnedBy('own');

    expect(await board.managerRunId()).toBe('manager');
    expect(await board.ownedManagerRunId()).toBe('manager');
    expect(await boardOwnedBy('another').ownedManagerRunId()).toBeNull();
    expect(await boardOwnedBy('another').managerRunId()).toBe('manager');
  });

  it('answers null while there is no manager chat', async () => {
    expect(await boardOwnedBy('own').ownedManagerRunId()).toBeNull();
  });
});

describe('a Dismiss of the card the board serves', () => {
  const at = '2026-12-23T12:00:00.000Z';
  const recorded = {
    kind: 'success',
    summary: 'Built.',
    source: 'recorded',
    seq: 5,
    at,
    needsYou: 'Merge it',
    action: null,
    mainPage: null,
    divergesFromGoals: false,
  };

  it.each([
    [
      'a flag',
      { flag: { message: 'Look', seq: 3, at, memberId: null, action: null } },
      [],
    ],
    ['a recorded outcome', { outcome: recorded }, []],
    ['an outcome a later reply closed', { outcome: recorded }, [9]],
    [
      'an outcome whose merge happened',
      { outcome: { ...recorded, mergedAt: at } },
      [],
    ],
    [
      'an outcome the goals derived',
      {
        outcome: { ...recorded, source: 'goals', seq: null },
        goals: [{ id: 'g1', status: 'done' }],
      },
      [],
    ],
    ['a failure', { status: 'failed' }, []],
  ])('is taken by its finishKey for %s', async (_what, extra, replies) => {
    const db = await commandCenterDb();
    await db.seedRun('thread');
    for (const seq of replies) {
      await db.seedItem(
        'thread',
        seq,
        new Date(at),
        'message',
        { text: 'ok' },
        { role: 'user' },
      );
    }
    const listed = async (): Promise<RunWire[]> => [
      {
        id: 'thread',
        status: 'completed',
        awaiting: null,
        flag: null,
        outcome: null,
        goals: [],
        pullRequests: [],
        lastMessage: null,
        lastActivityAt: null,
        attentionAt: at,
        createdAt: at,
        ...extra,
      } as unknown as RunWire,
    ];
    const itemDao = new ItemDao(db.em);
    const answers = new ThreadAnswerService(db.em, itemDao);
    const runDao = new RunDao(db.em);
    const board = new CommandCenterService(
      db.em,
      runDao,
      itemDao,
      answers,
      {
        listChats: listed,
        findCommandCenterChat: async () => null,
      } as unknown as ChatService,
      { listRuns: async () => [] } as unknown as TeamExecutorService,
      new ThreadInboxService(
        db.em,
        new ThreadMessageDao(db.em),
        runDao,
        new AgentEventBus(),
        { oweKeyNote: () => true, readTextThrough: () => undefined } as never,
        { warn: async () => undefined } as never,
      ),
      new TaskDao(db.em),
      new CommandCenterRosterDao(db.em),
      new CommandCenterThreadStartDao(db.em),
    );
    const dismissals = new CommandCenterDoneDismissalDao(db.em);
    const notices = new CommandCenterNoticesService(
      {} as never,
      board,
      {} as never,
      dismissals,
      itemDao,
      answers,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { publishChanged: vi.fn() } as never,
      {} as never,
    );
    const [card] = (await board.board(['thread'])).cards;
    expect(card!.outcomeOutdated).toBe(
      replies.length > 0 || _what === 'an outcome whose merge happened',
    );

    await notices.dismissDone('thread', null, card!.finishKey!);

    expect((await dismissals.list(null)).map((row) => row.finishKey)).toEqual([
      card!.finishKey,
    ]);
    await db.orm.close(true);
  });
});
