import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ItemWire, RunWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ThreadMessageDao } from '../../agents/dao/thread-message.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ChatService } from '../../agents/services/chat.service';
import type { ChatArtifactsService } from '../../agents/services/chat-artifacts.service';
import { GoalWritersBroker } from '../../agents/services/goal-writers.broker';
import type { PullRequestCaptureService } from '../../agents/services/pull-request-capture.service';
import { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { RunOutcomeHistoryService } from '../../agents/services/run-outcome-history.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import {
  readThreadOutcome,
  threadOutcomeOf,
} from '../../agents/utils/run-goals';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import { CommandCenterService } from './command-center.service';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

describe('an outcome recorded again after the user answered', () => {
  let db: Db;
  let seq: number;
  let broker: RunOutcomeBroker;
  let board: CommandCenterService;

  const DECIDE = {
    kind: 'partial' as const,
    summary: 'Ready, waiting on the merge.',
    needsYou: 'Decide whether to merge.',
    mainPage: null,
  };

  beforeEach(async () => {
    db = await commandCenterDb();
    seq = 0;
    const runDao = new RunDao(db.em);
    const itemDao = new ItemDao(db.em);
    const bus = new AgentEventBus();
    broker = new RunOutcomeBroker(
      db.em,
      runDao,
      new RunOutcomeHistoryService(db.em, itemDao, {
        all: () => new Map(),
      } as unknown as AgentAdapterRegistry),
      {} as PullRequestCaptureService,
      bus,
      {} as ChatArtifactsService,
      new GoalWritersBroker(),
    );
    broker.register('thread', 'agent', {
      persistItem: async (_member, kind, role, payload) => {
        const at = new Date();
        await db.seedItem('thread', ++seq, at, kind, payload, { role });
        return { seq, createdAt: at.toISOString() } as ItemWire;
      },
      recorder: () => ({
        memberId: 'agent',
        conversationId: null,
        callId: null,
      }),
    });
    const listChats = async (): Promise<RunWire[]> =>
      (await runDao.listChats('active', db.em.fork())).map(
        (run) =>
          ({
            id: run.id,
            status: run.status,
            title: run.title,
            awaiting: null,
            outcome: threadOutcomeOf(readThreadOutcome(run.threadOutcome), []),
            pullRequests: [],
            lastMessage: null,
            lastActivityAt: null,
            createdAt: run.createdAt.toISOString(),
            taskIdentifier: null,
          }) as unknown as RunWire,
      );
    board = new CommandCenterService(
      db.em,
      runDao,
      itemDao,
      new ThreadAnswerService(db.em, itemDao),
      {
        listChats,
        findCommandCenterChat: async () => null,
      } as unknown as ChatService,
      { listRuns: async () => [] } as unknown as TeamExecutorService,
      new ThreadInboxService(
        db.em,
        new ThreadMessageDao(db.em),
        runDao,
        bus,
        { oweKeyNote: () => true, readTextThrough: () => undefined } as never,
        { warn: async () => undefined } as never,
      ),
      new TaskDao(db.em),
      new CommandCenterRosterDao(db.em),
      new CommandCenterThreadStartDao(db.em),
    );
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  const userSays = (text: string) =>
    db.seedItem(
      'thread',
      ++seq,
      new Date(),
      'message',
      { text },
      {
        role: 'user',
      },
    );

  const cardOfThread = async () =>
    (await board.board()).cards.find((card) => card.run.id === 'thread');

  it('asks for the decision again', async () => {
    await db.seedRun('thread');
    await userSays('do it');
    await broker.recordThread('thread', 'agent', 'agent', DECIDE);
    await userSays('not yet, check the tests first');

    expect((await cardOfThread())?.outcomeOutdated).toBe(true);

    await broker.recordThread('thread', 'agent', 'agent', DECIDE);

    expect((await cardOfThread())?.outcomeOutdated).toBe(false);
    expect((await cardOfThread())?.run.outcome?.needsYou).toBe(
      'Decide whether to merge.',
    );
  });

  it('asks no more once the user answers a question in the same turn, until it is recorded again', async () => {
    const card = { id: 'card', questions: [{ question: 'Merge it?' }] };
    await db.seedRun('thread');
    await userSays('do it');
    await broker.recordThread('thread', 'agent', 'agent', DECIDE);
    await db.seedItem('thread', ++seq, new Date(), 'approval_request', card);

    expect((await cardOfThread())?.outcomeOutdated).toBe(false);

    await db.seedItem('thread', ++seq, new Date(), 'approval_verdict', {
      id: 'card',
      allow: true,
      answer: 'Yes',
    });

    expect((await cardOfThread())?.outcomeOutdated).toBe(true);

    await broker.recordThread('thread', 'agent', 'agent', DECIDE);

    expect((await cardOfThread())?.outcomeOutdated).toBe(false);
  });
});
