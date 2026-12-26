import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentAdapterRegistry } from '../../../agents/services/agent-adapter.registry';
import type { AnalysisBroker } from '../../../agents/services/analysis.broker';
import type { ChatWaterfallService } from '../../../agents/services/chat-waterfall.service';
import type { ItemCallIndexService } from '../../../agents/services/item-call-index.service';
import { PullRequestAfterDoneService } from '../../../agents/services/pull-request-after-done.service';
import { RunOutcomeHistoryService } from '../../../agents/services/run-outcome-history.service';
import {
  LIFECYCLE_READ_MARGIN_MS,
  type ThreadReaderService,
} from '../../../agents/services/thread-reader.service';
import { ThreadTimelineService } from '../../../agents/services/thread-timeline.service';
import {
  ReadTimeSpent,
  withReadBudget,
} from '../../../agents/utils/before-deadline';
import { TeamHistoryService } from '../../../stats/services/team-history.service';
import { TeamStatsService } from '../../../stats/services/team-stats.service';
import type { McpCallContext } from '../../mcp.types';
import { ReadAnalyzedThreadTool } from './read-analyzed-thread.tool';

const START = 1_000_000;
const DEADLINE = START + 100;

/** A dependency whose every method is recorded with the time it began; `slow` ones answer that many ms later. */
function recorder(
  answers: Record<string, unknown> = {},
  slow: Record<string, number> = {},
  sync: Record<string, unknown> = {},
) {
  const calls: { method: string; at: number }[] = [];
  const target = new Proxy(
    {},
    {
      get: (_held, method) => {
        if (typeof method !== 'string' || method === 'then') {
          return undefined;
        }
        if (method in sync) {
          return () => sync[method];
        }
        return async () => {
          calls.push({ method, at: Date.now() });
          const ms = slow[method];
          if (ms !== undefined) {
            await new Promise((resolve) => {
              setTimeout(resolve, ms);
            });
          }
          return method in answers ? answers[method] : [];
        };
      },
    },
  );
  return { target, calls };
}

const em = { fork: () => ({}) } as never;

/** `read` inside a tool call's budget, run to its end and two seconds past it. */
async function settled(read: () => Promise<unknown>) {
  let failure: unknown = null;
  let endedAt: number | null = null;
  const ending = withReadBudget(DEADLINE, read).then(
    () => {
      endedAt = Date.now();
    },
    (error: unknown) => {
      failure = error;
      endedAt = Date.now();
    },
  );
  await vi.advanceTimersByTimeAsync(2_000);
  await ending;
  return { failure, endedAt };
}

describe('a read_analyzed_thread call starts no read past its deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
      now: START,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops a thread timeline after a fold that crossed the deadline, before the call index and the tool-call times', async () => {
    const waterfall = recorder(
      {
        fold: {
          from: new Date(START).toISOString(),
          to: new Date(START).toISOString(),
          turns: [],
          calls: [],
          waits: [],
          working: false,
        },
      },
      { fold: 200 },
    );
    const items = recorder();
    const calls = recorder({}, {}, { stampEpochOf: 0 });
    const timelines = new ThreadTimelineService(
      em,
      waterfall.target as ChatWaterfallService,
      items.target as never,
      calls.target as ItemCallIndexService,
    );

    const { failure } = await settled(() => timelines.read('r1', 5, false));

    expect(failure).toBeInstanceOf(ReadTimeSpent);
    expect(waterfall.calls).toEqual([{ method: 'fold', at: START }]);
    expect(calls.calls).toEqual([]);
    expect(items.calls).toEqual([]);
  });

  it('stops a run’s outcome history after a slow outcome read, before its question cards', async () => {
    const items = recorder({}, { rowsOfKinds: 200 });
    const outcomes = new RunOutcomeHistoryService(
      em,
      items.target as never,
      {
        all: () => new Map(),
      } as unknown as AgentAdapterRegistry,
    );

    const { failure } = await settled(() => outcomes.read('r1', 5));

    expect(failure).toBeInstanceOf(ReadTimeSpent);
    expect(items.calls).toEqual([{ method: 'rowsOfKinds', at: START }]);
  });

  it('stops a team population after a slow thread list, before its usage and worked time', async () => {
    const activity = recorder(
      { threadRowsBySlug: [{ runId: 'r1' }] },
      { threadRowsBySlug: 200 },
    );
    const usage = recorder();
    const wallTurns = recorder();
    const other = () => recorder().target as never;
    const stats = new TeamStatsService(
      em,
      activity.target as never,
      usage.target as never,
      other(),
      other(),
      other(),
      wallTurns.target as never,
      other(),
      other(),
      other(),
      other(),
      other(),
      other(),
      other(),
      other(),
    );

    const { failure } = await settled(() => stats.population('team'));

    expect(failure).toBeInstanceOf(ReadTimeSpent);
    expect(activity.calls).toEqual([{ method: 'threadRowsBySlug', at: START }]);
    expect(usage.calls).toEqual([]);
    expect(wallTurns.calls).toEqual([]);
  });

  it('stops the other runs of view=runs after a slow run list, before their totals', async () => {
    const runs = recorder(
      {
        newestTeamRuns: [
          { id: 'r2', title: 'Other', createdAt: new Date(START) },
        ],
      },
      { newestTeamRuns: 200 },
    );
    const stats = recorder();
    const other = () => recorder().target as never;
    const history = new TeamHistoryService(
      em,
      other(),
      other(),
      other(),
      other(),
      other(),
      runs.target as never,
      other(),
      stats.target as never,
      other(),
      other(),
    );

    const { failure } = await settled(() =>
      history.otherRuns('team', { analysedRunIds: [] }),
    );

    expect(failure).toBeInstanceOf(ReadTimeSpent);
    expect(runs.calls).toEqual([{ method: 'newestTeamRuns', at: START }]);
    expect(stats.calls).toEqual([]);
  });

  it('stops view=pr’s look for a pull request a run links to after a slow search, before its done marks and its life', async () => {
    const search = recorder(
      {
        runRowsMatching: [
          {
            seq: 3,
            memberId: 'dev',
            createdAt: new Date(START),
            text: 'see https://github.com/acme/app/pull/7',
          },
        ],
      },
      { runRowsMatching: 200 },
    );
    const lifecycles = recorder();
    const lives = new PullRequestAfterDoneService(
      search.target as never,
      lifecycles.target as never,
    );

    const { failure } = await settled(() =>
      lives.mentioned(
        {
          run: { id: 'r1', pullRequests: null, touchedPullRequests: null },
          snapshotSeq: 10,
          outcomes: [],
        },
        { number: 7 },
        START + 60_000,
      ),
    );

    expect(failure).toBeInstanceOf(ReadTimeSpent);
    expect(search.calls).toEqual([{ method: 'runRowsMatching', at: START }]);
    expect(lifecycles.calls).toEqual([]);
  });

  it('refuses a read the tool would start after its read deadline, while the answer’s grace still runs', async () => {
    const slowTurn = LIFECYCLE_READ_MARGIN_MS / 8;
    const analysis = {
      turnOf: async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 100 + slowTurn);
        });
        return {
          analysisRunId: 'analysis',
          sourceRunId: 'source',
          snapshotSeq: 9,
          sourceWorking: false,
        };
      },
    } as unknown as AnalysisBroker;
    const threads = recorder({}, {}, { readDeadline: DEADLINE });
    const other = () => recorder().target as never;
    const tool = new ReadAnalyzedThreadTool(
      analysis,
      threads.target as ThreadReaderService,
      other(),
      other(),
      other(),
      other(),
    );

    const answering = tool.call(tool.name, { view: 'history' }, {
      runId: 'analysis',
      memberId: 'agent',
    } as McpCallContext);
    await vi.advanceTimersByTimeAsync(2_000);
    const result = await answering;

    expect(result.content[0]?.text).toContain('READ_TIME_SPENT');
    expect(result.noteThenJson).toBe(true);
    expect(threads.calls).toEqual([]);
  });
});
