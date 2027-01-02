import { setTimeout as sleep } from 'node:timers/promises';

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
import { type OwnedCardHost, SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatGrants } from '../../agents/services/chat-grants';
import { UsersWordsService } from '../../agents/services/users-words.service';
import { itemToWire } from '../../agents/utils/item-wire';
import { agentTeamIdOf, chatTeamIdOf } from '../../agents/utils/run-kind';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../__tests__/team-builders';
import {
  CALLS_PER_MESSAGE,
  type RunStartProposal,
  type RunTeamAgentRequest,
  type RunTeamStartRequest,
  type Team,
  type TeamMember,
} from '../teams.types';
import type { StartGroup, StartOrder } from './agent-calls.service';
import { AgentStartsService } from './agent-starts.service';
import { ChatTeamService } from './chat-team.service';
import type { PreparedProposal } from './team-proposal.service';

const RUN = 'c1';
const ASKS = 'do it with two agents';
const WORK = { agentKind: 'codex', configDir: '/profiles/work', name: 'Work' };

const coder = (
  id: string,
  over: Partial<Extract<RunTeamAgentRequest, { id: string }>> = {},
): RunTeamAgentRequest => ({
  id,
  name: id,
  title: `Do ${id}`,
  task: `${id} in full`,
  agent: 'codex',
  ...over,
});

describe('AgentStartsService', () => {
  let orm: MikroORM;
  let runDao: RunDao;
  let grants: ChatGrants;
  let bus: AgentEventBus;
  let chatTeams: ChatTeamService;
  let service: AgentStartsService;
  let shown: RunStartProposal[];
  let made: number;
  let isStopped: boolean;
  let lead: TeamMember | null;
  let team: Team | null;
  let seq: number;

  const calls = {
    acceptStarts: vi.fn(),
    callsMade: vi.fn(),
    raisePause: vi.fn(),
    savedFor: vi.fn(),
    declineStands: vi.fn(),
    watchStop: vi.fn(),
  };
  const proposals = {
    proposeRunTeam: vi.fn(),
    closePassedSuggestion: vi.fn(),
    closeReplacedStart: vi.fn(),
  };
  const cards = {
    deliverOwnedCardVerdict: vi.fn(),
    recordOwnedCardVerdict: vi.fn(),
  };

  beforeAll(async () => {
    orm = await openDatabase(':memory:', true);
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    await orm.schema.clear();
    shown = [];
    made = 0;
    lead = null;
    team = null;
    seq = 0;
    const em = orm.em.fork();
    runDao = new RunDao(em);
    const itemDao = new ItemDao(em);
    grants = new ChatGrants();
    bus = new AgentEventBus();
    calls.callsMade.mockImplementation(async () => ({
      calls: made,
      stopped: false,
    }));
    calls.raisePause.mockResolvedValue(null);
    calls.declineStands.mockResolvedValue(true);
    isStopped = false;
    calls.watchStop.mockImplementation(() => () => isStopped);
    calls.acceptStarts.mockImplementation(
      async (runId: string, orders: StartOrder[], { patch }: StartGroup) => {
        await runDao.updateWithoutActivity(runId, { ...patch }, orm.em.fork());
        return orders.map(({ name }, at) => ({ name, launchId: `l-${at}` }));
      },
    );
    proposals.proposeRunTeam.mockImplementation(
      async (_runId: string, prepare: () => Promise<PreparedProposal>) => {
        const prepared = await prepare();
        if (prepared.ok) {
          shown.push(prepared.proposal as RunStartProposal);
        }
        return { status: 'shown' };
      },
    );
    const executor = {
      assertRunnable: vi.fn(async () => undefined),
      ownRunner: vi.fn(async (_id: string, named: TeamMember) => lead ?? named),
    };
    const runTeams = { teamOf: vi.fn(async () => team) };
    chatTeams = new ChatTeamService(
      orm.em,
      runDao,
      itemDao,
      executor as never,
      runTeams as never,
      { missingClis: async () => [] } as never,
      {
        cardNameOf: () => WORK.name,
        find: async () => ({ ok: true, profile: WORK }),
      } as never,
    );
    service = new AgentStartsService(
      orm.em,
      runDao,
      itemDao,
      new UsersWordsService(orm.em, itemDao),
      grants,
      bus,
      executor as never,
      runTeams as never,
      chatTeams,
      calls as never,
      proposals as never,
      { restore: async () => undefined } as never,
    );
    service.onModuleInit();
  });

  async function chat(over: Partial<Run> = {}): Promise<void> {
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Run(), {
        id: RUN,
        status: 'completed',
        title: 'Checkout',
        agentKind: 'claude',
        approval: 'auto',
        ...over,
      }),
    );
    await em.flush();
  }

  async function says(text: string, typed = true): Promise<void> {
    seq += 1;
    const em = orm.em.fork();
    const item = Object.assign(new Item(), {
      id: `item-${seq}`,
      runId: RUN,
      seq,
      kind: 'message',
      role: 'user',
      memberId: null,
      payload: JSON.stringify({
        text,
        ...(typed ? { typedAt: new Date().toISOString() } : {}),
      }),
      createdAt: new Date(),
    });
    em.persist(item);
    await em.flush();
    bus.publish({ runId: RUN, item: itemToWire(item) });
  }

  const start = (over: Partial<RunTeamStartRequest> = {}) =>
    service.start(RUN, {
      summary: 'Two parts',
      reason: 'They touch different files.',
      plan: [],
      userWords: ASKS,
      members: [coder('rules'), coder('tests')],
      ...over,
    });
  const suggest = () => start({ userWords: null });
  const stored = async () => (await runDao.getById(RUN, orm.em.fork()))!;

  async function press(
    proposal: RunStartProposal,
    allow: boolean,
    note?: string,
  ): Promise<string> {
    await chatTeams.carryOutVerdict(
      RUN,
      'card-1',
      proposal,
      allow,
      note,
      cards as unknown as OwnedCardHost,
    );
    return String(cards.deliverOwnedCardVerdict.mock.calls.at(-1)?.[3] ?? '');
  }

  it('starts both at once, with no card, when the user asked in Don’t ask', async () => {
    await chat();
    await says(`Please ${ASKS}.`);

    expect(await start()).toEqual({
      status: 'starting',
      agents: [
        { launch: 'l-0', name: 'rules' },
        { launch: 'l-1', name: 'tests' },
      ],
    });
    expect(shown).toEqual([]);
    expect(calls.acceptStarts).toHaveBeenCalledWith(
      RUN,
      [
        expect.objectContaining({ name: 'rules', task: 'rules in full' }),
        expect.objectContaining({ name: 'tests', task: 'tests in full' }),
      ],
      expect.objectContaining({ words: ASKS }),
    );
    expect(proposals.closeReplacedStart).toHaveBeenCalledWith(RUN);
  });

  it.each([
    ['at once', ASKS],
    ['on a card', null],
  ])(
    'starts nobody and asks nothing when the chat was stopped while its Mac was asked for an agent to start %s',
    async (_how, userWords) => {
      await chat();
      await says(ASKS);
      calls.savedFor.mockImplementation(async () => {
        isStopped = true;
        return { agentId: 'grace', here: false, member: member('grace') };
      });

      expect(
        await start({
          userWords,
          members: [{ uses: 'grace', task: 'Review', title: 'Review' }],
        }),
      ).toMatchObject({ status: 'refused', code: 'STOPPED' });

      expect(calls.acceptStarts).not.toHaveBeenCalled();
      expect(shown).toEqual([]);
    },
  );

  it('spends the user’s words: the same request starts no second group unasked', async () => {
    await chat();
    await says(ASKS);
    await start();

    expect(await start()).toMatchObject({ status: 'asked', suggested: true });
    expect(calls.acceptStarts).toHaveBeenCalledTimes(1);
  });

  it('starts one group of two asked for by the same words at the same moment', async () => {
    await chat();
    await says(ASKS);

    const outcomes = await Promise.all([start(), start()]);

    expect(outcomes.map(({ status }) => status)).toEqual(['starting', 'asked']);
  });

  it('suggests on a card, and starts nobody, when no words of the user’s ask for it', async () => {
    await chat();
    await says('Rework the checkout');

    expect(await start()).toMatchObject({ status: 'asked', suggested: true });
    expect(shown[0]).toMatchObject({ mode: 'run-start', asked: false });
    expect(calls.acceptStarts).not.toHaveBeenCalled();
    expect(await suggest()).toMatchObject({
      status: 'refused',
      code: 'SUGGESTED_ALREADY',
    });
    await says('And the footer');
    expect(await suggest()).toMatchObject({ status: 'asked' });
  });

  it('shows one card for the whole group in Ask first, and one Start starts them all', async () => {
    await chat({ approval: 'ask' });
    await says(ASKS);

    expect(await start()).toMatchObject({ status: 'asked', suggested: false });
    expect(shown).toHaveLength(1);
    expect(
      shown[0]!.members.map(({ member: { approval } }) => approval),
    ).toEqual(['ask', 'ask']);
    await press(shown[0]!, true, 'be brief');

    expect(calls.acceptStarts).toHaveBeenCalledTimes(1);
    expect(calls.acceptStarts.mock.calls[0]![1]).toHaveLength(2);
    expect(calls.acceptStarts.mock.calls[0]![2]).toMatchObject({
      userNote: 'be brief',
      patch: { pendingTeamProposal: null },
    });
    expect(await suggest()).not.toMatchObject({ status: 'starting' });
  });

  it('asks before it leaves plan mode, and says so on the card', async () => {
    await chat({ approval: 'plan' });
    await says(ASKS);

    expect(await start()).toMatchObject({ status: 'asked' });
    expect(shown[0]).toMatchObject({ asked: true, leavesPlan: true });
  });

  it('asks before an agent runs on another account, but not for a saved agent with one of its own', async () => {
    await chat();
    await says(`${ASKS}, then ask Grace`);
    calls.savedFor.mockResolvedValue({
      agentId: 'grace',
      here: false,
      member: member('grace', { agent: 'codex', configDir: '/profiles/grace' }),
    });

    expect(
      await start({ members: [coder('rules', { configDir: WORK.configDir })] }),
    ).toMatchObject({ status: 'asked' });
    expect(shown[0]!.members[0]).toMatchObject({
      otherAccount: true,
      member: { profile: 'Work' },
    });
    expect(
      await start({
        userWords: 'then ask Grace',
        members: [{ uses: 'grace', task: 'Review', title: 'Review' }],
      }),
    ).toMatchObject({ status: 'starting' });
  });

  it('keeps an added agent to the approval and account the chat’s lead runs on now', async () => {
    lead = member('grace', {
      agent: 'codex',
      approval: 'ask',
      configDir: '/profiles/lead',
    });
    team = teamOf([member('grace', { agent: 'codex', approval: 'auto' })]);
    await chat({
      teamId: agentTeamIdOf('grace'),
      teamOrigin: 'agent',
      agentKind: null,
      approval: null,
    });
    await says(ASKS);

    expect(await start()).toMatchObject({ status: 'asked' });
    expect(shown[0]!.team.members.at(-1)).toMatchObject({
      approval: 'ask',
      configDir: '/profiles/lead',
    });
  });

  it('starts more agents in a chat that has some', async () => {
    team = teamOf([member(SINGLE_AGENT_NODE), member('helper')]);
    await chat({ teamId: chatTeamIdOf(RUN), teamOrigin: 'chat' });
    await says(ASKS);

    expect(await service.takesStarts(RUN)).toBe(true);
    expect(await start()).toMatchObject({ status: 'starting' });
  });

  it('starts from the card the agent it shows, though the chat has or had another under the same id', async () => {
    const old = member('tests', {
      agent: 'claude',
      model: 'old-model',
      configDir: '/profiles/work',
      instructions: 'Old instructions',
    });
    team = teamOf([member(SINGLE_AGENT_NODE), old]);
    lead = member(SINGLE_AGENT_NODE, { approval: 'ask' });
    await chat({ teamId: chatTeamIdOf(RUN), teamOrigin: 'chat' });
    await says(ASKS);

    await start({
      members: [
        coder('tests', { model: 'new-model' }),
        coder('tests', { name: 'more tests' }),
      ],
    });
    expect(shown[0]!.members[0]!.member).toMatchObject({
      agent: 'codex',
      model: 'new-model',
      profile: null,
    });
    await press(shown[0]!, true);

    const [first, second] = calls.acceptStarts.mock
      .calls[0]![1] as StartOrder[];
    expect(first!.described).toMatchObject({
      agent: 'codex',
      model: 'new-model',
    });
    expect(first!.described).not.toHaveProperty('configDir');
    expect(first!.described).not.toHaveProperty('instructions');
    expect(second!.described).toMatchObject({ name: 'more tests' });
    expect(
      new Set([old.id, first!.described!.id, second!.described!.id]).size,
    ).toBe(3);
    expect(shown[0]!.team.members).toContainEqual(old);
  });

  it('lists a saved agent the chat already has once in the team of the card', async () => {
    const grace = member('grace', { agent: 'codex' });
    team = teamOf([member(SINGLE_AGENT_NODE), grace]);
    lead = member(SINGLE_AGENT_NODE, { approval: 'ask' });
    await chat({ teamId: chatTeamIdOf(RUN), teamOrigin: 'chat' });
    await says(ASKS);
    calls.savedFor.mockResolvedValue({
      agentId: 'grace',
      here: true,
      member: grace,
    });

    await start({ members: [{ uses: 'grace', task: 'Review', title: 'R' }] });

    expect(shown[0]!.team.members.map(({ id }) => id)).toEqual([
      SINGLE_AGENT_NODE,
      'grace',
    ]);
  });

  it('closes a suggestion with the time of the message the user typed, and with no other message', async () => {
    await chat();
    await says('The manager says go', false);
    await says('Never mind, go on');

    await vi.waitFor(() =>
      expect(proposals.closePassedSuggestion).toHaveBeenCalled(),
    );
    expect(proposals.closePassedSuggestion.mock.calls).toEqual([
      [RUN, expect.any(Number)],
    ]);
  });

  it('starts nobody and shows no card where nobody would answer it', async () => {
    await chat({ startedUnattended: true });
    await says(ASKS);

    expect(await start()).toMatchObject({
      status: 'refused',
      code: 'NOBODY_HERE',
    });
    expect(proposals.proposeRunTeam).not.toHaveBeenCalled();
  });

  it('pauses the whole group past the limit, starting none of it', async () => {
    await chat();
    await says(ASKS);
    made = CALLS_PER_MESSAGE - 1;

    expect(await start()).toMatchObject({
      status: 'refused',
      code: 'CALLS_PAUSED',
    });
    expect(calls.raisePause).toHaveBeenCalledTimes(1);
    expect(calls.acceptStarts).not.toHaveBeenCalled();
  });

  it('puts no second card over the one that asks whether to go on', async () => {
    await chat({
      pendingTeamProposal: JSON.stringify({
        requestId: 'pause',
        proposal: { mode: 'calls-pause' },
      }),
    });
    await says(ASKS);

    expect(await start()).toMatchObject({ code: 'CALLS_PAUSED' });
    expect(proposals.proposeRunTeam).not.toHaveBeenCalled();
  });

  it.each([
    ['an analysis', { analysisSourceRunId: 'src' }],
    ['a team’s builder chat', { editsTeamSlug: 'crew' }],
    ['a project’s chat', { editsProjectId: 'p1' }],
    ['the manager', { commandCenter: true }],
    ['a saved team’s run', { teamId: 'crew' }],
  ])('starts nobody from %s', async (_name, over) => {
    await chat(over);
    await says(ASKS);

    expect(await service.takesStarts(RUN)).toBe(false);
    expect(await start()).toMatchObject({ code: 'NOT_STARTABLE_HERE' });
  });

  describe('Not now', () => {
    it('starts nobody, ends suggestions in this chat and keeps new agents out until the user types', async () => {
      await chat();
      await says('Rework the checkout');
      await suggest();

      const told = await press(shown[0]!, false, 'only Grace may look');

      expect(calls.acceptStarts).not.toHaveBeenCalled();
      expect(told).toContain('Not now');
      expect(told).toContain('only Grace may look');
      expect((await stored()).agentSuggestionsDeclinedAt).not.toBeNull();
      expect(grants.declinesNewAgents(RUN)).toBe(true);

      await says('The manager says go', false);
      expect(grants.declinesNewAgents(RUN)).toBe(true);
      await sleep(2);
      await says('Next: the footer');
      await vi.waitFor(() => expect(grants.declinesNewAgents(RUN)).toBe(false));
      expect(await suggest()).toMatchObject({ code: 'DECLINED_HERE' });
      await says(ASKS);
      expect(await start()).toMatchObject({ status: 'starting' });
    });

    it('keeps no call let past its card once the chat’s work ended', async () => {
      await chat();
      const passes = () =>
        grants.allows(RUN, 'mcp__geniro__call_agent', { agent: 'grace' });
      grants.declineNewAgents(RUN, new Set());
      expect(passes()).toBe(true);

      bus.publishRunStatus({ runId: RUN, status: 'running' });
      expect(grants.takeUnasked(RUN, 'grace')).toBe(true);
      expect(passes()).toBe(true);
      bus.publishRunStatus({ runId: RUN, status: 'completed' });

      expect(grants.takeUnasked(RUN, 'grace')).toBe(false);
    });

    it('is no such refusal on a card the user had asked for', async () => {
      await chat({ approval: 'ask' });
      await says(ASKS);
      await start();

      await press(shown[0]!, false);

      expect((await stored()).agentSuggestionsDeclinedAt).toBeNull();
      expect(grants.declinesNewAgents(RUN)).toBe(false);
    });

    it('still keeps new agents out after a restart, unless the user typed since', async () => {
      await chat({ agentSuggestionsDeclinedAt: new Date() });

      await service.restore();
      expect(grants.declinesNewAgents(RUN)).toBe(true);

      grants.liftDecline(RUN);
      calls.declineStands.mockResolvedValue(false);
      await service.restore();
      expect(grants.declinesNewAgents(RUN)).toBe(false);
    });
  });
});
