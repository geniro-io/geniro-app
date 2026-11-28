import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ItemDao } from '../../v1/agents/dao/item.dao';
import { NodeStateDao } from '../../v1/agents/dao/node-state.dao';
import { RunDao } from '../../v1/agents/dao/run.dao';
import { ChatWaterfallService } from '../../v1/agents/services/chat-waterfall.service';
import type { PolledSpendService } from '../../v1/agents/services/polled-spend.service';
import type { RunKindRowsCache } from '../../v1/agents/services/run-kind-rows.cache';
import { readPendingQuestion } from '../../v1/agents/utils/pending-question';
import { commandCenterDb } from '../../v1/command-center/__tests__/command-center-db';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { readTeamSnapshot } from '../../v1/teams/utils/team-snapshot';
import {
  type StandScenarioName,
  standScenariosFrom,
  StandScenariosSeeder,
} from './stand-scenarios.seeder';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

const PREFIX = 'seed-fixture-stand-';
const THREAD = `${PREFIX}waiting-thread`;
const MANAGER = `${PREFIX}command-center`;
const LONG = `${PREFIX}long-transcript`;

function textOf(item: Item): string {
  return (JSON.parse(item.payload) as { text: string }).text;
}

describe('standScenariosFrom', () => {
  it('names no scenario while the variable is unset or blank', () => {
    expect(standScenariosFrom(undefined)).toEqual([]);
    expect(standScenariosFrom('')).toEqual([]);
    expect(standScenariosFrom(' , ')).toEqual([]);
  });

  it('reads a comma list in the known order, each name once', () => {
    expect(standScenariosFrom('long-transcript,waiting-question')).toEqual([
      'waiting-question',
      'long-transcript',
    ]);
    expect(standScenariosFrom('waiting-question, waiting-question')).toEqual([
      'waiting-question',
    ]);
  });

  it('reads all as every scenario', () => {
    expect(standScenariosFrom('all')).toEqual([
      'waiting-question',
      'long-transcript',
      'waterfall-figures',
    ]);
  });

  it('sends working-threads to the stand boot, which needs a live daemon', () => {
    expect(() => standScenariosFrom('long-transcript,working-threads')).toThrow(
      /needs a live daemon[\s\S]*boot\.mjs/,
    );
  });

  it('refuses an unknown name and names the known ones', () => {
    expect(() => standScenariosFrom('waiting-questoin')).toThrow(
      /"waiting-questoin"[\s\S]*waiting-question, long-transcript/,
    );
  });
});

describe('StandScenariosSeeder', () => {
  let db: Db;

  beforeEach(async () => {
    db = await commandCenterDb();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  async function seed(scenarios: readonly StandScenarioName[]): Promise<void> {
    const em = db.em.fork();
    await new StandScenariosSeeder().run(em, { scenarios });
    await em.flush();
  }

  async function standRunIds(): Promise<string[]> {
    const runs = await db.em.fork().find(Run, {
      id: { $like: `${PREFIX}%` },
    });
    return runs.map((run) => run.id).sort();
  }

  async function itemsOf(runId: string): Promise<Item[]> {
    return db.em.fork().find(Item, { runId }, { orderBy: { seq: 'asc' } });
  }

  it('writes no stand row when no scenario is named', async () => {
    await seed([]);

    expect(await standRunIds()).toEqual([]);
  });

  describe('waiting-question', () => {
    it('writes a chat waiting on an answer that a boot can take back', async () => {
      await seed(['waiting-question']);

      const thread = await db.em.fork().findOneOrFail(Run, { id: THREAD });
      expect(thread).toMatchObject({ teamId: null, archivedAt: null });
      const snapshot = readPendingQuestion(thread.pendingQuestion);
      expect(snapshot).toMatchObject({
        kind: 'question',
        title: null,
        questions: [
          expect.objectContaining({
            question: 'Which fix should the login redirect take?',
          }),
          expect.objectContaining({
            question: 'Should the fix cover sign-in on paired devices too?',
          }),
        ],
      });

      const request = (await itemsOf(THREAD)).find(
        (item) => item.kind === 'approval_request',
      );
      const payload = JSON.parse(request?.payload ?? 'null') as {
        id: string;
        toolName: string;
        questions: { question: string }[];
      };
      expect(snapshot).toMatchObject({ requestId: payload.id });
      expect(payload.toolName).toBe('ask_user_question');
      expect(payload.questions).toHaveLength(2);
    });

    it('puts the thread on the manager roster, so a boot relays its question', async () => {
      await seed(['waiting-question']);

      const row = await db.em.fork().findOne(CommandCenterRosterEntry, {
        threadRunId: THREAD,
      });
      expect(row).toMatchObject({ managerRunId: MANAGER, leftAt: null });
    });

    it('writes the command center manager beside it, with no relay row of its own', async () => {
      await seed(['waiting-question']);

      const manager = await db.em.fork().findOneOrFail(Run, { id: MANAGER });
      expect(manager.commandCenter).toBe(true);
      const kinds = (await itemsOf(MANAGER)).map((item) => item.kind);
      expect(kinds).not.toContain('approval_request');
    });
  });

  describe('long-transcript', () => {
    it('writes several hundred rows, long replies among them, ending on a short reply', async () => {
      await seed(['long-transcript']);

      const rows = await itemsOf(LONG);
      expect(rows.length).toBeGreaterThanOrEqual(400);
      expect(new Set(rows.map((row) => row.kind))).toEqual(
        new Set(['message', 'tool_call', 'tool_result', 'turn_complete']),
      );
      const messages = rows.filter((row) => row.kind === 'message');
      expect(
        Math.max(...messages.map((row) => textOf(row).length)),
      ).toBeGreaterThan(1000);
      const last = messages.at(-1);
      expect(last?.role).toBe('assistant');
      expect(textOf(last as Item).length).toBeLessThan(200);
    });
  });

  it('replaces its rows on a second seed rather than doubling them', async () => {
    const scenarios: StandScenarioName[] = [
      'waiting-question',
      'long-transcript',
    ];
    await seed(scenarios);
    const runIds = await standRunIds();
    const kinds = (await itemsOf(LONG)).map((row) => row.kind);

    await seed(scenarios);

    expect(await standRunIds()).toEqual(runIds);
    expect((await itemsOf(LONG)).map((row) => row.kind)).toEqual(kinds);
  });

  describe('waterfall-figures', () => {
    const RUN = `${PREFIX}waterfall`;

    async function startOf(): Promise<number> {
      const run = await db.em.fork().findOneOrFail(Run, { id: RUN });
      return run.createdAt.getTime();
    }

    function find(
      kind: Item['kind'],
      match: Record<string, unknown>,
      rows: Item[],
    ): Item {
      const found = rows.find(
        (row) =>
          row.kind === kind &&
          Object.entries(match).every(
            ([key, value]) =>
              (JSON.parse(row.payload) as Record<string, unknown>)[key] ===
              value,
          ),
      );
      if (found === undefined) {
        throw new Error(`no ${kind} row matching ${JSON.stringify(match)}`);
      }
      return found;
    }

    it('writes one completed team run whose members are the lead, a builder and a reviewer', async () => {
      await seed(['waterfall-figures']);

      const run = await db.em.fork().findOneOrFail(Run, { id: RUN });
      expect(run).toMatchObject({
        status: 'completed',
        teamId: 'stand-waterfall-team',
        agentKind: null,
        approval: null,
      });
      expect(
        readTeamSnapshot(run.teamSnapshot)?.members.map((member) => member.id),
      ).toEqual(['lead', 'builder', 'reviewer']);
      expect(run.teamBaseSnapshot).toBe(run.teamSnapshot);

      const states = await db.em
        .fork()
        .find(NodeState, { runId: RUN }, { orderBy: { memberId: 'asc' } });
      expect(states.map((state) => [state.memberId, state.agentKind])).toEqual([
        ['builder', 'claude'],
        ['lead', 'claude'],
        ['reviewer', 'claude'],
      ]);
      expect(states.find((state) => state.memberId === 'lead')).toMatchObject({
        promptCacheWarmups: 1,
        promptCacheWarmupCostUsd: 0.05,
      });
    });

    it('puts four approval cards on the transcript, each answered by its own verdict', async () => {
      await seed(['waterfall-figures']);

      const start = await startOf();
      const rows = await itemsOf(RUN);
      const minutes = (row: Item): number =>
        Math.round((row.createdAt.getTime() - start) / 60_000);
      const cards = rows
        .filter((row) => row.kind === 'approval_request')
        .map((request) => {
          const id = (JSON.parse(request.payload) as { id: string }).id;
          return {
            id,
            memberId: request.memberId,
            asked: minutes(request),
            answered: minutes(find('approval_verdict', { id }, rows)),
          };
        });

      expect(cards).toEqual([
        { id: 'stand-wf-card-1', memberId: 'lead', asked: 30, answered: 210 },
        {
          id: 'stand-wf-card-4',
          memberId: 'builder',
          asked: 80,
          answered: 110,
        },
        { id: 'stand-wf-card-2', memberId: 'lead', asked: 180, answered: 225 },
        { id: 'stand-wf-card-3', memberId: 'lead', asked: 360, answered: 380 },
      ]);
    });

    it('stamps each row with the call it is drawn in, as the insert seam does', async () => {
      await seed(['waterfall-figures']);

      const rows = await itemsOf(RUN);
      expect(
        find(
          'status',
          { nodeId: 'builder', status: 'running', callId: 'call-2' },
          rows,
        ).inCall,
      ).toBe('call-2');
      expect(find('turn_complete', { callId: 'call-1' }, rows).inCall).toBe(
        'call-1',
      );
      expect(find('call_result', { callId: 'call-3' }, rows).inCall).toBe(
        'call-3',
      );
      expect(find('tool_call', { id: 'lead-read-1' }, rows).inCall).toBe('');
      expect(
        find('approval_request', { id: 'stand-wf-card-4' }, rows).inCall,
      ).toBe('');
    });

    it('writes the failed attempt and the cancelled turn with their own usage', async () => {
      await seed(['waterfall-figures']);
      const rows = await itemsOf(RUN);

      expect(find('error', { callId: 'call-3' }, rows)).toMatchObject({
        memberId: 'builder',
      });
      expect(
        JSON.parse(find('error', { callId: 'call-3' }, rows).payload),
      ).toMatchObject({
        usage: { costUsd: 0.7, durationMs: 1_200_000 },
      });
      const cancelled = find('turn_cancelled', {}, rows);
      expect(cancelled).toMatchObject({ memberId: 'reviewer' });
      expect(JSON.parse(cancelled.payload)).toEqual({
        usage: { costUsd: 0.3, durationMs: 600_000 },
      });
    });

    it('folds into the spans the popup draws', async () => {
      await seed(['waterfall-figures']);

      const waterfall = new ChatWaterfallService(
        db.em,
        new ItemDao(db.em),
        new NodeStateDao(db.em),
        new RunDao(db.em),
        { pollsSpend: () => false } as unknown as PolledSpendService,
        {
          rowsOf: async (runId: string, kinds: readonly string[]) =>
            (await itemsOf(runId))
              .filter((row) => kinds.includes(row.kind))
              .map((row) => ({
                seq: row.seq,
                kind: row.kind,
                memberId: row.memberId,
                payload: row.payload,
                createdAt: row.createdAt,
              })),
        } as unknown as RunKindRowsCache,
      );
      const wire = await waterfall.read(RUN);

      expect(
        wire.waits.map((wait) => [wait.memberId, wait.durationMs / 60_000]),
      ).toEqual([
        ['builder', 30],
        ['lead', 180],
        ['lead', 45],
        ['lead', 20],
      ]);
      expect(wire.turns).toHaveLength(8);
      expect(
        wire.turns
          .filter((turn) => turn.outcome !== 'completed')
          .map((turn) => [
            turn.memberId,
            turn.callId,
            turn.outcome,
            turn.costUsd,
          ]),
      ).toEqual([
        ['builder', 'call-3', 'failed', 0.7],
        ['reviewer', null, 'cancelled', 0.3],
      ]);
      expect(wire.calls.map((call) => [call.callId, call.status])).toEqual([
        ['call-1', 'ok'],
        ['call-2', 'ok'],
        ['call-4', 'ok'],
        ['call-3', 'error'],
      ]);
      expect(wire.lanes.map((lane) => [lane.memberId, lane.turns])).toEqual(
        expect.arrayContaining([
          ['lead', 3],
          ['builder', 3],
          ['reviewer', 2],
        ]),
      );

      const minutes = (ms: number | null | undefined): number | null =>
        ms === null || ms === undefined ? null : ms / 60_000;
      expect(wire.totals.costUsd).toBeCloseTo(7.05, 5);
      expect(
        wire.lanes.map((lane) => [lane.memberId, lane.costUsd?.toFixed(2)]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', '1.75'],
          ['builder', '4.20'],
          ['reviewer', '1.10'],
        ]),
      );
      expect(minutes(wire.totals.workedMs)).toBe(255);
      expect(minutes(wire.waitedOnUserMs)).toBe(275);
      expect(
        wire.turns.map((turn) => [
          turn.memberId,
          turn.callId,
          minutes(turn.durationMs),
          minutes(turn.workedMs),
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', null, 240, 45],
          ['builder', 'call-1', 60, 60],
          ['builder', 'call-2', 60, 30],
          ['builder', 'call-3', 20, 20],
          ['reviewer', 'call-4', 40, 40],
          ['reviewer', null, 10, 10],
        ]),
      );
    });

    it('replaces its member rows on a second seed rather than doubling them', async () => {
      await seed(['waterfall-figures']);
      const rowsAfterFirst = (await itemsOf(RUN)).length;

      await seed(['waterfall-figures']);

      expect(await db.em.fork().count(NodeState, { runId: RUN })).toBe(3);
      expect((await itemsOf(RUN)).length).toBe(rowsAfterFirst);
    });
  });
});
