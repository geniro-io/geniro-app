import {
  defineConfig,
  EntityManager,
  MikroORM,
  SqlEntityRepository,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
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

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { AgentKind } from '../../runs/runs.types';
import { UsageEvent } from '../../stats/entity/usage-event.entity';
import { lostWhenClearedMidWrite } from '../__tests__/clear-while-writing';
import { readNodeSessions } from '../utils/node-sessions';
import { NodeStateDao } from './node-state.dao';

/**
 * Real-driver DAO spec (see item.dao.spec for the harness rationale): pins the
 * F39 agent-kind stamp — the terminal mirror resolves a HISTORICAL run's CLI
 * from this column, so it must round-trip and must survive later status
 * transitions that don't carry it.
 */
describe('NodeStateDao (in-memory sqlite)', () => {
  let orm: MikroORM;
  let dao: NodeStateDao;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState, UsageEvent],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    dao = new NodeStateDao(orm.em.fork());
  });

  it("keeps a member's status and the session it resumes by while another row of the run is written beside them", async () => {
    await dao.createPending('run-1', 'lead');
    const stored = () =>
      new NodeStateDao(orm.em.fork()).getByRunNode('run-1', 'lead');
    const statusAt = (turn: number): 'running' | 'completed' =>
      turn % 2 === 0 ? 'running' : 'completed';

    const lostStatuses = await lostWhenClearedMidWrite(
      () => orm.em.fork(),
      (em, turn) =>
        dao.setStatus('run-1', 'lead', { status: statusAt(turn) }, em),
      async (turn) => (await stored())?.status === statusAt(turn),
    );
    const lostSessions = await lostWhenClearedMidWrite(
      () => orm.em.fork(),
      (em, turn) => dao.saveSessionId('run-1', 'lead', `session-${turn}`, em),
      async (turn) => (await stored())?.agentSessionId === `session-${turn}`,
    );

    expect({ lostStatuses, lostSessions }).toEqual({
      lostStatuses: [],
      lostSessions: [],
    });
  });

  it('names only the runs whose given member holds a CLI session', async () => {
    await dao.saveSessionId('run-1', 'agent', 'session-1');
    await dao.setStatus('run-2', 'agent', { status: 'running' });
    await dao.saveSessionId('run-3', 'other', 'session-3');
    await dao.saveSessionId('run-4', 'agent', 'session-4');

    expect(
      [
        ...(await dao.runsWithSession(['run-1', 'run-2', 'run-3'], 'agent')),
      ].sort(),
    ).toEqual(['run-1']);
    expect(await dao.runsWithSession([], 'agent')).toEqual(new Set());
  });

  it('names each run with a member still running once', async () => {
    await dao.setStatus('run-1', 'a', { status: 'running' });
    await dao.setStatus('run-1', 'b', { status: 'running' });
    await dao.setStatus('run-2', 'a', { status: 'completed' });
    await dao.setStatus('run-3', 'a', { status: 'running' });

    expect((await dao.runIdsWithRunningMembers()).sort()).toEqual([
      'run-1',
      'run-3',
    ]);
  });

  it('stamps agentKind at the running transition and round-trips it', async () => {
    await dao.createPending('run-1', 'node-a');
    await dao.setStatus('run-1', 'node-a', {
      status: 'running',
      startedAt: 111,
      agentKind: 'cursor-agent',
    });

    const row = await dao.getByRunNode('run-1', 'node-a');
    expect(row?.status).toBe('running');
    expect(row?.agentKind).toBe('cursor-agent');
  });

  it('a later transition WITHOUT agentKind leaves the stamp untouched', async () => {
    await dao.setStatus('run-1', 'node-a', {
      status: 'running',
      agentKind: 'claude',
    });
    await dao.setStatus('run-1', 'node-a', { status: 'completed', endedAt: 5 });

    const row = await dao.getByRunNode('run-1', 'node-a');
    expect(row?.status).toBe('completed');
    expect(row?.agentKind).toBe('claude');
  });

  describe('the model stamp', () => {
    it('clears an old account conversation without erasing accumulated work or session history', async () => {
      await dao.createPending('run-1', 'root');
      await dao.saveSessionId('run-1', 'root', 'old-account');
      await dao.rememberContext('run-1', 'root', {
        contextTokens: 100,
        contextWindowTokens: 1_000,
      });
      await dao.rememberMetricsReading('run-1', 'root', '{"context":"old"}');
      await dao.rememberWork('run-1', 'root', 50, 2);
      await dao.clearConversation('run-1', 'root');
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'root',
      );
      expect(row).toMatchObject({
        agentSessionId: null,
        contextTokens: null,
        contextWindowTokens: null,
        lastMetricsReading: null,
        workedMs: 50,
        toolCalls: 2,
      });
      expect(readNodeSessions(row?.sessionIds ?? null)).toContain(
        'old-account',
      );
    });

    it('drops only the window of a member whose model changed', async () => {
      await dao.createPending('run-1', 'root');
      await dao.saveSessionId('run-1', 'root', 'session');
      await dao.rememberContext('run-1', 'root', {
        contextTokens: 100,
        contextWindowTokens: 1_000,
      });
      await dao.forgetWindow('run-1', 'root');
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'root',
      );
      expect(row).toMatchObject({
        agentSessionId: 'session',
        contextTokens: 100,
        contextWindowTokens: null,
      });
    });

    it('drops the old model’s stored breakdown and keeps the plan reading', async () => {
      await dao.createPending('run-1', 'root');
      await dao.rememberMetricsReading(
        'run-1',
        'root',
        '{"atSeq":3,"context":{"maxTokens":200000},"plan":{"windows":[]}}',
      );
      await dao.forgetWindow('run-1', 'root');
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'root',
      );
      expect(JSON.parse(row!.lastMetricsReading!)).toEqual({
        atSeq: 3,
        context: null,
        plan: { windows: [] },
      });
    });

    /** Read back through a FRESH fork, so the answer is the stored row. */
    const stored = (memberId: string): Promise<NodeState | null> =>
      new NodeStateDao(orm.em.fork()).getByRunNode('run-1', memberId);

    it('stamps the model on a row the transition CREATES', async () => {
      // `setStatus` accepted `model` and wrote it on neither path, so every
      // team member read back null — Stats filed all team spend under
      // "no model" and a chat export named none.
      await dao.setStatus('run-1', 'node-a', {
        status: 'running',
        agentKind: 'claude',
        model: 'claude-opus-5',
      });

      expect((await stored('node-a'))?.model).toBe('claude-opus-5');
    });

    it('stamps the model on the pending row a team start seeded', async () => {
      // The executor's own order: `createPending` at run start, the model at
      // the turn's running transition — the UPDATE path.
      await dao.createPending('run-1', 'node-a');
      await dao.setStatus('run-1', 'node-a', {
        status: 'running',
        agentKind: 'cursor-agent',
        model: 'kimi-k3',
      });

      expect((await stored('node-a'))?.model).toBe('kimi-k3');
    });

    it('a later transition WITHOUT a model leaves the stamp untouched', async () => {
      await dao.setStatus('run-1', 'node-a', {
        status: 'running',
        model: 'claude-opus-5',
      });
      await dao.setStatus('run-1', 'node-a', {
        status: 'completed',
        endedAt: 5,
      });

      expect((await stored('node-a'))?.model).toBe('claude-opus-5');
    });
  });

  it('a row created without a stamp reads null (the YAML-fallback marker)', async () => {
    await dao.createPending('run-1', 'node-a');
    const row = await dao.getByRunNode('run-1', 'node-a');
    expect(row?.agentKind).toBeNull();
  });

  describe('rememberContext', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('issues a single nativeUpdate against {runId, nodeId} and never reads or flushes', async () => {
      await dao.createPending('run-1', 'node-a');

      const nativeUpdateSpy = vi.spyOn(
        SqlEntityRepository.prototype,
        'nativeUpdate',
      );
      const findOneSpy = vi.spyOn(SqlEntityRepository.prototype, 'findOne');
      const flushSpy = vi.spyOn(EntityManager.prototype, 'flush');

      await dao.rememberContext('run-1', 'node-a', {
        contextTokens: 500,
        contextWindowTokens: 1000,
      });

      expect(nativeUpdateSpy).toHaveBeenCalledTimes(1);
      expect(nativeUpdateSpy).toHaveBeenCalledWith(
        { runId: 'run-1', memberId: 'node-a' },
        {
          contextTokens: 500,
          contextEstimated: null,
          contextWindowTokens: 1000,
        },
      );
      expect(findOneSpy).not.toHaveBeenCalled();
      expect(flushSpy).not.toHaveBeenCalled();

      // A fresh fork, not `dao`'s own: `nativeUpdate` writes past the identity
      // map, so re-reading through the same fork that ran `createPending`
      // would assert the cached entity rather than the row (see `retitle`'s
      // spec above for the same caveat on `RunDao`).
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.contextTokens).toBe(500);
      expect(row?.contextWindowTokens).toBe(1000);
    });

    it('marks a stand-in count as an estimate until a stated count replaces it', async () => {
      await dao.createPending('run-1', 'node-a');
      const read = () =>
        new NodeStateDao(orm.em.fork()).getByRunNode('run-1', 'node-a');

      await dao.rememberContext('run-1', 'node-a', {
        contextTokens: 500,
        contextWindowTokens: 1000,
        contextEstimated: true,
      });
      expect((await read())?.contextEstimated).toBe(true);

      await dao.rememberContext('run-1', 'node-a', {
        contextTokens: 700,
        contextWindowTokens: null,
      });
      expect((await read())?.contextEstimated).toBeNull();
    });

    it('a runId/nodeId pair with no row writes nothing and does not throw', async () => {
      await expect(
        dao.rememberContext('missing-run', 'missing-node', {
          contextTokens: 500,
          contextWindowTokens: 1000,
        }),
      ).resolves.toBeUndefined();

      const row = await dao.getByRunNode('missing-run', 'missing-node');
      expect(row).toBeNull();
    });

    it('a reading with NOTHING positive in it does not reach the database', async () => {
      await dao.createPending('run-1', 'node-a');
      await dao.rememberContext('run-1', 'node-a', {
        contextTokens: 500,
        contextWindowTokens: 1000,
      });

      const nativeUpdateSpy = vi.spyOn(
        SqlEntityRepository.prototype,
        'nativeUpdate',
      );
      // Neither half is a measurement — a zero count is what a turn that
      // measured nothing reports, and null is silence. Writing either would
      // erase the reading beside it, which is the whole reason this method
      // builds its patch field by field.
      await dao.rememberContext('run-1', 'node-a', {
        contextTokens: 0,
        contextWindowTokens: null,
      });

      expect(nativeUpdateSpy).not.toHaveBeenCalled();
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.contextTokens).toBe(500);
      expect(row?.contextWindowTokens).toBe(1000);
    });
  });

  describe('saveSessionId', () => {
    // `agentSessionId` is overwritten by every turn, and a member answers each
    // call in a conversation of its own — the history is the only record of
    // the earlier ones, which the polled-spend poll prices from.
    it('keeps every session the member has run in, not only the latest', async () => {
      await dao.saveSessionId('run-1', 'node-a', 'conv-1');
      await dao.saveSessionId('run-1', 'node-a', 'conv-2');
      await dao.saveSessionId('run-1', 'node-a', 'conv-1');

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.agentSessionId).toBe('conv-1');
      expect(readNodeSessions(row?.sessionIds ?? null)).toEqual([
        'conv-1',
        'conv-2',
      ]);
    });

    // Two calls to one member run in parallel and each saves its own session;
    // a read-then-write per save let the second drop the first — and that
    // conversation is then never priced, the saver never saving it again.
    it('loses neither session when two saves for one member land together', async () => {
      await dao.createPending('run-1', 'node-a');

      await Promise.all([
        dao.saveSessionId('run-1', 'node-a', 'conv-a'),
        dao.saveSessionId('run-1', 'node-a', 'conv-b'),
        dao.saveSessionId('run-1', 'node-a', 'conv-c'),
      ]);

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect([...readNodeSessions(row?.sessionIds ?? null)].sort()).toEqual([
        'conv-a',
        'conv-b',
        'conv-c',
      ]);
    });
  });

  describe('writePolledSpend', () => {
    const read = () =>
      new NodeStateDao(orm.em.fork()).getByRunNode('run-1', 'node-a');

    it('REPLACES the ledger and its totals rather than adding to them', async () => {
      // The ledger is the whole truth about the member's conversations, re-read
      // from the account each poll; an add would count a revised charge twice.
      await dao.createPending('run-1', 'node-a');

      await dao.writePolledSpend('run-1', 'node-a', {
        ledger: '{"conv-1":1}',
        cents: 50,
        events: 1,
      });
      await dao.writePolledSpend('run-1', 'node-a', {
        ledger: '{"conv-1":2}',
        cents: 30,
        events: 2,
      });

      const row = await read();
      expect(row?.polledSpend).toBe('{"conv-1":2}');
      expect(row?.polledCostCents).toBe(30);
      expect(row?.polledCostEvents).toBe(2);
    });

    it('writes nothing for a row that does not exist', async () => {
      await dao.writePolledSpend('missing-run', 'missing-node', {
        ledger: null,
        cents: 10,
        events: 1,
      });

      expect(
        await new NodeStateDao(orm.em.fork()).getByRunNode(
          'missing-run',
          'missing-node',
        ),
      ).toBeNull();
    });
  });

  describe('runIdsForAgent', () => {
    it('names the runs a member of the CLI is in, and those holding a bill from before a member moved off it', async () => {
      const move = (runId: string, agentKind: AgentKind) =>
        dao.setStatus(runId, 'lead', { status: 'running', agentKind });
      await move('on-cursor', AgentKind.CursorAgent);
      await move('never-cursor', AgentKind.Claude);
      await move('moved-off', AgentKind.CursorAgent);
      await dao.writePolledSpend('moved-off', 'lead', {
        ledger: '{"conv-1":1}',
        cents: 40,
        events: 1,
      });
      await move('moved-off', AgentKind.Claude);

      expect((await dao.runIdsForAgent(AgentKind.CursorAgent)).sort()).toEqual([
        'moved-off',
        'on-cursor',
      ]);
    });
  });

  describe('recordedTurnKinds', () => {
    it('answers the CLI the ledger recorded for each turn of the run, by seq', async () => {
      const em = orm.em.fork();
      const record = (
        runId: string,
        seq: number,
        agentKind: AgentKind | null,
      ) =>
        em.create(
          UsageEvent,
          { runId, seq, agentKind, occurredAt: new Date() },
          { partial: true },
        );
      record('run-1', 4, AgentKind.Claude);
      record('run-1', 9, AgentKind.CursorAgent);
      record('run-1', 11, null);
      record('run-2', 4, AgentKind.Codex);
      await em.flush();

      expect([...(await dao.recordedTurnKinds('run-1'))]).toEqual([
        [4, AgentKind.Claude],
        [9, AgentKind.CursorAgent],
      ]);
    });
  });

  describe('polledSharesForRuns', () => {
    it('answers only the priced members of the runs asked about', async () => {
      await dao.createPending('run-1', 'node-a');
      await dao.createPending('run-1', 'node-b');
      await dao.createPending('run-2', 'node-c');
      await dao.writePolledSpend('run-1', 'node-a', {
        ledger: null,
        cents: 40,
        events: 1,
      });
      await dao.writePolledSpend('run-2', 'node-c', {
        ledger: null,
        cents: 90,
        events: 1,
      });

      const shares = await new NodeStateDao(orm.em.fork()).polledSharesForRuns([
        'run-1',
      ]);

      expect(
        shares.map((share) => [
          share.runId,
          share.memberId,
          share.polledCostCents,
        ]),
      ).toEqual([['run-1', 'node-a', 40]]);
    });
  });

  describe('addPromptCacheWarmup', () => {
    it('counts each warm-up and sums its cost onto the member', async () => {
      await dao.createPending('run-1', 'lead');

      await dao.addPromptCacheWarmup('run-1', 'lead', 0.04);
      await dao.addPromptCacheWarmup('run-1', 'lead', 0.06);
      await dao.addPromptCacheWarmup('run-1', 'lead', null);

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'lead',
      );
      expect(row?.promptCacheWarmups).toBe(3);
      expect(row?.promptCacheWarmupCostUsd).toBeCloseTo(0.1, 9);
    });
  });

  describe('rememberWork', () => {
    it('SUMS across turns rather than replacing — the whole difference from rememberContext', async () => {
      // The one assertion that separates an accumulator from the last-write-wins
      // shape beside it: under a `data.workedMs = workedMs` writer this reads
      // 300/2 — the last turn's work reported as the member's whole history.
      await dao.createPending('run-1', 'node-a');

      await dao.rememberWork('run-1', 'node-a', 500, 3);
      await dao.rememberWork('run-1', 'node-a', 300, 2);

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.workedMs).toBe(800);
      expect(row?.toolCalls).toBe(5);
    });

    it('a turn reporting no timing leaves the time already counted alone', async () => {
      // Every ACP agent reports no duration, so this is the ordinary case rather
      // than a degenerate one: the tool count must still accumulate while the
      // clock stands, or a cursor member would show neither figure.
      await dao.createPending('run-1', 'node-a');
      await dao.rememberWork('run-1', 'node-a', 500, 3);

      await dao.rememberWork('run-1', 'node-a', null, 2);

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.workedMs).toBe(500);
      expect(row?.toolCalls).toBe(5);
    });

    it('leaves both figures null when the turn carries nothing positive', async () => {
      // Enters the early return. Null is "never measured" downstream, and the
      // panel omits an unmeasured figure — so a zero written here would draw
      // `0s · 0 tools` under an agent nobody timed.
      await dao.createPending('run-1', 'node-a');

      await dao.rememberWork('run-1', 'node-a', 0, 0);

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.workedMs).toBeNull();
      expect(row?.toolCalls).toBeNull();
    });

    it('writes nothing for a runId/nodeId pair with no row, and does not throw', async () => {
      await expect(
        dao.rememberWork('missing-run', 'missing-node', 500, 3),
      ).resolves.toBeUndefined();

      // "Writes nothing" is the claim, so read it back: a writer that CREATED
      // the row would resolve undefined just as quietly.
      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'missing-run',
        'missing-node',
      );
      expect(row).toBeNull();
    });

    it('is a real increment: an addition landing beside it is kept', async () => {
      // A read-modify-write reads 0, another writer adds 300, and the write of
      // 0 + 500 erases it — a figure short for good.
      await dao.createPending('run-1', 'node-a');
      // Land the other addition at the worst moment there is: inside any read
      // this write makes before it writes. A real increment makes none, and
      // the addition then lands after it instead.
      let added = false;
      const addBeside = async (): Promise<void> => {
        if (!added) {
          added = true;
          await new NodeStateDao(orm.em.fork()).rememberWork(
            'run-1',
            'node-a',
            300,
            null,
          );
        }
      };
      const findOne = SqlEntityRepository.prototype.findOne;
      const spy = vi
        .spyOn(SqlEntityRepository.prototype, 'findOne')
        .mockImplementation(async function (
          this: SqlEntityRepository<NodeState>,
          ...args: Parameters<typeof findOne>
        ) {
          const read = await findOne.apply(this, args);
          await addBeside();
          return read;
        } as typeof findOne);

      await dao.rememberWork('run-1', 'node-a', 500, 1, orm.em.fork());
      spy.mockRestore();
      await addBeside();

      const row = await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'node-a',
      );
      expect(row?.workedMs).toBe(800);
    });
  });

  describe('rememberAdjustments', () => {
    it("raises a member's card-held and unfinished time and never lowers them", async () => {
      await dao.createPending('run-1', 'eng');

      await dao.rememberAdjustments('run-1', 'eng', {
        heldMs: 7_200_000,
        unfinishedMs: 600_000,
      });
      await dao.rememberAdjustments('run-1', 'eng', {
        heldMs: 1_800_000,
        unfinishedMs: 100_000,
      });
      const row = (await new NodeStateDao(orm.em.fork()).getByRunNode(
        'run-1',
        'eng',
      ))!;
      expect(row.heldMs).toBe(7_200_000);
      expect(row.unfinishedMs).toBe(600_000);
    });
  });
});
