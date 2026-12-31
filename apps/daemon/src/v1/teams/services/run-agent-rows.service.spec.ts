import type { MikroORM } from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { openDatabase } from '../../../__tests__/profile-database';
import {
  type RunCallState,
  type RunStatusEvent,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { UsersWordsService } from '../../agents/services/users-words.service';
import type { PendingAgentCall } from '../../agents/utils/chat-team';
import { wireAgentRows } from '../../agents/utils/run-agent-rows';
import { chatTeamIdOf } from '../../agents/utils/run-kind';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../__tests__/team-builders';
import { RunAgentRowsService } from './run-agent-rows.service';

const RUN = 'c1';
const at = (second: number) => new Date(second * 1_000).toISOString();

const pending = (launchId: string): PendingAgentCall => ({
  callId: 'call-1',
  launchId,
  agentId: null,
  name: launchId,
  title: `Do ${launchId}`,
  message: 'x',
  mode: 'async',
});

function call(callId: string, over: Partial<RunCallState> = {}): RunCallState {
  return {
    callId,
    callerMemberId: SINGLE_AGENT_NODE,
    calleeMemberId: 'rules',
    title: `Title ${callId}`,
    brief: null,
    mode: 'async',
    thread: null,
    callerConversationId: null,
    startSeq: 1,
    startedAt: at(20),
    endedAt: null,
    status: 'running',
    launchId: null,
    line: null,
    queued: false,
    member: null,
    activity: null,
    ...over,
  };
}
const over = (
  callId: string,
  second: number,
  more: Partial<RunCallState> = {},
) =>
  call(callId, {
    status: 'completed',
    endedAt: at(second),
    line: 'All green',
    ...more,
  });

describe('RunAgentRowsService', () => {
  let orm: MikroORM;
  let runDao: RunDao;
  let bus: AgentEventBus;
  let service: RunAgentRowsService;
  let calls: RunCallState[];
  let announced: RunStatusEvent[];

  beforeAll(async () => {
    orm = await openDatabase(':memory:', true);
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    const em = orm.em.fork();
    runDao = new RunDao(em);
    const itemDao = new ItemDao(em);
    bus = new AgentEventBus();
    calls = [];
    announced = [];
    bus.allStatuses().subscribe((event) => announced.push(event));
    service = new RunAgentRowsService(
      orm.em,
      runDao,
      itemDao,
      { callsOf: async () => calls } as never,
      new UsersWordsService(orm.em, itemDao),
      bus,
      { ownedOf: async (runs: unknown) => runs } as never,
    );
  });

  async function chat(more: Partial<Run> = {}): Promise<void> {
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Run(), {
        id: RUN,
        status: 'completed',
        teamId: chatTeamIdOf(RUN),
        teamOrigin: 'chat',
        teamSnapshot: JSON.stringify(
          teamOf([
            member(SINGLE_AGENT_NODE),
            member('rules', { name: 'Tax rules' }),
          ]),
        ),
        ...more,
      }),
    );
    await em.flush();
  }

  async function types(second: number, more: Record<string, unknown> = {}) {
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Item(), {
        id: `item-${second}`,
        runId: RUN,
        seq: second,
        kind: 'message',
        role: 'user',
        memberId: null,
        payload: JSON.stringify({ text: 'go', typedAt: at(second), ...more }),
        createdAt: new Date(second * 1_000),
      }),
    );
    await em.flush();
  }

  const set = (fields: Partial<Run>) =>
    runDao.updateWithoutActivity(RUN, fields, orm.em.fork());
  const rows = async () =>
    wireAgentRows((await runDao.getById(RUN, orm.em.fork()))!.agentRows);
  const shown = async () =>
    (await rows()).map(({ id, status, line }) => [id, status, line]);

  it('shows an agent from its accepted start to its result as one row, telling every client', async () => {
    await chat();
    await types(10);
    await set({
      pendingAgentCalls: JSON.stringify([
        {
          ...pending('launch-1'),
          hold: { kind: 'commands', count: 1 },
        },
      ]),
    });
    await service.refresh(RUN);
    expect(await rows()).toMatchObject([
      {
        id: 'launch-1',
        launchId: 'launch-1',
        status: 'pending',
        hold: { kind: 'commands' },
      },
    ]);

    await set({ pendingAgentCalls: null });
    calls = [call('call-1', { launchId: 'launch-1' })];
    await service.refresh(RUN);
    expect(await rows()).toMatchObject([
      { id: 'launch-1', launchId: null, callId: 'call-1', name: 'Tax rules' },
    ]);

    calls = [over('call-1', 30, { launchId: 'launch-1' })];
    await service.refresh(RUN);
    expect(await shown()).toEqual([['launch-1', 'completed', 'All green']]);
    expect(
      announced.map(({ agentRows }) => agentRows?.map(({ status }) => status)),
    ).toEqual([['pending'], ['running'], ['completed']]);
  });

  it('takes the finished ones away with the user’s next typed message and keeps those at work', async () => {
    await chat();
    await types(10);
    calls = [over('call-1', 30), call('call-2')];
    await service.refresh(RUN);
    expect(await rows()).toHaveLength(2);

    await types(40, { typedAt: undefined, byGeniro: true });
    await service.refresh(RUN);
    expect(await rows()).toHaveLength(2);

    await types(50);
    await service.refresh(RUN);
    expect(await shown()).toEqual([['call-2', 'running', null]]);
  });

  it('keeps a start that never began, with why, until the user writes', async () => {
    await chat({ teamId: null, teamOrigin: null, teamSnapshot: null });
    await types(10);

    await service.ended(RUN, pending('launch-1'), 'failed', 'codex is gone');
    await service.refresh(RUN);
    expect(await shown()).toEqual([['launch-1', 'failed', 'codex is gone']]);

    await types(Date.now() / 1_000 + 60);
    await service.refresh(RUN);
    expect(await rows()).toEqual([]);
  });

  it('joins a conversation’s later calls into its row, and leaves out calls agents make themselves', async () => {
    await chat();
    await types(10);
    calls = [
      over('call-1', 30),
      call('call-2', { thread: 'call-1' }),
      call('call-3', {
        callerMemberId: 'rules',
        callerConversationId: 'call-1',
      }),
    ];

    await service.refresh(RUN);

    expect(await rows()).toMatchObject([
      { id: 'call-1', callId: 'call-2', status: 'running' },
    ]);
  });

  it('says whom an agent waits for: the user’s answer or approval', async () => {
    await chat();
    calls = [
      call('call-1', {
        activity: {
          state: 'waiting',
          since: at(20),
          doing: null,
          waitsFor: [
            {
              kind: 'user-question',
              what: 'Which rate?',
              callId: null,
              count: null,
              since: null,
            },
          ],
          lastOutputAt: null,
        },
      }),
    ];

    await service.refresh(RUN);

    expect(await rows()).toMatchObject([{ awaiting: 'answer' }]);
  });

  it.each([
    ['an archived chat', { archivedAt: new Date() }],
    ['a saved team’s run', { teamId: 'crew', teamOrigin: null }],
    ['the manager', { commandCenter: true }],
  ])('shows none under %s', async (_name, more) => {
    await chat(more);
    calls = [call('call-1')];

    await service.refresh(RUN);

    expect(await rows()).toEqual([]);
  });

  it('reads the rows again after a restart, so nothing stays at work that is not', async () => {
    await chat();
    await types(10);
    calls = [call('call-1')];
    await service.refresh(RUN);
    calls = [
      over('call-1', 30, { status: 'failed', line: 'The daemon stopped' }),
    ];

    await service.restore();

    expect(await shown()).toEqual([['call-1', 'failed', 'The daemon stopped']]);
  });

  it('follows a chat’s calls by itself once it made one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await chat();
      service.onModuleInit();
      calls = [call('call-1')];
      bus.publish({
        runId: RUN,
        item: { kind: 'call_started', role: null } as never,
      });
      await vi.advanceTimersByTimeAsync(1_000);

      await vi.waitFor(async () => expect(await rows()).toHaveLength(1));
    } finally {
      vi.useRealTimers();
    }
  });
});
