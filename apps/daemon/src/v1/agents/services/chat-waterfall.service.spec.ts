import type { EntityManager } from '@mikro-orm/sqlite';
import { NotFoundException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import { RunWaterfallWireSchema } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { NodeStateDao } from '../dao/node-state.dao';
import type { RunDao } from '../dao/run.dao';
import type { ToolUsageGroup } from '../utils/tool-usage';
import { ChatWaterfallService } from './chat-waterfall.service';
import type { PolledSpendService } from './polled-spend.service';
import type { RunKindRowsCache } from './run-kind-rows.cache';

interface StoredRow {
  seq: number;
  kind: string;
  memberId: string | null;
  payload: unknown;
  secondsIn: number;
  inCall?: string | null;
}

const T0 = Date.parse('2026-09-07T12:00:00.000Z');
const at = (secondsIn: number): Date => new Date(T0 + secondsIn * 1000);
const iso = (secondsIn: number): string => at(secondsIn).toISOString();

function row(
  seq: number,
  kind: string,
  payload: unknown,
  secondsIn: number,
  memberId: string | null = null,
): StoredRow {
  return { seq, kind, memberId, payload, secondsIn };
}

interface NodeStateStub {
  memberId: string;
  agentKind: string | null;
  polledCostCents?: number | null;
  polledCostEvents?: number | null;
  promptCacheWarmupCostUsd?: number;
}

let payloadReads: string[][] = [];

function build(
  rows: StoredRow[],
  options: {
    runExists?: boolean;
    status?: string;
    agentKind?: string | null;
    teamId?: string | null;
    polledCostCents?: number | null;
    polledCostEvents?: number | null;
    nodeStates?: NodeStateStub[];
    toolUsage?: ToolUsageGroup[];
    teamSnapshot?: string | null;
    recordedKinds?: Record<number, string>;
  } = {},
) {
  const {
    runExists = true,
    status = 'completed',
    agentKind = 'claude',
    teamId = null,
    polledCostCents = null,
    polledCostEvents = null,
    nodeStates = [],
    toolUsage = [],
    teamSnapshot = null,
    recordedKinds = {},
  } = options;
  payloadReads = [];
  return new ChatWaterfallService(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      timelineSpine: (_runId: string, _em: unknown, maxSeq?: number) =>
        Promise.resolve(
          rows
            .filter((r) => maxSeq === undefined || r.seq <= maxSeq)
            .map(({ seq, kind, memberId, payload, secondsIn, inCall }) => ({
              seq,
              kind,
              inCall: inCall ?? null,
              role:
                kind === 'message'
                  ? ((payload as { role?: string } | null)?.role ?? null)
                  : null,
              memberId,
              createdAt: at(secondsIn),
            })),
        ),
      // Mirrors the DAO: a `system` row naming `nodePoolHandOff`, in seq order.
      poolHandOffRows: (_runId: string, _em: unknown, maxSeq?: number) =>
        Promise.resolve(
          rows
            .filter(
              (r) =>
                r.kind === 'system' &&
                (r.payload as { nodePoolHandOff?: unknown } | null)
                  ?.nodePoolHandOff !== undefined &&
                (maxSeq === undefined || r.seq <= maxSeq),
            )
            .map(({ seq, kind, memberId, payload, secondsIn }) => ({
              seq,
              kind,
              memberId,
              payload: JSON.stringify(payload),
              createdAt: at(secondsIn),
            })),
        ),
      toolUsage: () => Promise.resolve(toolUsage),
      // Mirrors the DAO's `json_extract(…) is not null` and its snapshot bound.
      delegateToolCallSeqs: (_runId: string, _em: unknown, maxSeq?: number) =>
        Promise.resolve(
          rows
            .filter(
              (r) =>
                r.kind === 'tool_call' &&
                ((r.payload as { parentToolUseId?: string | null } | null)
                  ?.parentToolUseId ?? null) !== null &&
                (maxSeq === undefined || r.seq <= maxSeq),
            )
            .map((r) => r.seq),
        ),
    } as unknown as ItemDao,
    {
      listByRun: () =>
        Promise.resolve(
          nodeStates.map((state) => ({
            polledCostCents: null,
            polledCostEvents: null,
            promptCacheWarmupCostUsd: 0,
            ...state,
          })),
        ),
      recordedTurnKinds: () =>
        Promise.resolve(
          new Map(
            Object.entries(recordedKinds).map(([seq, kind]) => [
              Number(seq),
              kind,
            ]),
          ),
        ),
    } as unknown as NodeStateDao,
    {
      getById: () =>
        Promise.resolve(
          runExists
            ? {
                status,
                agentKind,
                teamId,
                polledCostCents,
                polledCostEvents,
                teamSnapshot,
              }
            : null,
        ),
    } as unknown as RunDao,
    // cursor-agent is the one CLI here whose money is polled, as it is in the
    // shipped registry.
    {
      pollsSpend: (kind: string | null) => kind === 'cursor-agent',
    } as unknown as PolledSpendService,
    {
      rowsOf: (_runId: string, kinds: readonly string[]) => {
        payloadReads.push([...kinds]);
        return Promise.resolve(
          rows
            .filter((r) => kinds.includes(r.kind))
            .map(({ seq, kind, memberId, payload, secondsIn }) => ({
              seq,
              kind,
              memberId,
              payload: JSON.stringify(payload),
              createdAt: at(secondsIn),
            })),
        );
      },
    } as unknown as RunKindRowsCache,
  );
}

describe('ChatWaterfallService', () => {
  it('refuses a run that does not exist', async () => {
    await expect(build([], { runExists: false }).read('nope')).rejects.toThrow(
      NotFoundException,
    );
  });

  describe('turn spans', () => {
    it("reaches BACK from the row that closed the turn by the CLI's own duration", async () => {
      // A turn_complete records the END. Drawing the span forward from it puts
      // every turn on the card at the wrong place — a defect that looks like a
      // plausible picture, which is why this asserts the computed start rather
      // than merely that a span exists.
      const result = await build([
        row(0, 'turn_complete', { usage: { durationMs: 30_000 } }, 100),
      ]).read('run-a');

      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]?.startedAt).toBe(iso(70));
      expect(result.turns[0]?.durationMs).toBe(30_000);
    });

    it("measures a turn from its lane's rows when the CLI reported no timing", async () => {
      // REVERSES an earlier pin that asserted such a turn was DROPPED. Every
      // ACP agent reports no timing at all, so dropping meant a cursor
      // callee's lane drew nothing and counted nothing while its caller drew a
      // long bar waiting on it — the picture said the agent had never run.
      // Measured on a real team run whose `qa` member holds two
      // `turn_complete` rows, both with `durationMs: null`, beside 130 tool
      // calls.
      const result = await build([
        row(0, 'tool_call', null, 4, 'qa'),
        row(1, 'turn_complete', { usage: { costUsd: 1.5 } }, 10, 'qa'),
      ]).read('run-a');

      expect(result.turns).toHaveLength(1);
      // From the lane's previous row (4s) to the turn's end (10s).
      expect(result.turns[0]?.durationMs).toBe(6_000);
      expect(result.turns[0]?.startedAt).toBe(iso(4));
      expect(result.turns[0]?.timingSource).toBe('derived');
    });

    it('carries a turn’s cache writes, and reads a write the CLI did not report as null', async () => {
      const result = await build([
        row(
          0,
          'turn_complete',
          {
            usage: {
              durationMs: 1_000,
              inputTokens: 100,
              cacheReadTokens: 900,
              cacheCreationTokens: 50,
            },
          },
          10,
          'qa',
        ),
        row(
          1,
          'turn_complete',
          {
            usage: {
              durationMs: 1_000,
              inputTokens: 100,
              cacheReadTokens: 900,
            },
          },
          20,
          'qa',
        ),
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.cacheCreationTokens)).toEqual([
        50,
        null,
      ]);
    });

    it('invents nothing when the lane wrote nothing before its turn ended', async () => {
      // No previous row is no evidence of a stretch. Stretching the span to the
      // run's own start would draw a figure nobody measured, which is the whole
      // reason the derived case is bounded by a row rather than by the clock.
      const result = await build([
        row(0, 'turn_complete', { usage: { costUsd: 1.5 } }, 10, 'qa'),
      ]).read('run-a');

      expect(result.turns).toHaveLength(0);
    });

    it("counts a lane's turns from its ROWS, not from the spans it can draw", async () => {
      // The defect this exists for, stated as a figure: `qa` reported two
      // finished turns and 130 tool calls, and the card said `0 turns` because
      // neither turn could be drawn.
      const result = await build([
        row(0, 'tool_call', null, 1, 'qa'),
        row(1, 'turn_complete', { usage: { costUsd: 1 } }, 2, 'qa'),
        row(2, 'turn_complete', { usage: { costUsd: 1 } }, 3, 'qa'),
      ]).read('run-a');

      const qa = result.lanes.find((lane) => lane.memberId === 'qa');
      expect(qa?.turns).toBe(2);
      // And the CLI still measured nothing, so this stays unmeasured rather
      // than becoming the sum of the spans the card drew.
      expect(qa?.workedMs).toBeNull();
    });

    it('counts a turn a cancel cut off before it could report', async () => {
      // The same contradiction from the other end, and the one REPORTED: a
      // `turn_complete` is written when a turn ENDS, so a run stopped mid-turn
      // leaves none — and the lane read `0 turns` beside the 136 tool calls
      // that turn had just made. The status row recording the OPEN is the only
      // trace of it left.
      const result = await build([
        row(0, 'status', { nodeId: 'eng', status: 'running' }, 1, 'eng'),
        row(1, 'tool_call', null, 2, 'eng'),
        row(2, 'status', { nodeId: 'eng', status: 'cancelled' }, 3, 'eng'),
      ]).read('run-a');

      const eng = result.lanes.find((lane) => lane.memberId === 'eng');
      expect(eng?.turns).toBe(1);
      // A cancelled turn reported no figures, and a lane is never invented
      // from a status row alone — this one exists because it called a tool.
      expect(eng?.workedMs).toBeNull();
      expect(eng?.costUsd).toBeNull();
    });

    it('never counts one turn twice when both rows record it', async () => {
      // A team writes BOTH — the open and the completion — so summing the
      // two channels would double every turn a team member finished.
      const result = await build([
        row(0, 'status', { nodeId: 'eng', status: 'running' }, 1, 'eng'),
        row(1, 'tool_call', null, 2, 'eng'),
        row(2, 'turn_complete', { usage: { costUsd: 1 } }, 3, 'eng'),
      ]).read('run-a');

      expect(result.lanes.find((lane) => lane.memberId === 'eng')?.turns).toBe(
        1,
      );
    });

    it('opens no lane for a member that only ever reported a status', async () => {
      // A status row is evidence a turn began, never evidence of WORK — and a
      // lane drawn from one alone would be an empty row on the card.
      const result = await build([
        row(0, 'status', { nodeId: 'ghost', status: 'running' }, 1, 'ghost'),
        row(1, 'tool_call', null, 2, 'eng'),
      ]).read('run-a');

      expect(result.lanes.map((lane) => lane.memberId)).toEqual(['eng']);
    });

    it('counts a tool’s sub-agent calls apart from the lane’s own, busiest by both', async () => {
      // A lane whose sub-agents read far more than the agent itself.
      const result = await build([row(0, 'tool_call', null, 1, 'middle')], {
        toolUsage: [
          {
            memberId: 'middle',
            name: 'Bash',
            toolKind: 'execute',
            delegate: false,
            calls: 300,
          },
          {
            memberId: 'middle',
            name: 'Read',
            toolKind: 'read',
            delegate: false,
            calls: 100,
          },
          {
            memberId: 'middle',
            name: 'Read',
            toolKind: 'read',
            delegate: true,
            calls: 600,
          },
        ],
      }).read('run-a');

      expect(result.toolUse).toEqual([
        { memberId: 'middle', name: 'Read', calls: 100, delegateCalls: 600 },
        { memberId: 'middle', name: 'Bash', calls: 300, delegateCalls: 0 },
      ]);
    });

    it('folds a CLI that titles each call after its arguments into one row', async () => {
      // The ACP transport names a `tool_call` with the CLI's own title, so on
      // a real cursor lane 64 shell calls arrived as 64 "tools" — and the
      // longest of them, at 37,630 characters, was past the wire's label cap,
      // which failed the whole response with a 500. Both halves are pinned
      // here because the fold is the only thing standing between them and the
      // card: the rows come straight from SQLite as the CLI wrote them.
      const result = await build([row(0, 'tool_call', null, 1, 'qa')], {
        toolUsage: [
          {
            memberId: 'qa',
            name: `\`${'gh pr view 5251 --json body '.repeat(40)}\``,
            toolKind: 'execute',
            delegate: false,
            calls: 1,
          },
          {
            memberId: 'qa',
            name: '`pnpm build`',
            toolKind: 'execute',
            delegate: false,
            calls: 1,
          },
          {
            memberId: 'qa',
            name: 'Read File',
            toolKind: 'read',
            delegate: false,
            calls: 40,
          },
        ],
      }).read('run-a');

      expect(result.toolUse).toEqual([
        { memberId: 'qa', name: 'Read File', calls: 40, delegateCalls: 0 },
        { memberId: 'qa', name: 'execute', calls: 2, delegateCalls: 0 },
      ]);
      expect(
        RunWaterfallWireSchema.safeParse(result).success,
        'the response must satisfy its own wire schema',
      ).toBe(true);
    });
  });

  describe('turns that did not finish', () => {
    const callStarted = (seq: number, secondsIn: number): StoredRow =>
      row(
        seq,
        'call_started',
        {
          callId: 'call-4',
          callerNodeId: 'manager',
          calleeNodeId: 'engineer',
          mode: 'async',
        },
        secondsIn,
        'manager',
      );
    const engineerStatus = (
      seq: number,
      status: string,
      secondsIn: number,
    ): StoredRow =>
      row(
        seq,
        'status',
        { nodeId: 'engineer', status, callId: 'call-4' },
        secondsIn,
        'engineer',
      );

    it("draws a callee's turn that is still running, and the call its caller is waiting on", async () => {
      // The REPORTED shape, reconstructed from the reporter's own run: an
      // Engineer called at 66m was still working when the card was opened, so
      // neither its turn nor the call had an ending row — and the lane showed
      // `1 turn · 30 tools` over nothing but the density strip.
      const result = await build(
        [
          row(0, 'tool_call', null, 0, 'manager'),
          callStarted(1, 100),
          engineerStatus(2, 'running', 100),
          row(3, 'tool_call', null, 150, 'engineer'),
          row(4, 'tool_call', null, 400, 'engineer'),
        ],
        { status: 'running', teamId: 'dev-team' },
      ).read('run-a');

      const engineer = result.turns.filter((t) => t.memberId === 'engineer');
      expect(engineer).toHaveLength(1);
      expect(engineer[0]).toMatchObject({
        outcome: 'running',
        timingSource: 'derived',
        startedAt: iso(100),
        durationMs: 300_000,
        toolCalls: 2,
        costUsd: null,
      });
      expect(result.calls).toEqual([
        {
          callId: 'call-4',
          parentCallId: null,
          callerMemberId: 'manager',
          calleeMemberId: 'engineer',
          mode: 'async',
          status: null,
          running: true,
          startedAt: iso(100),
          seq: 1,
          durationMs: 300_000,
        },
      ]);
      expect(
        RunWaterfallWireSchema.safeParse(result).success,
        'the response must satisfy its own wire schema',
      ).toBe(true);
    });

    it('opens a lane for a turn still running before it has called a tool', async () => {
      const result = await build(
        [
          row(0, 'tool_call', null, 0, 'manager'),
          engineerStatus(1, 'running', 10),
          row(2, 'tool_call', null, 20, 'manager'),
        ],
        { status: 'running', teamId: 'dev-team' },
      ).read('run-a');

      expect(result.lanes.map((lane) => lane.memberId)).toEqual([
        'manager',
        'engineer',
      ]);
    });

    it('draws nothing still open on a run that has settled', async () => {
      // An open bracket on a settled run is a record that lost its ending,
      // not work in progress — drawing it to the last row would be a claim
      // about a stretch nobody measured.
      const result = await build(
        [
          callStarted(0, 0),
          engineerStatus(1, 'running', 0),
          row(2, 'tool_call', null, 50, 'engineer'),
        ],
        { status: 'completed', teamId: 'dev-team' },
      ).read('run-a');

      expect(result.turns).toHaveLength(0);
      expect(result.calls).toHaveLength(0);
    });

    it('draws a turn that failed, bracketed by its status rows', async () => {
      // A failed turn writes an `error` and a `failed` status, never a
      // `turn_complete`, so it used to vanish from the card entirely.
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(1, 'tool_call', null, 20, 'engineer'),
          engineerStatus(2, 'failed', 70),
        ],
        { teamId: 'dev-team' },
      ).read('run-a');

      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]).toMatchObject({
        memberId: 'engineer',
        outcome: 'failed',
        startedAt: iso(10),
        durationMs: 60_000,
        toolCalls: 1,
      });
    });

    it('prices a failed turn with what its own usage rows spent, and carries none into the next', async () => {
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(
            1,
            'error',
            {
              message: 'limit',
              callId: 'call-4',
              usage: {
                durationMs: 10_000,
                costUsd: 0.7,
                estimatedCostUsd: 0.2,
              },
            },
            20,
            'engineer',
          ),
          engineerStatus(2, 'failed', 30),
          engineerStatus(3, 'running', 40),
          engineerStatus(4, 'failed', 50),
        ],
        { teamId: 'dev-team' },
      ).read('run-a');

      expect(
        result.turns.map((turn) => [
          turn.outcome,
          turn.costUsd,
          turn.estimatedCostUsd,
        ]),
      ).toEqual([
        ['failed', 0.7, 0.2],
        ['failed', null, null],
      ]);
    });

    it('names the pool member that ran a turn, from its own usage rows, a failed one included', async () => {
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(
            1,
            'turn_complete',
            {
              usage: { durationMs: 5_000, contextModel: 'claude-opus-4' },
              callId: 'call-4',
            },
            15,
            'engineer',
          ),
          engineerStatus(2, 'completed', 16),
          engineerStatus(3, 'running', 20),
          // Handed on: member 2 failed; its error row names it.
          row(
            4,
            'error',
            {
              message: 'limit',
              agentKind: 'codex',
              agentModel: 'gpt-5',
              callId: 'call-4',
            },
            30,
            'engineer',
          ),
          engineerStatus(5, 'failed', 31),
        ],
        {
          teamId: 'dev-team',
          teamSnapshot: JSON.stringify({
            nodes: [
              {
                id: 'engineer',
                kind: 'agent',
                agent: 'claude',
                model: 'opus',
                pool: [{ agent: 'codex', model: 'gpt-5' }],
              },
            ],
          }),
        },
      ).read('run-a');

      expect(
        result.turns.map((turn) => [turn.outcome, turn.model, turn.member]),
      ).toEqual([
        // Member 1's row names nobody: the member's own CLI and model.
        ['completed', 'claude-opus-4', { agentKind: 'claude', model: 'opus' }],
        ['failed', null, { agentKind: 'codex', model: 'gpt-5' }],
      ]);
    });

    it('splits a turn at a pool hand-off: the attempt handed on fails as its member, the rest runs as the next', async () => {
      const pooledSnapshot = JSON.stringify({
        nodes: [
          {
            id: 'engineer',
            kind: 'agent',
            agent: 'claude',
            model: 'opus',
            pool: [{ agent: 'codex', model: 'gpt-5' }],
          },
        ],
      });
      const handOff = (seq: number, secondsIn: number): StoredRow =>
        row(
          seq,
          'system',
          {
            severity: 'info',
            nodePoolHandOff: true,
            member: 2,
            fromMember: 1,
            callId: 'call-4',
          },
          secondsIn,
          'engineer',
        );
      // Member 1 hits its limit and hands on; member 2 is still working at
      // the last row, having written nothing of its own yet.
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(
            1,
            'error',
            { message: 'limit', callId: 'call-4' },
            20,
            'engineer',
          ),
          handOff(2, 21),
          row(3, 'tool_call', null, 40, 'engineer'),
        ],
        {
          teamId: 'dev-team',
          teamSnapshot: pooledSnapshot,
          status: 'running',
        },
      ).read('run-a');

      expect(
        result.turns.map((turn) => [
          turn.outcome,
          turn.startedAt,
          turn.member?.agentKind,
        ]),
      ).toEqual([
        ['failed', iso(10), 'claude'],
        ['running', iso(21), 'codex'],
      ]);
    });

    it('names no pool member on a member without a pool', async () => {
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(
            1,
            'error',
            { message: 'x', agentKind: 'codex', callId: 'call-4' },
            20,
            'engineer',
          ),
          engineerStatus(2, 'failed', 30),
        ],
        { teamId: 'dev-team' },
      ).read('run-a');

      expect(result.turns[0]).toMatchObject({
        outcome: 'failed',
        member: null,
      });
    });

    it('never draws a reported turn a second time from its status rows', async () => {
      const result = await build(
        [
          engineerStatus(0, 'running', 10),
          row(1, 'tool_call', null, 20, 'engineer'),
          row(
            2,
            'turn_complete',
            { usage: { durationMs: 50_000 }, callId: 'call-4' },
            60,
            'engineer',
          ),
          engineerStatus(3, 'completed', 60),
        ],
        { teamId: 'dev-team' },
      ).read('run-a');

      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]).toMatchObject({
        outcome: 'completed',
        timingSource: 'cli',
      });
    });

    it("keys a member's concurrent calls apart, so one call's turn cannot hide another's failure", async () => {
      const status = (
        seq: number,
        callId: string,
        value: string,
        secondsIn: number,
      ): StoredRow =>
        row(
          seq,
          'status',
          { nodeId: 'engineer', status: value, callId },
          secondsIn,
          'engineer',
        );
      const result = await build(
        [
          status(0, 'call-1', 'running', 0),
          status(1, 'call-2', 'running', 5),
          row(2, 'tool_call', null, 6, 'engineer'),
          row(
            3,
            'turn_complete',
            { usage: { durationMs: 20_000 }, callId: 'call-1' },
            20,
            'engineer',
          ),
          status(4, 'call-1', 'completed', 20),
          status(5, 'call-2', 'failed', 30),
        ],
        { teamId: 'dev-team' },
      ).read('run-a');

      expect(result.turns.map((turn) => turn.outcome)).toEqual([
        'completed',
        'failed',
      ]);
    });

    it("prices a chat's cancelled turn with what its cancel row spent", async () => {
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        row(1, 'turn_cancelled', { usage: { costUsd: 0.3 } }, 10),
      ]).read('run-a');

      expect(result.turns.map((turn) => [turn.outcome, turn.costUsd])).toEqual([
        ['cancelled', 0.3],
      ]);
    });

    it("draws a chat's turn in progress from the user's message, and a cancelled one to its cancel", async () => {
      const result = await build(
        [
          row(0, 'message', { role: 'user' }, 0),
          row(1, 'tool_call', null, 5),
          row(2, 'turn_cancelled', null, 10),
          row(3, 'message', { role: 'user' }, 20),
          row(4, 'tool_call', null, 25),
        ],
        { status: 'running' },
      ).read('run-a');

      expect(
        result.turns.map(({ outcome, startedAt, durationMs, toolCalls }) => ({
          outcome,
          startedAt,
          durationMs,
          toolCalls,
        })),
      ).toEqual([
        {
          outcome: 'cancelled',
          startedAt: iso(0),
          durationMs: 10_000,
          toolCalls: 1,
        },
        {
          outcome: 'running',
          startedAt: iso(20),
          durationMs: 5_000,
          toolCalls: 1,
        },
      ]);
    });
  });

  describe('the money rule', () => {
    it('reports a lane whose turns priced nothing as null, never as free', async () => {
      // This IS the cursor-agent lane: it works, it reports no price, and
      // summing its silence to 0 would tell the user the work was free.
      const result = await build(
        [
          row(0, 'turn_complete', { usage: { durationMs: 1_000 } }, 5, 'qa'),
          row(
            1,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 2 } },
            6,
            'eng',
          ),
        ],
        {
          nodeStates: [
            { memberId: 'qa', agentKind: 'cursor-agent' },
            { memberId: 'eng', agentKind: 'claude' },
          ],
        },
      ).read('run-a');

      const qa = result.lanes.find((lane) => lane.memberId === 'qa');
      const eng = result.lanes.find((lane) => lane.memberId === 'eng');
      expect(qa?.costUsd).toBeNull();
      expect(eng?.costUsd).toBe(2);
    });

    it('carries the part of a cost geniro priced itself, per turn and per lane', async () => {
      const result = await build(
        [
          row(
            0,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 2, estimatedCostUsd: 2 } },
            5,
            'eng',
          ),
          row(
            1,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 1 } },
            6,
            'eng',
          ),
        ],
        { nodeStates: [{ memberId: 'eng', agentKind: 'codex' }] },
      ).read('run-a');

      expect(result.turns.map((turn) => turn.estimatedCostUsd)).toEqual([
        2,
        null,
      ]);
      const eng = result.lanes.find((lane) => lane.memberId === 'eng');
      expect(eng?.costUsd).toBe(3);
      expect(eng?.estimatedCostUsd).toBe(2);
    });

    it("prices a member's failed attempt into its lane, so the lanes add up to the run's cost", async () => {
      // The header sums every usage row, the failed one included, so the lane
      // that made the attempt must carry the same money.
      const result = await build(
        [
          row(
            0,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 2 } },
            5,
            'eng',
          ),
          row(
            1,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 1 } },
            6,
            'qa',
          ),
          row(
            2,
            'error',
            { usage: { durationMs: 1_800_000, costUsd: 0.7 } },
            7,
            'qa',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [
            { memberId: 'eng', agentKind: 'claude' },
            { memberId: 'qa', agentKind: 'claude' },
          ],
        },
      ).read('run-a');

      expect(result.totals.costUsd).toBeCloseTo(3.7, 5);
      expect(
        result.lanes.find((lane) => lane.memberId === 'qa')?.costUsd,
      ).toBeCloseTo(1.7, 5);
      expect(
        result.lanes.reduce((sum, lane) => sum + (lane.costUsd ?? 0), 0),
      ).toBeCloseTo(3.7, 5);
    });

    it("adds a member's prompt-cache warm-up to its own lane, so the lanes add up to the run's cost", async () => {
      const result = await build(
        [
          row(
            0,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 2 } },
            5,
            'lead',
          ),
          row(
            1,
            'turn_complete',
            { usage: { durationMs: 1_000, costUsd: 1 } },
            6,
            'qa',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [
            {
              memberId: 'lead',
              agentKind: 'claude',
              promptCacheWarmupCostUsd: 0.05,
            },
            { memberId: 'qa', agentKind: 'claude' },
          ],
        },
      ).read('run-a');

      expect(result.totals.costUsd).toBeCloseTo(3.05, 5);
      expect(
        result.lanes.find((lane) => lane.memberId === 'lead')?.costUsd,
      ).toBeCloseTo(2.05, 5);
      expect(
        result.lanes.reduce((sum, lane) => sum + (lane.costUsd ?? 0), 0),
      ).toBeCloseTo(3.05, 5);
    });

    it('answers null for a run nobody was ever asked to approve', async () => {
      // Null and 0 are different answers here: "the run never stopped for
      // anybody" against "every card came back instantly".
      const quiet = await build([
        row(0, 'turn_complete', { usage: { durationMs: 1_000 } }, 1),
      ]).read('run-a');
      expect(quiet.waitedOnUserMs).toBeNull();
    });
  });

  describe('agent time and the cards inside it', () => {
    it('takes the time an approval card held open out of a turn of its member', async () => {
      // The CLI times this turn at 60 minutes, and it held a 50-minute card
      // open for the user: 10 minutes of the agent's own work.
      const result = await build(
        [
          row(
            0,
            'approval_request',
            { id: 'a', toolName: 'Bash' },
            300,
            'lead',
          ),
          row(1, 'approval_verdict', { id: 'a', allow: true }, 3300, 'lead'),
          row(
            2,
            'turn_complete',
            { usage: { durationMs: 3_600_000 } },
            3600,
            'lead',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [{ memberId: 'lead', agentKind: 'claude' }],
        },
      ).read('run-a');

      expect(result.waitedOnUserMs).toBe(3_000_000);
      expect(result.totals.workedMs).toBe(600_000);
      expect(
        result.lanes.find((lane) => lane.memberId === 'lead')?.workedMs,
      ).toBe(600_000);
    });

    it('takes out no card time that fell outside a turn of its own member', async () => {
      // The card below sits inside the lead's turn, but the lead never held it:
      // the card belongs to qa, which ran no turn there.
      const result = await build(
        [
          row(
            0,
            'turn_complete',
            { usage: { durationMs: 3_600_000 } },
            3600,
            'lead',
          ),
          row(
            1,
            'approval_request',
            { id: 'a', toolName: 'Bash' },
            3700,
            'lead',
          ),
          row(2, 'approval_verdict', { id: 'a', allow: true }, 3900, 'lead'),
          row(3, 'approval_request', { id: 'b', toolName: 'Bash' }, 600, 'qa'),
          row(4, 'approval_verdict', { id: 'b', allow: true }, 1200, 'qa'),
        ],
        {
          teamId: 'wf',
          nodeStates: [
            { memberId: 'lead', agentKind: 'claude' },
            { memberId: 'qa', agentKind: 'claude' },
          ],
        },
      ).read('run-a');

      expect(result.totals.workedMs).toBe(3_600_000);
      expect(result.waitedOnUserMs).toBe(800_000);
    });

    it('takes two overlapping cards out of one turn once, by the time they cover together', async () => {
      // The cards cover [300s, 1200s] and [900s, 1500s]: 1200s between them,
      // not the 1500s their lengths add to.
      const result = await build(
        [
          row(
            0,
            'approval_request',
            { id: 'a', toolName: 'Bash' },
            300,
            'lead',
          ),
          row(
            1,
            'approval_request',
            { id: 'b', toolName: 'Bash' },
            900,
            'lead',
          ),
          row(2, 'approval_verdict', { id: 'a', allow: true }, 1200, 'lead'),
          row(3, 'approval_verdict', { id: 'b', allow: true }, 1500, 'lead'),
          row(
            4,
            'turn_complete',
            { usage: { durationMs: 3_600_000 } },
            3600,
            'lead',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [{ memberId: 'lead', agentKind: 'claude' }],
        },
      ).read('run-a');

      expect(result.totals.workedMs).toBe(2_400_000);
      expect(
        result.lanes.find((lane) => lane.memberId === 'lead')?.workedMs,
      ).toBe(2_400_000);
    });
    it('gives a held turn its worked time and the stretches its card held it', async () => {
      const result = await build(
        [
          row(
            0,
            'approval_request',
            { id: 'a', toolName: 'Bash' },
            300,
            'lead',
          ),
          row(1, 'approval_verdict', { id: 'a', allow: true }, 3300, 'lead'),
          row(
            2,
            'turn_complete',
            { usage: { durationMs: 3_600_000 } },
            3600,
            'lead',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [{ memberId: 'lead', agentKind: 'claude' }],
        },
      ).read('run-a');

      const turn = result.turns.find((each) => each.memberId === 'lead');
      expect(turn?.durationMs).toBe(3_600_000);
      expect(turn?.workedMs).toBe(600_000);
      expect(turn?.holds).toEqual([
        { startedAt: iso(300), durationMs: 3_000_000 },
      ]);
    });

    it('leaves a parallel instance of the same member whole when a card of another call held its twin', async () => {
      // A card row is filed in its caller's flow (inCall ''), so the call that
      // raised it is the `callId` it carries, as a turn's row does.
      const inCall = (stored: StoredRow, call: string): StoredRow => ({
        ...stored,
        inCall: call,
      });
      const result = await build(
        [
          inCall(
            row(
              0,
              'approval_request',
              { id: 'a', toolName: 'Bash', callId: 'call-2' },
              300,
              'builder',
            ),
            '',
          ),
          inCall(
            row(
              1,
              'approval_verdict',
              { id: 'a', allow: true, callId: 'call-2' },
              3300,
              'builder',
            ),
            '',
          ),
          inCall(
            row(
              2,
              'turn_complete',
              { callId: 'call-1', usage: { durationMs: 3_600_000 } },
              3600,
              'builder',
            ),
            'call-1',
          ),
          inCall(
            row(
              3,
              'turn_complete',
              { callId: 'call-2', usage: { durationMs: 3_600_000 } },
              3600,
              'builder',
            ),
            'call-2',
          ),
        ],
        {
          teamId: 'wf',
          nodeStates: [{ memberId: 'builder', agentKind: 'claude' }],
        },
      ).read('run-a');

      const byCall = (callId: string) =>
        result.turns.find((turn) => turn.callId === callId);
      expect(byCall('call-1')?.workedMs).toBe(3_600_000);
      expect(byCall('call-1')?.holds).toEqual([]);
      expect(byCall('call-2')?.workedMs).toBe(600_000);
      expect(result.totals.workedMs).toBe(4_200_000);
      expect(
        result.lanes.find((lane) => lane.memberId === 'builder')?.workedMs,
      ).toBe(4_200_000);
    });
  });

  describe('paired spans', () => {
    it('pairs an approval with its verdict and leaves an unanswered card undrawn', async () => {
      // A card still on screen has no ENDED stretch. Closing it at the end of
      // the run would report a wait the user has not finished waiting.
      const result = await build([
        row(0, 'approval_request', { id: 'a', toolName: 'Bash' }, 10),
        row(1, 'approval_verdict', { id: 'a', allow: true }, 40),
        row(2, 'approval_request', { id: 'b', toolName: 'Edit' }, 50),
      ]).read('run-a');

      expect(result.waits).toHaveLength(1);
      expect(result.waits[0]?.durationMs).toBe(30_000);
      expect(result.waits[0]?.toolName).toBe('Bash');
      expect(result.waitedOnUserMs).toBe(30_000);
    });

    it('names no tool where the agent titled its request with the command itself', async () => {
      const result = await build([
        row(
          0,
          'approval_request',
          { id: 'a', toolName: '`deploy --token=s3cr3t`' },
          10,
        ),
        row(1, 'approval_verdict', { id: 'a', allow: true }, 40),
      ]).read('run-a');

      expect(result.waits[0]?.toolName).toBeNull();
    });

    it("carries a failed call's own status through to the card", async () => {
      // The card marks a failed call, so the status has to survive the fold.
      const result = await build([
        row(
          0,
          'call_started',
          {
            callId: 'c1',
            callerNodeId: 'mgr',
            calleeNodeId: 'qa',
            mode: 'async',
          },
          0,
        ),
        row(1, 'call_result', { callId: 'c1', status: 'error' }, 12),
      ]).read('run-a');

      expect(result.calls).toEqual([
        {
          callId: 'c1',
          parentCallId: null,
          callerMemberId: 'mgr',
          calleeMemberId: 'qa',
          mode: 'async',
          status: 'error',
          running: false,
          startedAt: iso(0),
          seq: 0,
          durationMs: 12_000,
        },
      ]);
    });

    it('names the call each nested call was made from, through a continued conversation, and the call each turn answered', async () => {
      const result = await build([
        row(
          0,
          'call_started',
          {
            callId: 'c1',
            callerNodeId: 'mgr',
            calleeNodeId: 'eng',
            mode: 'sync',
          },
          0,
          'mgr',
        ),
        row(
          1,
          'call_started',
          {
            callId: 'c2',
            callerNodeId: 'eng',
            callerConversationId: 'c1',
            calleeNodeId: 'qa',
            mode: 'sync',
          },
          5,
          'eng',
        ),
        row(2, 'call_result', { callId: 'c2', status: 'ok' }, 10, 'eng'),
        row(
          3,
          'turn_complete',
          { callId: 'c1', usage: { durationMs: 12_000 } },
          13,
          'eng',
        ),
        row(4, 'call_result', { callId: 'c1', status: 'ok' }, 14, 'mgr'),
        row(
          5,
          'call_started',
          {
            callId: 'c3',
            callerNodeId: 'mgr',
            calleeNodeId: 'eng',
            mode: 'sync',
            thread: 'c1',
          },
          20,
          'mgr',
        ),
        row(
          6,
          'call_started',
          {
            callId: 'c4',
            callerNodeId: 'eng',
            callerConversationId: 'c1',
            calleeNodeId: 'qa',
            mode: 'sync',
          },
          22,
          'eng',
        ),
        row(7, 'call_result', { callId: 'c4', status: 'ok' }, 25, 'eng'),
        row(8, 'call_result', { callId: 'c3', status: 'ok' }, 26, 'mgr'),
      ]).read('run-a');

      expect(
        result.calls.map((call) => [call.callId, call.parentCallId]),
      ).toEqual([
        ['c2', 'c1'],
        ['c1', null],
        ['c4', 'c3'],
        ['c3', null],
      ]);
      expect(
        result.turns
          .filter((turn) => turn.memberId === 'eng')
          .map((turn) => turn.callId),
      ).toEqual(['c1']);
    });

    it('runs a delegate from its FIRST open announcement to its outcome', async () => {
      // A delegate is announced at launch and re-announced with facts as they
      // land; taking the latest open would shrink every delegate to its tail.
      const result = await build([
        row(0, 'subagent_info', { id: 'd1', backgroundOpen: true }, 0),
        row(1, 'subagent_info', { id: 'd1', backgroundOpen: true }, 5),
        row(
          2,
          'subagent_info',
          { id: 'd1', backgroundOutcome: 'completed' },
          20,
        ),
      ]).read('run-a');

      expect(result.delegates).toEqual([
        { memberId: null, startedAt: iso(0), seq: 0, durationMs: 20_000 },
      ]);
    });
  });

  describe('the tool lane', () => {
    it("counts each turn's own tool calls inside its span, ends included", async () => {
      // The count replaced the density strip, so it has to say how much THIS
      // stretch did: the call before the turn opened and the one after it
      // closed belong to neither.
      const result = await build([
        row(0, 'tool_call', null, 5),
        row(1, 'tool_call', null, 10),
        row(2, 'tool_call', null, 20),
        row(3, 'tool_call', null, 30),
        row(4, 'turn_complete', { usage: { durationMs: 20_000 } }, 30),
        row(5, 'tool_call', null, 31),
      ]).read('run-a');

      expect(result.lanes[0]?.toolCalls).toBe(5);
      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]?.toolCalls).toBe(3);
    });

    it('counts a lane’s and a turn’s sub-agent tool calls apart from its own', async () => {
      const delegated = { parentToolUseId: 'toolu_agent' };
      const result = await build([
        row(0, 'tool_call', null, 5, 'middle'),
        row(1, 'tool_call', delegated, 12, 'middle'),
        row(2, 'tool_call', delegated, 14, 'middle'),
        row(3, 'tool_call', null, 20, 'middle'),
        row(
          4,
          'turn_complete',
          { usage: { durationMs: 20_000 } },
          30,
          'middle',
        ),
        row(5, 'tool_call', delegated, 31, 'middle'),
      ]).read('run-a');

      expect(result.lanes[0]).toMatchObject({
        toolCalls: 2,
        delegateToolCalls: 3,
      });
      expect(result.turns[0]).toMatchObject({
        toolCalls: 1,
        delegateToolCalls: 2,
      });
    });

    it('keeps a lane whose only tool calls were its sub-agents’', async () => {
      const result = await build([
        row(0, 'tool_call', { parentToolUseId: 'toolu_agent' }, 5, 'lead'),
      ]).read('run-a');

      expect(result.lanes.map((lane) => lane.memberId)).toEqual(['lead']);
    });

    it('carries a turn’s cost split by model, and drops one that does not add up', async () => {
      const result = await build([
        row(0, 'tool_call', null, 1, 'middle'),
        row(
          1,
          'turn_complete',
          {
            usage: {
              durationMs: 1_000,
              costUsd: 40.68,
              modelCosts: [
                { model: 'claude-haiku-5-5', costUsd: 39.03 },
                { model: 'claude-sonnet-5-5', costUsd: 1.65 },
              ],
            },
          },
          10,
          'middle',
        ),
        row(
          2,
          'turn_complete',
          {
            usage: {
              durationMs: 1_000,
              costUsd: 5,
              modelCosts: [{ model: 'claude-haiku-5-5', costUsd: 1 }],
            },
          },
          20,
          'middle',
        ),
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.modelCosts)).toEqual([
        [
          { model: 'claude-haiku-5-5', costUsd: 39.03 },
          { model: 'claude-sonnet-5-5', costUsd: 1.65 },
        ],
        null,
      ]);
      expect(RunWaterfallWireSchema.safeParse(result).success).toBe(true);
    });

    it('drops a stored split it cannot carry, and still answers the card', async () => {
      const turnWith = (seq: number, at: number, modelCosts: unknown) =>
        row(
          seq,
          'turn_complete',
          { usage: { durationMs: 1_000, costUsd: 2, modelCosts } },
          at,
          'middle',
        );
      const result = await build([
        row(0, 'tool_call', null, 1, 'middle'),
        turnWith(1, 10, [{ model: 'm'.repeat(201), costUsd: 2 }]),
        turnWith(2, 20, { model: 'opus', costUsd: 2 }),
        turnWith(3, 30, [{ model: 'opus', costUsd: '2' }]),
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.modelCosts)).toEqual([
        null,
        null,
        null,
      ]);
      expect(RunWaterfallWireSchema.safeParse(result).success).toBe(true);
    });

    it("gives a chat run's single lane the run row's own agent", async () => {
      // The fixture is the SHAPE A REAL CHAT HAS, and that is the whole point
      // of this case. `ChatService` files a chat's session under the `agent`
      // pseudo-node, so a chat that has ever run carries a node state — keyed
      // `agent`, with a NULL agent kind — while its items carry `nodeId: null`
      // and its lane is keyed null. An empty `nodeStates` here is what let the
      // shipped `nodeStates.length === 0` fallback look correct: measured on a
      // real profile, 191 chat runs hold one of these rows, so that branch
      // never fired and every chat's lane reported its agent as unknown.
      const result = await build(
        [row(0, 'turn_complete', { usage: { durationMs: 1_000 } }, 1)],
        {
          agentKind: 'claude',
          nodeStates: [{ memberId: 'agent', agentKind: null }],
        },
      ).read('run-a');

      expect(result.lanes[0]?.memberId).toBeNull();
      expect(result.lanes[0]?.agentKind).toBe('claude');
    });
  });

  it('answers an empty picture for a run that has produced no row yet', async () => {
    // A freshly created chat. Without this branch `from`/`to` are read off
    // `spine[0]!` and the route 500s on the commonest possible state.
    const result = await build([]).read('run-a');

    expect(result.lanes).toEqual([]);
    expect(result.turns).toEqual([]);
    expect(result.waitedOnUserMs).toBeNull();
    expect(result.partialReason).toBeNull();
    expect(result.from).toBe(result.to);
  });

  it('opens no lane for the rows a team files under no member', async () => {
    // A team run persists its seed message and its terminal row with
    // `nodeId: null`. Opening a lane for every spine row drew those as an empty
    // lane named `agent` beside the real ones, taking the first colour.
    const result = await build(
      [
        row(0, 'message', { text: 'the brief' }, 0),
        row(1, 'tool_call', null, 5, 'engineer'),
        row(
          2,
          'turn_complete',
          { usage: { durationMs: 1_000 } },
          6,
          'engineer',
        ),
        // The run-level terminal row: a turn_complete under no member, with no
        // duration of its own.
        row(3, 'turn_complete', { stopReason: 'end_turn' }, 7),
      ],
      {
        teamId: 'wf',
        nodeStates: [{ memberId: 'engineer', agentKind: 'claude' }],
      },
    ).read('run-a');

    expect(result.lanes.map((lane) => lane.memberId)).toEqual(['engineer']);
  });

  it("reports a cursor chat's polled price rather than its silent turns", async () => {
    // cursor-agent prices nothing on its own wire, so the raw sum is null while
    // the app already knows the figure and shows it elsewhere.
    //
    // Carries the chat's REAL node state, for the reason its sibling above
    // states at length — and this is the case where getting that wrong costs
    // money rather than a label: with the lane's polled bill missing, a cursor
    // chat draws a lane reading `—` under a total carrying the real figure.
    const result = await build(
      [row(0, 'turn_complete', { usage: { durationMs: 1_000 } }, 1)],
      {
        agentKind: 'cursor-agent',
        polledCostCents: 729,
        polledCostEvents: 3,
        nodeStates: [{ memberId: 'agent', agentKind: null }],
      },
    ).read('run-a');

    expect(result.totals.costUsd).toBeCloseTo(7.29, 5);
    expect(result.lanes[0]?.costUsd).toBeCloseTo(7.29, 5);
  });

  it("adds a team's cursor member bill on top of the turns another CLI priced", async () => {
    // Replacing here would report the cursor member's bill as the whole run's.
    const result = await build(
      [
        row(
          0,
          'turn_complete',
          { usage: { durationMs: 1_000, costUsd: 2 } },
          1,
          'eng',
        ),
        row(1, 'turn_complete', { usage: { durationMs: 1_000 } }, 2, 'qa'),
      ],
      {
        teamId: 'wf',
        nodeStates: [
          { memberId: 'eng', agentKind: 'claude' },
          {
            memberId: 'qa',
            agentKind: 'cursor-agent',
            polledCostCents: 100,
            polledCostEvents: 1,
          },
        ],
      },
    ).read('run-a');

    expect(result.totals.costUsd).toBeCloseTo(3, 5);
    expect(
      result.lanes.find((lane) => lane.memberId === 'qa')?.costUsd,
    ).toBeCloseTo(1, 5);
  });

  it('adds a team lead’s prompt-cache warm-ups to the run’s cost, as money with no turn', async () => {
    const result = await build(
      [
        row(
          0,
          'turn_complete',
          { usage: { durationMs: 1_000, costUsd: 2 } },
          1,
          'lead',
        ),
      ],
      {
        teamId: 'wf',
        nodeStates: [
          {
            memberId: 'lead',
            agentKind: 'claude',
            promptCacheWarmupCostUsd: 0.3,
          },
        ],
      },
    ).read('run-a');

    expect(result.totals.costUsd).toBeCloseTo(2.3, 5);
    expect(result.totals.turns).toBe(1);
  });

  it('prices a POOLED lane per turn: the bill for its polled member, each self-pricing turn on top', async () => {
    // `eng` is claude with a cursor member, `qa` cursor with a claude member,
    // and each member's polled bill is $1. A turn another pool member ran names its
    // CLI; the cursor turn's own $5 is the bill's to account for, the claude
    // turn's $4 is not.
    const result = await build(
      [
        row(
          0,
          'turn_complete',
          { usage: { durationMs: 1_000, costUsd: 2 } },
          1,
          'eng',
        ),
        row(
          1,
          'turn_complete',
          {
            usage: { durationMs: 1_000, costUsd: 5 },
            agentKind: 'cursor-agent',
          },
          2,
          'eng',
        ),
        row(
          2,
          'turn_complete',
          { usage: { durationMs: 1_000, costUsd: 4 }, agentKind: 'claude' },
          3,
          'qa',
        ),
      ],
      {
        teamId: 'wf',
        teamSnapshot: JSON.stringify({
          nodes: [
            {
              id: 'eng',
              kind: 'agent',
              agent: 'claude',
              pool: [{ agent: 'cursor-agent' }],
            },
            {
              id: 'qa',
              kind: 'agent',
              agent: 'cursor-agent',
              pool: [{ agent: 'claude' }],
            },
          ],
        }),
        nodeStates: [
          {
            memberId: 'eng',
            agentKind: 'claude',
            polledCostCents: 100,
            polledCostEvents: 1,
          },
          {
            memberId: 'qa',
            agentKind: 'cursor-agent',
            polledCostCents: 100,
            polledCostEvents: 1,
          },
        ],
      },
    ).read('run-a');

    const lane = (id: string): number | null | undefined =>
      result.lanes.find((one) => one.memberId === id)?.costUsd;
    expect(lane('eng')).toBeCloseTo(3, 5);
    expect(lane('qa')).toBeCloseTo(5, 5);
    // …and the run's total is the sum of its lanes: the two self-pricing
    // turns plus both bills, never the cursor turn's own $5 as well.
    expect(result.totals.costUsd).toBeCloseTo(8, 5);
  });

  it('keeps in a lane what its member spent on another CLI before it moved', async () => {
    const spent = (seq: number, memberId: string, kind: string) =>
      row(
        seq,
        'turn_complete',
        { usage: { durationMs: 1_000, costUsd: 4 }, turnAgentKind: kind },
        seq + 1,
        memberId,
      );
    const result = await build(
      [spent(0, 'to-cursor', 'claude'), spent(1, 'to-claude', 'claude')],
      {
        teamId: 'wf',
        nodeStates: [
          { memberId: 'to-cursor', agentKind: 'cursor-agent' },
          {
            memberId: 'to-claude',
            agentKind: 'claude',
            polledCostCents: 300,
            polledCostEvents: 1,
          },
        ],
      },
    ).read('run-a');

    expect(result.lanes.map((lane) => [lane.memberId, lane.costUsd])).toEqual([
      ['to-cursor', 4],
      ['to-claude', 7],
    ]);
    expect(result.totals.costUsd).toBe(11);
  });

  it('counts a turn from before rows named their CLI once, in the bill its member brought from cursor', async () => {
    const spent = (seq: number, costUsd: number) =>
      row(
        seq,
        'turn_complete',
        { usage: { durationMs: 1_000, costUsd } },
        seq + 1,
        'lead',
      );
    const result = await build([spent(0, 7), spent(1, 0.42)], {
      teamId: 'wf',
      recordedKinds: { 0: 'claude', 1: 'cursor-agent' },
      nodeStates: [
        {
          memberId: 'lead',
          agentKind: 'claude',
          polledCostCents: 50,
          polledCostEvents: 1,
        },
      ],
    }).read('run-a');

    expect(result.totals.costUsd).toBeCloseTo(7.5, 10);
  });

  it('calls a host-raised card a question, though the CLI set no flag', async () => {
    // A question asked through geniro's own `ask_user_question` names the tool
    // and sets no `requiresUserInteraction`, so reading the flag alone labelled
    // every one of them a permission request — the opposite of what the field
    // documents.
    const result = await build([
      row(0, 'approval_request', { id: 'a', toolName: 'ask_user_question' }, 0),
      row(1, 'approval_verdict', { id: 'a', allow: true }, 30),
    ]).read('run-a');

    expect(result.waits[0]?.question).toBe(true);
  });

  describe('where a reader is taken', () => {
    it("takes a turn to the first row its lane wrote inside the turn's span", async () => {
      // The detail panel's "Open in chat" jumps to this seq. A row the lane
      // wrote BEFORE the turn began (seq 1) belongs to an earlier stretch, and
      // the closing row (seq 3) would land the reader at the turn's end.
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        row(1, 'tool_call', null, 60),
        row(2, 'tool_call', null, 75),
        row(3, 'turn_complete', { usage: { durationMs: 30_000 } }, 100),
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.seq)).toEqual([2]);
    });

    it("takes a callee's turn to ITS conversation's row when one member answers two calls at once", async () => {
      // Call c2's turn ran 50–100s, but call c1's conversation on the same member
      // wrote first inside that stretch (seq 2). Landing there would open c1's
      // card for c2's turn.
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        { ...row(2, 'tool_call', null, 55, 'eng'), inCall: 'c1' },
        { ...row(3, 'tool_call', null, 60, 'eng'), inCall: 'c2' },
        {
          ...row(
            4,
            'turn_complete',
            { callId: 'c2', usage: { durationMs: 50_000 } },
            100,
            'eng',
          ),
          inCall: 'c2',
        },
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.seq)).toEqual([3]);
    });

    it('falls back to the closing row when the turn wrote nothing inside its span', async () => {
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        row(4, 'turn_complete', { usage: { durationMs: 30_000 } }, 100),
      ]).read('run-a');

      expect(result.turns.map((turn) => turn.seq)).toEqual([4]);
    });

    it('takes a turn still running to the message that opened it', async () => {
      const result = await build(
        [
          row(0, 'message', { role: 'user' }, 0),
          row(7, 'message', { role: 'user' }, 10),
          row(8, 'tool_call', null, 20),
        ],
        { status: 'running' },
      ).read('run-a');

      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]?.outcome).toBe('running');
      expect(result.turns[0]?.seq).toBe(0);
    });

    it("takes a team member's unfinished turn to the status row that opened it", async () => {
      const result = await build(
        [
          row(0, 'message', { role: 'user' }, 0),
          row(3, 'status', { status: 'running' }, 5, 'qa'),
          row(4, 'tool_call', null, 8, 'qa'),
          row(5, 'status', { status: 'failed' }, 20, 'qa'),
        ],
        {
          teamId: 'wf',
          nodeStates: [{ memberId: 'qa', agentKind: 'claude' }],
        },
      ).read('run-a');

      expect(result.turns).toHaveLength(1);
      expect(result.turns[0]?.outcome).toBe('failed');
      expect(result.turns[0]?.seq).toBe(3);
    });
  });

  describe('the critical path', () => {
    it('chains the work that set the wall clock, with the idle gap between', async () => {
      // `a` works 0–30s, nothing runs 30–40s, `b` works 40–100s. The path is
      // the same fold the thread analysis reads, stated on the card's clock.
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        row(1, 'turn_complete', { usage: { durationMs: 30_000 } }, 30, 'a'),
        row(2, 'turn_complete', { usage: { durationMs: 60_000 } }, 100, 'b'),
      ]).read('run-a');

      expect(result.criticalPath).toEqual([
        { kind: 'work', memberId: 'a', startedAt: iso(0), durationMs: 30_000 },
        {
          kind: 'idle',
          memberId: null,
          startedAt: iso(30),
          durationMs: 10_000,
        },
        { kind: 'work', memberId: 'b', startedAt: iso(40), durationMs: 60_000 },
      ]);
    });

    it('names a wait on the user as its own stretch of the path', async () => {
      const result = await build([
        row(0, 'message', { role: 'user' }, 0),
        row(1, 'turn_complete', { usage: { durationMs: 10_000 } }, 10, 'a'),
        row(2, 'approval_request', { id: 'w', toolName: 'Bash' }, 10, 'b'),
        row(3, 'approval_verdict', { id: 'w', allow: true }, 25, 'b'),
        row(4, 'turn_complete', { usage: { durationMs: 5_000 } }, 30, 'b'),
      ]).read('run-a');

      expect(result.criticalPath.map((segment) => segment.kind)).toEqual([
        'work',
        'waiting_on_user',
        'work',
      ]);
    });
  });

  it('pins every field of a wait span, not only its length', async () => {
    const result = await build([
      row(
        0,
        'approval_request',
        { id: 'a', toolName: 'Bash', requiresUserInteraction: true },
        10,
        'manager',
      ),
      row(1, 'approval_verdict', { id: 'a', allow: false }, 40),
    ]).read('run-a');

    expect(result.waits).toEqual([
      {
        memberId: 'manager',
        question: true,
        toolName: 'Bash',
        allowed: false,
        startedAt: iso(10),
        seq: 0,
        durationMs: 30_000,
      },
    ]);
  });

  it('drops a turn whose reported duration is past what a span can hold', async () => {
    // `new Date` throws past its range, and the throw is uncaught in `read` —
    // so one absurd figure would fail the whole card where every other unusable
    // one costs a single span.
    const result = await build([
      row(0, 'turn_complete', { usage: { durationMs: 1e16 } }, 10),
      row(1, 'turn_complete', { usage: { durationMs: 2_000 } }, 20),
    ]).read('run-a');

    expect(result.turns).toHaveLength(1);
    expect(result.turns[0]?.durationMs).toBe(2_000);
  });

  it('closes a delegate on its OUTCOME even when the row still says open', async () => {
    // The documented ranking: a stated outcome outranks `backgroundOpen`,
    // because a backgrounded delegate's launching call is answered within the
    // second and the outcome is the only field that speaks about the work.
    // Reading the flag first left such a row open here and closed everywhere
    // else.
    const result = await build([
      row(0, 'subagent_info', { id: 'd1', backgroundOpen: true }, 0),
      row(
        1,
        'subagent_info',
        { id: 'd1', backgroundOpen: true, backgroundOutcome: 'completed' },
        15,
      ),
    ]).read('run-a');

    expect(result.delegates).toEqual([
      { memberId: null, startedAt: iso(0), seq: 0, durationMs: 15_000 },
    ]);
  });

  it('says so when it caps a run that holds more than the card can draw', async () => {
    const many = Array.from({ length: 520 }, (_, index) =>
      row(index, 'turn_complete', { usage: { durationMs: 1_000 } }, index),
    );

    const result = await build(many).read('run-a');

    expect(result.turns).toHaveLength(500);
    expect(result.partialReason).toContain('turns');
    // The NEWEST are kept and stay in order — a reversed tail would draw the
    // run backwards rather than shortening it.
    expect(result.turns[0]?.startedAt).toBe(iso(19));
    expect(result.turns.at(-1)?.startedAt).toBe(iso(518));
    // The critical path is folded BEFORE the cap: it still starts at the
    // run's first row, where a path over the kept tail would start at 19s.
    expect(result.criticalPath[0]?.startedAt).toBe(iso(0));
  });

  it('folds every span UNCAPPED for an analysis while the card still caps', async () => {
    const many = Array.from({ length: 520 }, (_, index) =>
      row(index, 'turn_complete', { usage: { durationMs: 1_000 } }, index),
    );
    const service = build(many);

    const folded = await service.fold('run-a');

    expect(folded?.turns).toHaveLength(520);
    expect(folded?.turns[0]?.startedAt).toBe(iso(-1));
    expect((await service.read('run-a')).turns).toHaveLength(500);
  });

  it('folds a snapshot with the working flag recorded for it, not the live status', async () => {
    const rows = [
      row(0, 'message', { role: 'user', text: 'go' }, 0),
      row(1, 'tool_call', { id: 't1' }, 5),
    ];
    // The source has since settled; the analysis recorded it working.
    const service = build(rows, { status: 'completed' });

    const recordedWorking = await service.fold('run-a', 1, undefined, true);
    expect(recordedWorking?.working).toBe(true);
    // The turn open at the snapshot is drawn to the snapshot's last row.
    expect(recordedWorking?.turns).toEqual([
      expect.objectContaining({ outcome: 'running', durationMs: 5_000 }),
    ]);

    const recordedSettled = await service.fold('run-a', 1, undefined, false);
    expect(recordedSettled?.working).toBe(false);
    expect(recordedSettled?.turns).toEqual([]);
  });

  it('folds only the rows at or below the snapshot seq it is given', async () => {
    const service = build([
      row(0, 'message', { role: 'user', text: 'go' }, 0),
      row(1, 'turn_complete', { usage: { costUsd: 0.1 } }, 10),
      row(2, 'message', { role: 'user', text: 'again' }, 20),
      row(3, 'turn_complete', { usage: { costUsd: 0.2 } }, 30),
    ]);

    const folded = await service.fold('run-a', 1);

    expect(folded?.to).toBe(iso(10));
    expect(folded?.totals.costUsd).toBeCloseTo(0.1, 10);
  });

  it('reads no tool row’s payload: tool calls are drawn from the spine alone', async () => {
    const service = build([
      row(0, 'tool_call', { id: 't1' }, 0),
      row(1, 'tool_result', { id: 't1' }, 1),
      row(2, 'turn_complete', { usage: { costUsd: 0.1 } }, 2),
    ]);

    await service.fold('run-a');

    expect(payloadReads.flat()).not.toContain('tool_call');
    expect(payloadReads.flat()).not.toContain('tool_result');
    expect(payloadReads.flat()).toEqual(
      expect.arrayContaining([
        'turn_complete',
        'subagent_info',
        'call_started',
        'call_result',
        'approval_request',
        'approval_verdict',
        'status',
      ]),
    );
  });
});
