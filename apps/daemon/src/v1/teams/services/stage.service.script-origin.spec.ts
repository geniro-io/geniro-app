import type { EntityManager } from '@mikro-orm/sqlite';
import { Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import type {
  RunStatusEvent,
  RunWire,
  StageChangePayload,
} from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { GoalsService } from '../../agents/services/goals.service';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import type { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { MonitorRegistry } from '../../agents/services/monitor.registry';
import { RunWriteQueue } from '../../agents/services/run-write.queue';
import { member, teamOf } from '../__tests__/team-builders';
import type { TeamStage } from '../teams.types';
import type { RunTeamService } from './run-team.service';
import { StageService } from './stage.service';

const STAGES: TeamStage[] = [
  {
    id: 'investigation',
    title: 'Investigation',
    goal: 'cause known',
    next: ['fix'],
  },
  { id: 'fix', title: 'Fix', goal: 'fixed', next: ['review'] },
  { id: 'review', title: 'Review', goal: 'approved' },
];

const AGENT = { kind: 'agent', nodeId: 'lead' } as const;

interface Harness {
  service: StageService;
  rows: { seq: number; payload: StageChangePayload }[];
  announced: RunStatusEvent[];
}

/** The run's stage rows and column, in memory, as StageService reads and writes them. */
function setUp(): Harness {
  const harness: Harness = {
    service: undefined as unknown as StageService,
    rows: [],
    announced: [],
  };
  const run = { stageProgress: null as string | null, teamId: 'dev-team' };
  let seq = 0;
  const em = {
    fork: () => em,
    clear: () => undefined,
  } as unknown as EntityManager;
  const itemDao = {
    newestRowsOfKinds: async () => [],
    stageChangeRows: async () =>
      harness.rows.map((row) => ({
        seq: row.seq,
        payload: JSON.stringify(row.payload),
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, row.seq)),
      })),
    create: async (data: { seq: number; payload: string }) => {
      harness.rows.push({
        seq: data.seq,
        payload: JSON.parse(data.payload) as StageChangePayload,
      });
      return {
        id: `item-${data.seq}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, data.seq)),
      };
    },
  } as unknown as ItemDao;
  const runDao = {
    getById: async () => ({
      id: 'run-1',
      ...run,
      teamSnapshot: null,
      archivedAt: null,
      resetWakes: null,
    }),
    updateWithoutActivity: async (
      _id: string,
      data: { stageProgress: string },
    ) => {
      run.stageProgress = data.stageProgress;
    },
  } as unknown as RunDao;
  const seqs = {
    reserve: async () => (seq += 1),
    settle: () => undefined,
  } as unknown as ItemSeqAllocator;
  const calls = { inCallOf: async () => '' } as unknown as ItemCallIndexService;
  const bus = {
    publish: () => undefined,
    publishRunStatus: (event: RunStatusEvent) => {
      if (event.stages !== undefined) {
        harness.announced.push(event);
      }
    },
    announceRowWritten: () => undefined,
    allDeleted: () => new Subject<string>().asObservable(),
    allChanged: () => new Subject<RunWire[]>().asObservable(),
  } as unknown as AgentEventBus;
  const team = teamOf([member('lead')], { triggers: [], stages: STAGES });
  const runTeams = { teamOf: async () => team } as unknown as RunTeamService;
  harness.service = new StageService(
    em,
    runDao,
    itemDao,
    seqs,
    calls,
    bus,
    runTeams,
    new RunWriteQueue(),
    { isRunning: () => false } as unknown as MonitorRegistry,
    { list: async () => [] } as unknown as GoalsService,
  );
  harness.service.onModuleInit();
  return harness;
}

const COMPLETE = {
  action: 'complete',
  stage: 'investigation',
  next: 'fix',
  text: 'found it',
} as const;

describe('StageService.move stamps the stage_change row a script call writes', () => {
  it('writes the origin it is given on the top level of the row', async () => {
    const h = setUp();

    const result = await h.service.move('run-1', COMPLETE, AGENT, {
      origin: { scriptCallId: 'toolu_execute_1#2' },
    });

    expect(result.ok).toBe(true);
    expect(h.rows[0]!.payload).toMatchObject({
      action: 'complete',
      stageId: 'investigation',
      scriptCallId: 'toolu_execute_1#2',
    });
  });

  it('writes a move made without an origin, as a user move is, with no scriptCallId', async () => {
    const h = setUp();

    const result = await h.service.move('run-1', COMPLETE, AGENT);

    expect(result.ok).toBe(true);
    expect(h.rows[0]!.payload).toMatchObject({
      action: 'complete',
      stageId: 'investigation',
    });
    expect(h.rows[0]!.payload).not.toHaveProperty('scriptCallId');
  });
});
