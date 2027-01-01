import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MikroORM } from '@mikro-orm/sqlite';
import { ConflictException } from '@packages/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { stringify } from 'yaml';

import { openDatabase } from '../../../__tests__/profile-database';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatGrants } from '../../agents/services/chat-grants';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  readJoinedAgents,
  readPendingCalls,
  type RunJoinedAgent,
} from '../../agents/utils/chat-team';
import { chatTeamIdOf } from '../../agents/utils/run-kind';
import { noHomeAsks } from '../../machines/__tests__/no-machine-acts';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../__tests__/team-builders';
import { CALLS_PER_MESSAGE, type Team } from '../teams.types';
import { AgentCallsService, type StartOrder } from './agent-calls.service';
import { CallableAgents } from './callable-agents.service';

const PROFILE = 'profile-1';

describe('AgentCallsService', () => {
  let orm: MikroORM;
  let dir: string;
  let runDao: RunDao;
  let itemDao: ItemDao;
  let library: AgentLibraryStore;
  let callable: CallableAgents;
  let service: AgentCallsService;
  let claims: Set<string>;
  let turnEnds: Map<string, () => unknown>;
  let teams: Map<string, Team>;
  let departed: Map<string, string[]>;
  let seq: number;

  const chats = {
    claimTurn: vi.fn(),
    releaseTurn: vi.fn(),
    promotionBlockers: vi.fn(),
    atNextTurnEnd: vi.fn(),
    announceRun: vi.fn(),
    releaseForTeam: vi.fn(),
    sendMessage: vi.fn(),
    whenTurnEnds: vi.fn(),
    onStopped: vi.fn(),
  };
  const executor = {
    assertRunnable: vi.fn(),
    promoteChat: vi.fn(),
    openCallPass: vi.fn(),
    changeRunTeam: vi.fn(),
    writeRunNote: vi.fn(),
    wakeConversation: vi.fn(),
    ownRunner: vi.fn(),
    isInPass: vi.fn(),
    isOpeningPass: vi.fn(),
    onStopped: vi.fn(),
  };
  const broker = {
    callAgent: vi.fn(),
    hasRun: vi.fn(),
    listCallees: vi.fn(),
  };
  const proposals = { proposeRunTeam: vi.fn() };
  const chatTeams = { grantRemark: vi.fn() };
  const rows = { refresh: vi.fn(), ended: vi.fn() };
  let grants: ChatGrants;
  /** Why the lead's CLI asks nothing for a tool of Geniro's called by itself. */
  let ungated: string | null;

  beforeAll(async () => {
    orm = await openDatabase(':memory:', true);
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.resetAllMocks();
    ungated = null;
    await orm.schema.clear();
    dir = mkdtempSync(join(tmpdir(), 'geniro-agent-calls-'));
    claims = new Set();
    turnEnds = new Map();
    teams = new Map();
    departed = new Map();
    seq = 0;
    const em = orm.em.fork();
    runDao = new RunDao(em);
    itemDao = new ItemDao(em);
    library = new AgentLibraryStore({ agentsDir: join(dir, 'agents') });

    chats.claimTurn.mockImplementation((id: string) => {
      if (claims.has(id)) {
        return false;
      }
      claims.add(id);
      return true;
    });
    chats.releaseTurn.mockImplementation((id: string) => {
      claims.delete(id);
    });
    chats.promotionBlockers.mockResolvedValue([]);
    chats.atNextTurnEnd.mockImplementation(
      (id: string, action: () => unknown) => {
        turnEnds.set(id, action);
      },
    );
    chats.sendMessage.mockResolvedValue(undefined);
    chats.whenTurnEnds.mockImplementation(
      (_id: string, action: () => unknown) => void action(),
    );
    executor.isInPass.mockReturnValue(false);
    executor.isOpeningPass.mockReturnValue(false);
    executor.assertRunnable.mockResolvedValue(undefined);
    executor.promoteChat.mockImplementation(
      async (id: string, team: Team, joined: RunJoinedAgent[]) => {
        teams.set(id, team);
        await runDao.updateWithoutActivity(
          id,
          {
            teamId: chatTeamIdOf(id),
            teamOrigin: 'chat',
            teamJoined: JSON.stringify(joined),
            teamSnapshot: JSON.stringify(team),
          },
          orm.em.fork(),
        );
        return true;
      },
    );
    executor.openCallPass.mockImplementation(
      async (_id: string, call: () => void) => {
        call();
      },
    );
    executor.writeRunNote.mockResolvedValue(undefined);
    executor.changeRunTeam.mockImplementation(
      async (
        id: string,
        next: Team,
        _hash: string,
        removed: string[],
        joining: RunJoinedAgent[] = [],
      ) => {
        teams.set(id, next);
        departed.set(id, removed);
        const run = (await runDao.getById(id, orm.em.fork()))!;
        const joined = readJoinedAgents(run.teamJoined);
        await runDao.updateWithoutActivity(
          id,
          {
            teamJoined: JSON.stringify([
              ...joined.filter(
                (one) => !joining.some((two) => two.agentId === one.agentId),
              ),
              ...joining,
            ]),
            teamDeparted: JSON.stringify(
              removed.map((memberId) => ({ memberId, leftAt: 'now' })),
            ),
          },
          orm.em.fork(),
        );
        return { status: 'applied' };
      },
    );
    executor.wakeConversation.mockReturnValue('woken');
    executor.ownRunner.mockImplementation(
      async (_id: string, node: unknown) => node,
    );
    broker.callAgent.mockResolvedValue({ status: 'pending', call_id: 'c' });
    broker.hasRun.mockReturnValue(false);
    broker.listCallees.mockImplementation((id: string, caller: string) =>
      (teams.get(id)?.members ?? []).filter(
        (one) => one.id !== caller && !departed.get(id)?.includes(one.id),
      ),
    );
    proposals.proposeRunTeam.mockResolvedValue({ status: 'shown' });

    const acts = new MachineActs(new MachineRuns());
    grants = new ChatGrants();
    callable = new CallableAgents(
      orm.em,
      runDao,
      new ProjectDao(em),
      library,
      noHomeAsks(),
    );
    service = new AgentCallsService(
      orm.em,
      runDao,
      itemDao,
      callable,
      { runTeamFormOf: () => 'start' } as never,
      chats as never,
      executor as never,
      { teamOf: async (run: Run) => teams.get(run.id)! } as never,
      { missingClis: async () => [] } as never,
      broker as never,
      proposals as never,
      { get: async () => ({ uses: {} }) } as never,
      {
        for: () => ({
          getConfig: () => ({
            identity: { shortName: 'Claude' },
            hostToolCallUngatedReason: ungated,
          }),
        }),
      } as never,
      { ownId: async () => PROFILE } as never,
      acts,
      chatTeams as never,
      rows as never,
      new UsersWordsService(orm.em, itemDao),
      grants,
      new ProjectDao(em),
    );
    service.onModuleInit();
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  function agent(id: string, definition: Record<string, unknown> = {}): void {
    writeFileSync(
      join(dir, 'agents', `${id}.agent.yaml`),
      stringify({ name: id, agent: 'claude', approval: 'auto', ...definition }),
    );
  }

  async function agents(...ids: string[]): Promise<void> {
    await library.list();
    mkdirSync(join(dir, 'agents'), { recursive: true });
    ids.forEach((id) => agent(id));
  }

  async function addRun(
    id: string,
    over: Partial<Run> = {},
    team?: Team,
  ): Promise<void> {
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Run(), {
        id,
        status: 'completed',
        title: id,
        agentKind: 'claude',
        approval: 'auto',
        profileId: PROFILE,
        ...over,
      }),
    );
    await em.flush();
    if (team !== undefined) {
      teams.set(id, team);
    }
  }

  async function row(
    runId: string,
    kind: string,
    payload: unknown,
    role: string | null = null,
  ): Promise<number> {
    seq += 1;
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Item(), {
        id: `item-${seq}`,
        runId,
        seq,
        kind,
        role,
        memberId: null,
        payload: JSON.stringify(payload),
        createdAt: new Date(),
      }),
    );
    await em.flush();
    return seq;
  }

  const userSays = (runId: string) =>
    row(runId, 'message', { text: 'go' }, 'user');

  async function callsMade(runId: string, count: number): Promise<void> {
    for (let at = 0; at < count; at += 1) {
      await row(runId, 'call_started', { title: `made ${at}` });
    }
  }

  const stored = async (runId: string) =>
    (await runDao.getById(runId, orm.em.fork()))!;

  const waiting = async (runId: string) =>
    readPendingCalls((await stored(runId)).pendingAgentCalls);

  const ask = (agentName: string, title = 'Look') => ({
    agent: agentName,
    message: `${title} please`,
    title,
  });

  const endTurn = async (runId: string) => {
    await turnEnds.get(runId)!();
  };

  const calledAgents = () =>
    broker.callAgent.mock.calls.map(
      ([, , request]) => (request as { agent: string }).agent,
    );

  const savedTeam = teamOf([member('lead'), member('worker')]);
  const chatTeam = teamOf([member(SINGLE_AGENT_NODE), member('helper')]);
  const chatTeamRun = (id: string): Partial<Run> => ({
    teamId: chatTeamIdOf(id),
    teamOrigin: 'chat',
  });

  describe('who may call whom', () => {
    it('keeps a plain chat’s call for any saved agent, one other agents may not call included', async () => {
      await agents('scout');
      agent('scout', { callable: false });
      await addRun('c1');

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({ status: 'pending' });
      expect((await waiting('c1')).map(({ agentId }) => agentId)).toEqual([
        'scout',
      ]);
    });

    it('lets another agent call only one whose box is on', async () => {
      await agents('shy', 'open');
      agent('shy', { callable: false });
      agent('open', { callable: true });
      await addRun('t1', chatTeamRun('t1'), chatTeam);

      expect(await service.call('t1', 'helper', ask('shy'))).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^NOT_CALLABLE/),
      });
      await service.call('t1', 'helper', ask('open'));

      expect(calledAgents()).toEqual(['open']);
    });

    it('lets a saved team’s member call a colleague, and sends it to the lead for anyone else', async () => {
      await agents('scout');
      await addRun('t1', { teamId: 'crew' }, savedTeam);

      await service.call('t1', 'worker', ask('lead'));
      expect(await service.call('t1', 'worker', ask('scout'))).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^ASK_THE_LEAD/),
      });

      expect(calledAgents()).toEqual(['lead']);
    });

    it('does not know an agent that belongs to another project', async () => {
      await agents('local');
      agent('local', { project: 'p2' });
      await addRun('c1', { projectId: 'p1' });

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('local')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^UNKNOWN_AGENT/),
      });
    });

    it('refuses a call by the base’s name or handle while the project’s own agent file cannot be opened', async () => {
      await agents('rosa', 'rosa-web');
      agent('rosa-web', { name: 'Rosa', project: 'p1', basedOn: 'rosa' });
      await addRun('c1', { projectId: 'p1' });
      await addRun('c2', { projectId: 'p2' });
      await library.files();
      const path = join(dir, 'agents', 'rosa-web.agent.yaml');
      rmSync(path);
      mkdirSync(path);

      for (const named of ['rosa', 'Rosa']) {
        expect(
          await service.call('c1', SINGLE_AGENT_NODE, ask(named)),
        ).toMatchObject({
          status: 'error',
          error: expect.stringMatching(/^AGENT_CANNOT_RUN.*rosa-web/),
        });
      }
      expect(
        await service.call('c2', SINGLE_AGENT_NODE, ask('rosa')),
      ).toMatchObject({ status: 'pending' });
    });

    it('calls nobody from the command center manager, whose work goes to threads, and shows it who may work one', async () => {
      await agents('scout');
      agent('rosa', { project: 'web' });
      await orm.em
        .fork()
        .persist(
          Object.assign(new Project(), {
            id: 'web',
            name: 'Web shop',
            folder: '/work/web',
            taskKey: 'WEB',
          }),
        )
        .flush();
      await addRun('m1', { commandCenter: true });
      await addRun('p1', { editsProjectId: 'web' });

      expect(
        await service.call('m1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^MANAGER_STARTS_CHATS/),
      });
      expect(
        readPendingCalls(
          (await runDao.getById('m1', orm.em.fork()))!.pendingAgentCalls,
        ),
      ).toEqual([]);
      expect(
        await service.list('m1', SINGLE_AGENT_NODE, undefined),
      ).toMatchObject({
        agents: [
          { handle: 'rosa', lives: 'Web shop', can_call: false },
          { handle: 'scout', lives: 'every project', can_call: false },
        ],
      });
      expect(await service.list('p1', SINGLE_AGENT_NODE, 'rosa')).toMatchObject(
        {
          agents: [{ handle: 'rosa', lives: 'this project', can_call: false }],
        },
      );
    });

    it('calls nobody from a chat in plan mode', async () => {
      await agents('scout');
      await addRun('c1', { approval: 'plan' });

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^PLAN_MODE/),
      });
    });

    it('keeps an agent the user took out away until they add it back', async () => {
      await agents('scout');
      await addRun('t1', chatTeamRun('t1'), chatTeam);
      await service.call('t1', SINGLE_AGENT_NODE, ask('scout'));
      await service.removeByUser('t1', 'scout');

      expect(
        await service.call('t1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^DECLINED/),
      });
      await service.addByUser('t1', 'scout');
      await service.call('t1', SINGLE_AGENT_NODE, ask('scout'));

      expect(calledAgents()).toEqual(['scout', 'scout']);
    });
  });

  it('holds an agent joining a chat to the mode and account of the backup now leading it', async () => {
    await agents('scout');
    const lead = member(SINGLE_AGENT_NODE, {
      approval: 'auto',
      configDir: '/accounts/main',
    });
    await addRun('t1', chatTeamRun('t1'), teamOf([lead]));
    executor.ownRunner.mockResolvedValue({
      ...lead,
      approval: 'ask',
      configDir: '/accounts/backup',
    });

    await service.call('t1', SINGLE_AGENT_NODE, ask('scout'));

    expect(
      teams.get('t1')!.members.find(({ id }) => id === 'scout'),
    ).toMatchObject({ approval: 'ask', configDir: '/accounts/backup' });
  });

  describe('with nobody there to answer', () => {
    it('refuses an agent that would ask, and takes it again once the user writes, until the autopilot does', async () => {
      await agents('careful');
      agent('careful', { approval: 'ask' });
      await addRun('c1', { startedUnattended: true });
      const call = () => service.call('c1', SINGLE_AGENT_NODE, ask('careful'));
      const needsPerson = {
        status: 'error',
        error: expect.stringMatching(/^NEEDS_PERSON/),
      };

      expect(await call()).toMatchObject(needsPerson);
      await runDao.noteAttended(await stored('c1'), true, orm.em.fork());
      expect(await call()).toMatchObject({ status: 'pending' });
      await runDao.noteAttended(await stored('c1'), false, orm.em.fork());
      expect(await call()).toMatchObject(needsPerson);
    });
  });

  describe('the pause after many calls', () => {
    it('asks the user to go on once a chat has made its share since they last wrote', async () => {
      await agents('scout');
      await addRun('t1', chatTeamRun('t1'), chatTeam);
      await userSays('t1');
      await callsMade('t1', CALLS_PER_MESSAGE);

      expect(
        await service.call('t1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^CALLS_PAUSED/),
      });
      expect(proposals.proposeRunTeam).toHaveBeenCalledTimes(1);
      expect(broker.callAgent).not.toHaveBeenCalled();
    });

    it('leaves a start the user has yet to answer standing, and says what the chat waits for', async () => {
      await addRun('t1', {
        ...chatTeamRun('t1'),
        pendingTeamProposal: JSON.stringify({
          requestId: 'start',
          proposal: { mode: 'run-start' },
        }),
      });

      expect(
        await service.raisePause(await stored('t1'), CALLS_PER_MESSAGE),
      ).toContain('another card waits');
      expect(proposals.proposeRunTeam).not.toHaveBeenCalled();
    });

    it('ends the calls instead of asking when the autopilot runs the chat', async () => {
      await agents('scout');
      await addRun(
        't1',
        { ...chatTeamRun('t1'), startedUnattended: true },
        chatTeam,
      );
      await userSays('t1');
      await callsMade('t1', CALLS_PER_MESSAGE);

      expect(
        await service.call('t1', SINGLE_AGENT_NODE, ask('helper')),
      ).toMatchObject({
        status: 'error',
        error: expect.stringMatching(/^CALLS_SPENT/),
      });
      expect(proposals.proposeRunTeam).not.toHaveBeenCalled();
    });

    it.each([
      ['a chat whose calls start after the turn', undefined],
      ['a chat that leads a team', chatTeam],
    ])(
      'lets one of two calls made at once through at the last of them, in %s',
      async (_name, team) => {
        await agents('scout', 'helper');
        await addRun('t1', team === undefined ? {} : chatTeamRun('t1'), team);
        await userSays('t1');
        await callsMade('t1', CALLS_PER_MESSAGE - 1);

        const answers = await Promise.all(
          ['helper', 'helper'].map((named, at) =>
            service.call('t1', SINGLE_AGENT_NODE, ask(named, `Look ${at}`)),
          ),
        );

        expect(
          answers.filter(({ status }) => status === 'pending'),
        ).toHaveLength(1);
        expect(answers.find(({ status }) => status === 'error')).toMatchObject({
          error: expect.stringMatching(/^CALLS_PAUSED/),
        });
      },
    );

    it('gives a call that was refused back', async () => {
      await agents('scout');
      await addRun('t1', chatTeamRun('t1'), chatTeam);
      await userSays('t1');
      await callsMade('t1', CALLS_PER_MESSAGE - 1);

      await service.call('t1', SINGLE_AGENT_NODE, ask('nobody'));

      expect(
        await service.call('t1', SINGLE_AGENT_NODE, ask('helper')),
      ).toMatchObject({ status: 'pending' });
    });

    it('never pauses a run of a saved team', async () => {
      await addRun('t1', { teamId: 'crew' }, savedTeam);
      await userSays('t1');
      await callsMade('t1', CALLS_PER_MESSAGE);

      await service.call('t1', 'lead', ask('worker'));

      expect(calledAgents()).toEqual(['worker']);
    });

    it('does not count the calls already waiting once the user said to go on', async () => {
      await agents('scout');
      const queued = Array.from({ length: CALLS_PER_MESSAGE }, (_, at) => ({
        callId: `call-${at + 1}`,
        agentId: 'scout',
        name: 'scout',
        title: `queued ${at}`,
        message: 'x',
        mode: 'async',
      }));
      await addRun('c1', { pendingAgentCalls: JSON.stringify(queued) });
      await addRun('c2', {
        pendingAgentCalls: JSON.stringify(queued),
        callsPause: JSON.stringify({ from: 1000 }),
      });
      await userSays('c1');
      await userSays('c2');

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({ error: expect.stringMatching(/^CALLS_PAUSED/) });
      expect(
        await service.call('c2', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({ status: 'pending' });
    });
  });

  describe('the calls a plain chat keeps', () => {
    it('keeps them on the chat until a pass has taken them', async () => {
      await agents('scout');
      await addRun('c1');
      executor.openCallPass.mockImplementationOnce(async () => undefined);
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout'));

      await endTurn('c1');
      expect(await waiting('c1')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      expect(calledAgents()).toEqual(['scout']);
    });

    it('holds the chat’s turn from the check for what is in the way until it became a team', async () => {
      await agents('scout');
      await addRun('c1');
      const held: boolean[] = [];
      chats.promotionBlockers.mockImplementation(async (id: string) => {
        held.push(claims.has(id));
        return [];
      });
      const promote = executor.promoteChat.getMockImplementation()!;
      executor.promoteChat.mockImplementation(async (...args: unknown[]) => {
        held.push(claims.has('c1'));
        return (await promote(...args)) as unknown;
      });
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout'));

      await endTurn('c1');

      expect(held).toEqual([true, true]);
      expect(claims.has('c1')).toBe(false);
    });

    it('waits, saying why, while a turn of the chat is running', async () => {
      await agents('scout');
      await addRun('c1');
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout'));
      claims.add('c1');

      await endTurn('c1');

      expect(executor.promoteChat).not.toHaveBeenCalled();
      expect((await waiting('c1'))[0]!.waitsFor).toBeTruthy();
    });

    it('numbers a call after the highest one still waiting', async () => {
      await agents('scout');
      await addRun('c1');
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout', 'one'));
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout', 'two'));
      await service.aboutPending('c1', 'cancel', 'call-1');

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout', 'three')),
      ).toMatchObject({ call_id: 'call-3' });
    });

    it('drops the call of an agent deleted while it waited, makes the others and says so', async () => {
      await agents('scout', 'gone');
      await addRun('c1');
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout'));
      await service.call('c1', SINGLE_AGENT_NODE, ask('gone'));
      rmSync(join(dir, 'agents', 'gone.agent.yaml'));

      await endTurn('c1');

      expect(calledAgents()).toEqual(['scout']);
      expect(rows.ended).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({ name: 'gone' }),
        'failed',
        'it was deleted before it could start',
      );
      await vi.waitFor(() =>
        expect(executor.wakeConversation).toHaveBeenCalledWith(
          'c1',
          SINGLE_AGENT_NODE,
          expect.stringContaining('gone could not start'),
          expect.anything(),
          expect.anything(),
          'host',
          expect.anything(),
        ),
      );
    });

    async function cutOffAfterFirstCall(
      titles: [string, string],
    ): Promise<void> {
      await agents('scout', 'judge');
      await addRun(
        't1',
        {
          ...chatTeamRun('t1'),
          teamJoined: JSON.stringify(
            ['scout', 'judge'].map((id) => ({
              memberId: id,
              agentId: id,
              callable: true,
              joinedAt: 'now',
              by: 'agent',
            })),
          ),
          pendingAgentCalls: JSON.stringify(
            ['scout', 'judge'].map((id, at) => ({
              callId: `call-${at + 1}`,
              launchId: `launch-${at + 1}`,
              agentId: id,
              name: id,
              title: titles[at],
              message: 'x',
              mode: 'async',
            })),
          ),
        },
        teamOf([member(SINGLE_AGENT_NODE), member('scout'), member('judge')]),
      );
      await row('t1', 'call_started', {
        calleeNodeId: 'scout',
        launchId: 'launch-1',
        title: titles[0],
      });
    }

    it('makes no call a second time after a stop once it was made', async () => {
      await cutOffAfterFirstCall(['Find', 'Judge']);

      await service.startOwed();

      await vi.waitFor(async () => expect(await waiting('t1')).toEqual([]));
      expect(calledAgents()).toEqual(['judge']);
    });

    it('makes the second of two calls with one title after a stop between them', async () => {
      await cutOffAfterFirstCall(['Review', 'Review']);

      await service.startOwed();

      await vi.waitFor(async () => expect(await waiting('t1')).toEqual([]));
      expect(calledAgents()).toEqual(['judge']);
    });
  });

  describe('a group of agents the user started', () => {
    const saved = (id: string): StartOrder => ({
      agentId: id,
      name: id,
      title: `Ask ${id}`,
      task: `${id}, look`,
    });
    const described = (id: string): StartOrder => ({
      agentId: null,
      described: member(id, { agent: 'codex', approval: 'auto' }),
      name: id,
      title: `Ask ${id}`,
      task: `${id}, look`,
    });
    const leadHears = () =>
      executor.wakeConversation.mock.calls.map(
        ([, , words]) => words as string,
      );

    it('starts a saved and a described agent together in a chat that had none, each once and with its own task', async () => {
      await agents('scout');
      await addRun('c1', { approval: 'ask' });

      await service.acceptStarts('c1', [saved('scout'), described('tester')], {
        words: 'have both look',
      });

      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));
      expect(executor.promoteChat).toHaveBeenCalledTimes(1);
      expect(
        teams.get('c1')!.members.map(({ id, approval }) => [id, approval]),
      ).toEqual([
        [SINGLE_AGENT_NODE, 'ask'],
        ['scout', 'ask'],
        ['tester', 'ask'],
      ]);
      expect(executor.openCallPass).toHaveBeenCalledTimes(1);
      expect(executor.writeRunNote.mock.calls[0]![1]).toMatchObject({
        agentCalls: {
          calls: [
            { name: 'scout', words: 'have both look' },
            { name: 'tester', agent: 'codex', words: 'have both look' },
          ],
        },
      });
      expect(
        broker.callAgent.mock.calls.map(([, , request]) => request as unknown),
      ).toMatchObject([
        { agent: 'scout', message: 'scout, look', title: 'Ask scout' },
        { agent: 'tester', message: 'tester, look', title: 'Ask tester' },
      ]);
      expect((await stored('c1')).agentKind).toBe('claude');
    });

    it('waits, naming a running command, and begins by itself when it ended', async () => {
      await agents('scout');
      await addRun('c1');
      chats.promotionBlockers.mockResolvedValueOnce([
        { words: '1 background command', hold: { kind: 'commands', count: 1 } },
      ]);

      await service.acceptStarts('c1', [saved('scout')], {});

      await vi.waitFor(async () =>
        expect((await waiting('c1'))[0]).toMatchObject({
          hold: { kind: 'commands', count: 1 },
        }),
      );
      expect(calledAgents()).toEqual([]);
      await endTurn('c1');
      expect(calledAgents()).toEqual(['scout']);
    });

    async function heldByCardFor(seconds: number): Promise<() => void> {
      await agents('scout', 'judge');
      await addRun('c1');
      const atTurnEnd: (() => unknown)[] = [];
      chats.atNextTurnEnd.mockImplementation(
        (_id: string, action: () => unknown) => void atTurnEnd.push(action),
      );
      chats.promotionBlockers.mockResolvedValue([
        { words: 'a card waits', hold: { kind: 'card', count: null } },
      ]);
      await service.acceptStarts('c1', [saved('scout'), saved('judge')], {});
      await vi.waitFor(() => expect(atTurnEnd).toHaveLength(1));
      for (let at = 15; at <= seconds; at += 15) {
        await vi.advanceTimersByTimeAsync(15_000);
        await vi.waitFor(() =>
          expect(atTurnEnd.length).toBeGreaterThan(at / 15),
        );
      }
      chats.promotionBlockers.mockResolvedValue([]);
      return () => atTurnEnd.forEach((action) => void action());
    }

    const startedNotices = () => [...executor.writeRunNote.mock.calls];

    it('starts each agent once when a card stood long before its answer, however late the pass takes them', async () => {
      const turnEnds = await heldByCardFor(45);
      let passTakes: () => void = () => undefined;
      executor.openCallPass.mockImplementation(
        async (_id: string, call: () => void) => {
          executor.isInPass.mockReturnValue(true);
          executor.isOpeningPass.mockReturnValue(true);
          passTakes = call;
        },
      );

      turnEnds();
      await vi.waitFor(() =>
        expect(executor.openCallPass).toHaveBeenCalledTimes(1),
      );
      await vi.advanceTimersByTimeAsync(60_000);
      passTakes();
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      expect(calledAgents()).toEqual(['scout', 'judge']);
      expect(startedNotices()).toHaveLength(1);
    });

    it('starts each agent once while its call is still being written', async () => {
      const turnEnds = await heldByCardFor(45);
      let written: () => void = () => undefined;
      const writing = new Promise<void>((resolve) => {
        written = resolve;
      });
      broker.callAgent.mockImplementation(async () => {
        await writing;
        return { status: 'pending', call_id: 'c' };
      });

      turnEnds();
      await vi.waitFor(() => expect(calledAgents()).toHaveLength(2));
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(
        service.dontStart('c1', (await waiting('c1'))[0]!.launchId),
      ).rejects.toThrow(ConflictException);
      written();
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      expect(calledAgents()).toEqual(['scout', 'judge']);
      expect(startedNotices()).toHaveLength(1);
    });

    it('joins a pass already going instead of opening another', async () => {
      await agents('scout');
      await addRun('t1', chatTeamRun('t1'), chatTeam);
      executor.isInPass.mockReturnValue(true);

      await service.acceptStarts('t1', [saved('scout')], {});

      await vi.waitFor(async () => expect(await waiting('t1')).toEqual([]));
      expect(calledAgents()).toEqual(['scout']);
      expect(executor.openCallPass).not.toHaveBeenCalled();
    });

    it('starts the ones that can run and tells the lead once about the one that cannot', async () => {
      await agents('scout');
      await addRun('c1');
      executor.assertRunnable.mockImplementation(async (team: Team) => {
        if (team.members.some(({ id }) => id === 'tester')) {
          throw new Error('codex has no such model');
        }
      });

      await service.acceptStarts(
        'c1',
        [described('tester'), saved('scout')],
        {},
      );

      await vi.waitFor(() => expect(leadHears()).toHaveLength(1));
      expect(calledAgents()).toEqual(['scout']);
      expect(leadHears()[0]).toContain(
        'tester could not start: codex has no such model',
      );
      expect(rows.ended).toHaveBeenCalledTimes(1);
    });

    it('tells the lead the note typed on Start, which allows one change without a card', async () => {
      await agents('scout');
      await addRun('c1');

      await service.acceptStarts('c1', [saved('scout')], {
        userNote: 'be short',
      });

      await vi.waitFor(() => expect(leadHears()).toHaveLength(1));
      expect(leadHears()[0]).toContain('be short');
      // The feed shows the note on its card, never as a line of Geniro's.
      expect(
        JSON.stringify(executor.wakeConversation.mock.calls[0]![3]),
      ).not.toContain('be short');
      const taken = executor.wakeConversation.mock.calls[0]![6] as () => void;
      taken();
      await vi.waitFor(() =>
        expect(chatTeams.grantRemark).toHaveBeenCalledWith(
          'c1',
          expect.any(Number),
        ),
      );
    });

    it('keeps the user’s words of each start, though its first agent was taken back and another start waited beside it', async () => {
      await agents('scout', 'judge', 'critic');
      await addRun('c1');
      claims.add('c1');
      const [first] = await service.acceptStarts(
        'c1',
        [saved('scout'), saved('judge')],
        { words: 'have both look' },
      );
      await service.acceptStarts('c1', [saved('critic')], {
        words: 'and a critic',
      });
      await vi.waitFor(async () =>
        expect((await waiting('c1'))[0]!.waitsFor).toBeTruthy(),
      );

      await service.dontStart('c1', first!.launchId);
      claims.delete('c1');
      await endTurn('c1');

      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));
      expect(executor.writeRunNote.mock.calls[0]![1]).toMatchObject({
        agentCalls: {
          calls: [
            { name: 'judge', words: 'have both look' },
            { name: 'critic', words: 'and a critic' },
          ],
        },
      });
    });

    it('calls the saved agent, not the one described in the chat under the same id', async () => {
      await agents('tester');
      await addRun('c1');
      await service.acceptStarts('c1', [described('tester')], {});
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      await service.removeByUser('c1', 'tester');

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('tester')),
      ).not.toMatchObject({ status: 'error' });
    });

    it('takes back one that has not begun, and refuses once it has', async () => {
      await agents('scout', 'judge');
      await addRun('c1');
      claims.add('c1');
      const [first] = await service.acceptStarts(
        'c1',
        [saved('scout'), saved('judge')],
        {},
      );
      await vi.waitFor(async () =>
        expect((await waiting('c1'))[0]!.waitsFor).toBeTruthy(),
      );

      await service.dontStart('c1', first!.launchId);
      claims.delete('c1');
      await endTurn('c1');

      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));
      expect(calledAgents()).toEqual(['judge']);
      expect(leadHears()[0]).toContain('chose not to start scout');
      await expect(service.dontStart('c1', first!.launchId)).rejects.toThrow(
        ConflictException,
      );
    });

    it('lets a chat whose app asks nothing by itself call again the agents Start was pressed on, and no other', async () => {
      ungated = 'calls run unasked in ask';
      await agents('scout', 'judge');
      await addRun('c1', { approval: 'ask' });
      const again = (name: string) =>
        service.call('c1', SINGLE_AGENT_NODE, ask(name));
      expect(await again('scout')).toMatchObject({
        error: expect.stringMatching(/^ASK_FIRST/),
      });

      await service.acceptStarts(
        'c1',
        [saved('scout'), described('tester')],
        {},
      );
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      expect(await again('scout')).toMatchObject({ status: 'pending' });
      expect(await again('tester')).toMatchObject({ status: 'pending' });
      expect(await again('judge')).toMatchObject({
        error: expect.stringMatching(/^ASK_FIRST/),
      });
    });

    it('starts nothing that still waited when the user pressed Stop', async () => {
      await agents('scout');
      await addRun('c1');
      claims.add('c1');
      await service.acceptStarts('c1', [saved('scout')], {});
      await vi.waitFor(async () =>
        expect((await waiting('c1'))[0]!.waitsFor).toBeTruthy(),
      );

      (chats.onStopped.mock.calls[0]![0] as (id: string) => void)('c1');
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));
      claims.delete('c1');
      await vi.advanceTimersByTimeAsync(60_000);

      expect(calledAgents()).toEqual([]);
      expect(rows.ended).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({ name: 'scout' }),
        'cancelled',
        null,
      );
    });

    describe('while the Mac of the chat is asked for its agents', () => {
      const stop = (runId: string) => {
        for (const { onStopped } of [chats, executor]) {
          (onStopped.mock.calls[0]![0] as (id: string) => void)(runId);
        }
      };
      /** What the Mac answers as it is asked arrives once `answer` is called. */
      const slowly = (method: 'left' | 'find') => {
        const real = callable[method].bind(callable) as (
          ...args: unknown[]
        ) => Promise<unknown>;
        const gate = Promise.withResolvers<void>();
        const asked = vi.spyOn(callable, method).mockImplementationOnce((async (
          ...args: unknown[]
        ) => {
          const said = await real(...args);
          await gate.promise;
          return said;
        }) as never);
        return { asked, answer: gate.resolve };
      };
      const nothingBegan = () => {
        expect(calledAgents()).toEqual([]);
        expect(executor.promoteChat).not.toHaveBeenCalled();
        expect(executor.changeRunTeam).not.toHaveBeenCalled();
        expect(executor.openCallPass).not.toHaveBeenCalled();
        expect(executor.writeRunNote).not.toHaveBeenCalled();
      };
      const settled = () => vi.advanceTimersByTimeAsync(60_000);

      it.each([
        ['a plain chat', 'c1', {}, undefined],
        ['a chat with agents', 't1', chatTeamRun('t1'), chatTeam],
      ])(
        'starts nothing in %s stopped before it answered',
        async (_what, runId, over, team) => {
          await agents('scout');
          await addRun(runId, over, team);
          const { asked, answer } = slowly('left');
          await service.acceptStarts(runId, [saved('scout')], {});
          await vi.waitFor(() => expect(asked).toHaveBeenCalled());

          stop(runId);
          await vi.waitFor(async () =>
            expect(await waiting(runId)).toEqual([]),
          );
          answer();
          await settled();

          nothingBegan();
          expect(rows.ended).toHaveBeenCalledWith(
            runId,
            expect.objectContaining({ name: 'scout' }),
            'cancelled',
            null,
          );
        },
      );

      it('takes back the one the user chose not to start, and starts the other', async () => {
        await agents('scout', 'judge');
        await addRun('c1');
        const { asked, answer } = slowly('left');
        const [first] = await service.acceptStarts(
          'c1',
          [saved('scout'), saved('judge')],
          {},
        );
        await vi.waitFor(() => expect(asked).toHaveBeenCalled());

        await service.dontStart('c1', first!.launchId);
        answer();
        await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

        expect(calledAgents()).toEqual(['judge']);
      });

      it('starts one accepted meanwhile too, though the Mac answered without it', async () => {
        await agents('scout');
        await addRun('c1');
        const { asked, answer } = slowly('left');
        await service.acceptStarts('c1', [saved('scout')], {});
        await vi.waitFor(() => expect(asked).toHaveBeenCalled());
        await callable.left(await stored('c1'));
        agent('judge');

        await service.acceptStarts('c1', [saved('judge')], {});
        answer();
        await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

        expect(calledAgents()).toEqual(['scout', 'judge']);
      });

      it.each([
        ['a plain chat', 'c1', {}, undefined],
        ['a chat with agents', 't1', chatTeamRun('t1'), chatTeam],
      ])(
        'takes no call of an agent in %s stopped before it answered',
        async (_what, runId, over, team) => {
          await agents('scout');
          await addRun(runId, over, team);
          const { asked, answer } = slowly('find');
          const call = service.call(runId, SINGLE_AGENT_NODE, ask('scout'));
          await vi.waitFor(() => expect(asked).toHaveBeenCalled());

          stop(runId);
          answer();

          expect(await call).toMatchObject({
            error: expect.stringMatching(/^STOPPED/),
          });
          expect(await waiting(runId)).toEqual([]);
          expect(turnEnds.size).toBe(0);
          await settled();
          nothingBegan();
        },
      );
    });

    it.each([
      [
        'before its pass opens',
        (stop: () => void) =>
          chats.promotionBlockers.mockImplementationOnce(async () => {
            stop();
            return [];
          }),
      ],
      [
        'as its pass opens',
        (stop: () => void) =>
          executor.openCallPass.mockImplementationOnce(
            async (_id: string, call: () => void) => {
              stop();
              call();
            },
          ),
      ],
    ])('starts no agent in a chat stopped %s', async (_when, stopThen) => {
      await agents('scout');
      await addRun('c1');
      stopThen(() =>
        (chats.onStopped.mock.calls[0]![0] as (id: string) => void)('c1'),
      );

      await service.acceptStarts('c1', [saved('scout')], {});
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));
      await vi.advanceTimersByTimeAsync(60_000);

      expect(calledAgents()).toEqual([]);
      expect(executor.writeRunNote).not.toHaveBeenCalled();
    });

    it('lets the user take a described agent out of the chat', async () => {
      await addRun('c1');
      await service.acceptStarts('c1', [described('tester')], {});
      await vi.waitFor(async () => expect(await waiting('c1')).toEqual([]));

      await service.removeByUser('c1', 'tester');

      expect(departed.get('c1')).toEqual(['tester']);
    });
  });

  describe('after the user said "Not now"', () => {
    const DECLINED = {
      status: 'error',
      error: expect.stringMatching(/^DECLINED_HERE/) as string,
    };
    const declined = async (runId: string): Promise<Date> => {
      const at = new Date();
      await runDao.updateWithoutActivity(
        runId,
        { agentSuggestionsDeclinedAt: at },
        orm.em.fork(),
      );
      return at;
    };
    const types = (runId: string, at: number) =>
      row(
        runId,
        'message',
        { text: 'go', typedAt: new Date(at).toISOString() },
        'user',
      );

    it.each(['auto', 'acceptEdits', 'ask'] as const)(
      'refuses an agent new to the chat in %s, and calls it again once the user typed a message',
      async (approval) => {
        await agents('scout');
        await addRun('c1', { approval });
        await types('c1', Date.now() - 60_000);
        const at = await declined('c1');

        expect(
          await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
        ).toMatchObject(DECLINED);
        expect(await waiting('c1')).toEqual([]);

        await types('c1', at.getTime() + 1);
        expect(
          await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
        ).toMatchObject({ status: 'pending' });
      },
    );

    it('takes no message nobody typed for the user’s: the manager’s or a card’s answer', async () => {
      await agents('scout');
      await addRun('c1');
      await declined('c1');
      await userSays('c1');

      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject(DECLINED);
    });

    it('still calls an agent the chat has, by any name of it, and refuses one new to it for a helper too', async () => {
      await agents('scout');
      agent('scout', { callable: true });
      await addRun(
        't1',
        { ...chatTeamRun('t1'), teamSnapshot: JSON.stringify(chatTeam) },
        chatTeam,
      );
      await declined('t1');

      await service.call('t1', SINGLE_AGENT_NODE, ask('helper'));
      expect(await service.call('t1', 'helper', ask('scout'))).toMatchObject(
        DECLINED,
      );

      expect(calledAgents()).toEqual(['helper']);
    });

    it('refuses a call that came past its permission card because of it, though the user has written since', async () => {
      await agents('scout');
      await addRun('c1', { approval: 'ask' });
      const at = await declined('c1');
      grants.declineNewAgents('c1', new Set());
      const passes = () =>
        grants.allows('c1', 'mcp__geniro__call_agent', { agent: 'scout' });

      expect(passes()).toBe(true);
      grants.liftDecline('c1');
      await types('c1', at.getTime() + 1);
      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject(DECLINED);

      expect(passes()).toBe(false);
      expect(
        await service.call('c1', SINGLE_AGENT_NODE, ask('scout')),
      ).toMatchObject({ status: 'pending' });
    });

    it('begins a call accepted before it', async () => {
      await agents('scout');
      await addRun('c1');
      await service.call('c1', SINGLE_AGENT_NODE, ask('scout'));
      await declined('c1');

      await endTurn('c1');

      expect(calledAgents()).toEqual(['scout']);
    });
  });
});
