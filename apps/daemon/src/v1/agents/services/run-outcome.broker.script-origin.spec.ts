import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

import type { Run } from '../../runs/entity/run.entity';
import type {
  ItemWire,
  RunOutcomeInput,
  RunOutcomePayload,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import type { ChatArtifactsService } from './chat-artifacts.service';
import { GoalWritersBroker } from './goal-writers.broker';
import type { PullRequestCaptureService } from './pull-request-capture.service';
import { RunOutcomeBroker, type RunOutcomeSink } from './run-outcome.broker';
import { RunOutcomeHistoryService } from './run-outcome-history.service';

const PR_URL = 'https://github.com/acme/platform/pull/87';

type RunColumns = Pick<
  Run,
  | 'teamId'
  | 'pullRequests'
  | 'touchedPullRequests'
  | 'runOutcomes'
  | 'goals'
  | 'threadOutcome'
>;

interface Harness {
  broker: RunOutcomeBroker;
  rows: { memberId: string | null; kind: string; payload: RunOutcomePayload }[];
  run: RunColumns | null;
  /** Each announce asked of the capture pass: the column as it stood then. */
  announced: (string | null)[];
  approvals: { payload: unknown }[];
  reads: { kinds: string[]; range: unknown }[];
  failColumnWrite: boolean;
  /** The artifact ids the run's page listing holds. */
  pages: string[];
  /** What reading the listing throws, if anything. */
  listingError: Error | null;
  listingReads: number;
}

function setUp(): Harness {
  const harness: Harness = {
    broker: undefined as unknown as RunOutcomeBroker,
    rows: [],
    run: {
      teamId: 'dev-team',
      pullRequests: JSON.stringify([
        { owner: 'acme', repo: 'platform', number: 87, url: PR_URL, seq: 2 },
      ]),
      touchedPullRequests: null,
      runOutcomes: null,
      goals: null,
      threadOutcome: null,
    },
    announced: [],
    approvals: [],
    reads: [],
    failColumnWrite: false,
    pages: [],
    listingError: null,
    listingReads: 0,
  };
  const em = { fork: () => em } as unknown as EntityManager;
  const itemDao = {
    rowsOfKinds: async (
      _runId: string,
      kinds: readonly string[],
      range: unknown,
    ) => {
      harness.reads.push({ kinds: [...kinds], range });
      // As the table hands them back: `Item.payload` is the column's JSON text.
      if (kinds.includes('run_outcome')) {
        return harness.rows.map((row, at) => ({
          seq: 101 + at,
          payload: JSON.stringify(row.payload),
          createdAt: new Date('2026-10-27T09:00:00.000Z'),
        }));
      }
      return harness.approvals.map((row) => ({
        payload: JSON.stringify(row.payload),
      }));
    },
  } as unknown as ItemDao;
  const runDao = {
    getById: async () => (harness.run === null ? null : { ...harness.run }),
    outcomeContextOf: async () =>
      harness.run === null ? null : { ...harness.run },
    updateWithoutActivity: async (_id: string, data: Partial<Run>) => {
      if (harness.failColumnWrite) {
        throw new Error('database is locked');
      }
      Object.assign(harness.run ?? {}, data);
    },
  } as unknown as RunDao;
  // Two CLIs' question tools, so the count is shown to follow each adapter's
  // own name rather than one CLI's.
  const adapters = {
    all: () =>
      new Map([
        [
          'claude',
          { getConfig: () => ({ questionToolName: 'AskUserQuestion' }) },
        ],
        [
          'cursor-agent',
          { getConfig: () => ({ questionToolName: 'cursor/ask_question' }) },
        ],
        ['other', { getConfig: () => ({ questionToolName: null }) }],
      ]),
  } as unknown as AgentAdapterRegistry;
  const captures = {
    announceOutcome: async () => {
      harness.announced.push(harness.run?.runOutcomes ?? null);
    },
  } as unknown as PullRequestCaptureService;
  harness.broker = new RunOutcomeBroker(
    em,
    runDao,
    new RunOutcomeHistoryService(em, itemDao, adapters),
    captures,
    new AgentEventBus(),
    {
      read: async () => {
        harness.listingReads += 1;
        if (harness.listingError !== null) {
          throw harness.listingError;
        }
        return {
          artifacts: harness.pages.map((artifactId) => ({ artifactId })),
        };
      },
    } as unknown as ChatArtifactsService,
    new GoalWritersBroker(),
  );
  return harness;
}

function sinkFor(harness: Harness): RunOutcomeSink {
  return {
    persistItem: async (memberId, kind, _role, payload) => {
      harness.rows.push({
        memberId,
        kind,
        payload: payload as RunOutcomePayload,
      });
      return {
        seq: 100 + harness.rows.length,
        createdAt: `2026-12-04T12:00:0${harness.rows.length}.000Z`,
      } as ItemWire;
    },
    recorder: (caller) => {
      const [memberId, conversationId] = caller.split('/');
      return {
        memberId: memberId!,
        conversationId: conversationId ?? null,
        callId: conversationId === undefined ? null : `call-${conversationId}`,
      };
    },
  };
}

const INPUT: RunOutcomeInput = {
  prNumber: 87,
  prUrl: PR_URL,
  draft: true,
  reviewRounds: 0,
  acceptance: 'not_yet',
  summary: null,
};

describe('RunOutcomeBroker stamps the outcome rows a script call writes', () => {
  it('writes the origin it is given on the pull-request outcome row as its scriptCallId', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.record('run-1', 'manager', 'manager', INPUT, {
      scriptCallId: 'x1#4',
    });

    expect(harness.rows[0]?.kind).toBe('run_outcome');
    expect(harness.rows[0]?.payload).toMatchObject({
      prNumber: 87,
      scriptCallId: 'x1#4',
    });
  });

  it('writes no scriptCallId on a pull-request outcome recorded outside any script', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.record('run-1', 'manager', 'manager', INPUT);

    expect(harness.rows[0]?.payload).toMatchObject({ prNumber: 87 });
    expect(harness.rows[0]?.payload).not.toHaveProperty('scriptCallId');
  });

  it('writes the origin it is given on the thread outcome row as its scriptCallId', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    await harness.broker.recordThread(
      'run-1',
      'agent',
      'agent',
      {
        kind: 'partial',
        summary: 'Export works; the README is still open.',
        needsYou: null,
        mainPage: null,
      },
      { scriptCallId: 'x1#5' },
    );

    expect(harness.rows[0]?.kind).toBe('thread_outcome');
    expect(harness.rows[0]?.payload).toMatchObject({
      kind: 'partial',
      scriptCallId: 'x1#5',
    });
  });

  it('writes no scriptCallId on a thread outcome recorded outside any script', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    await harness.broker.recordThread('run-1', 'agent', 'agent', {
      kind: 'partial',
      summary: 'Export works; the README is still open.',
      needsYou: null,
      mainPage: null,
    });

    expect(harness.rows[0]?.payload).toMatchObject({ kind: 'partial' });
    expect(harness.rows[0]?.payload).not.toHaveProperty('scriptCallId');
  });
});
