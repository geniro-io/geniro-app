import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import {
  AgentKind,
  isTerminalRunStatus,
  type ItemKind,
} from '../../runs/runs.types';
import type {
  RunWaterfallCall,
  RunWaterfallDelegate,
  RunWaterfallLane,
  RunWaterfallModelCost,
  RunWaterfallTurn,
  RunWaterfallWait,
  RunWaterfallWire,
} from '../chat.types';
import type {
  ChatTotalsWire,
  RunWaterfallFold,
  TurnMember,
} from '../chat.types';
import { HOST_QUESTION_TOOL, MAX_WATERFALL_LABEL_CHARS } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import { isUserQuestion } from '../utils/approval-answer';
import { asBoolean, asNumber, asRecord, asString } from '../utils/json-util';
import { splitOf } from '../utils/model-costs';
import { delegateIdOf } from '../utils/open-delegates';
import {
  addPolledSpendToTotals,
  applyPolledSpend,
  nodePolledSpend,
  polledDollars,
  type PolledSpend,
} from '../utils/polled-spend';
import {
  addPromptCacheWarmupSpend,
  type PromptCacheWarmupSpent,
} from '../utils/prompt-cache-warmup-spend';
import {
  snapshotNodePoolProfiles,
  snapshotPoolKinds,
} from '../utils/snapshot-config-dirs';
import { foldThreadTimeline } from '../utils/thread-timeline';
import { foldToolUsage } from '../utils/tool-usage';
import {
  carriesUsage,
  sumUsagePayloads,
  turnAgentKindOf,
  turnMemberOf,
  USAGE_ITEM_KINDS,
  type UsageFigures,
  usageFiguresFrom,
} from '../utils/usage-figures';
import { PolledSpendService } from './polled-spend.service';
import { RunKindRowsCache } from './run-kind-rows.cache';

/**
 * The payload-bearing kinds the waterfall folds into spans.
 *
 * **`tool_call` / `tool_result` are deliberately absent**, and that omission is
 * what makes the read affordable: they outnumber every other kind by orders of
 * magnitude, while the waterfall draws them as a DENSITY — how many landed in
 * each time bucket of each lane — which `ItemDao.timelineSpine`'s projection
 * answers with no payload read at all.
 *
 * What remains is the handful of kinds whose span cannot be reconstructed
 * without reading what they say: a turn's figures, a delegate's open/close
 * flags, a call's participants and status, the id pairing an approval request
 * to its verdict, and a member's own status — the only trace of a turn a cancel
 * cut off before it could write a `turn_complete`. None of them is rewritten
 * once written, so they are read through `RunKindRowsCache`.
 */
const WATERFALL_PAYLOAD_KINDS: readonly ItemKind[] = [
  ...USAGE_ITEM_KINDS,
  'subagent_info',
  'call_started',
  'call_result',
  'approval_request',
  'approval_verdict',
  'status',
];

/**
 * How many spans of each kind one card carries.
 *
 * Generous rather than tight, on `ChatTimelineService`'s reasoning: a real run
 * sits orders of magnitude inside this. What the bound buys is that the response
 * cannot grow without limit, and a run that trips it SAYS so.
 */
const MAX_SPANS_PER_KIND = 500;

/**
 * The longest span this card will draw, in milliseconds — a fortnight.
 *
 * A bound on a figure an AGENT reported, not on anything geniro measured: a
 * value past the Date range makes the span arithmetic throw, and one merely
 * absurd would stretch a lane past every real turn on it. Longer than any run
 * anyone has held open, so a truthful figure is never refused.
 */
const MAX_SPAN_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * How many (lane, tool) pairs the tool breakdown carries.
 *
 * A run reaches a couple of dozen distinct tools; the bound exists so one that
 * loads forty MCP servers cannot grow the response without limit, and tripping
 * it SAYS so through `partialReason` like every other cap here.
 */
const MAX_TOOL_NAMES = 60;

/**
 * How many GROUPS the engine may hand back before the fold collapses them.
 *
 * A separate and much larger bound than the one above, because the two count
 * different things: SQLite groups by the raw `payload.name`, and on the ACP
 * transport that is a per-CALL title — so a cursor member running a thousand
 * shell commands produces a thousand groups that fold into ONE row. The bound
 * is on the query's own answer, and tripping it says so like every other cap
 * here.
 */
const MAX_TOOL_GROUPS = 2_000;

/**
 * One run as money, order and timing on a single wall clock.
 *
 * Its own service rather than another method on `ChatService`, on
 * `ChatTimelineService`'s rule: this reads two projections and folds them, and
 * that class already owns turn execution.
 *
 * Every figure it reports comes from rows geniro already stores — nothing here
 * measures anything new, and the money rule is imported rather than restated
 * (`usage-figures.ts`), because two copies of "null means NOT MEASURED" is how
 * this card and the Stats page come to disagree about the same turns.
 */
@Injectable()
export class ChatWaterfallService {
  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly runDao: RunDao,
    private readonly polledSpend: PolledSpendService,
    private readonly kindRows: RunKindRowsCache,
  ) {}

  async read(runId: string): Promise<RunWaterfallWire> {
    const em = this.em.fork();
    const [folded, toolUse] = await Promise.all([
      this.fold(runId, undefined, em),
      this.itemDao.toolUsage(runId, MAX_TOOL_GROUPS + 1, em),
    ]);
    if (folded === null) {
      return empty();
    }

    const capped: string[] = [];
    const cap = <T>(list: T[], name: string): T[] => {
      if (list.length <= MAX_SPANS_PER_KIND) {
        return list;
      }
      capped.push(name);
      // The NEWEST are kept and stay in order: the card reads left to right
      // through the run, so returning the tail reversed would draw it backwards.
      return list.slice(-MAX_SPANS_PER_KIND);
    };

    const tools = foldToolUsage(toolUse, MAX_TOOL_NAMES);
    if (tools.capped || toolUse.length > MAX_TOOL_GROUPS) {
      capped.push('tools');
    }

    const { working: _working, ...spans } = folded;
    return {
      ...spans,
      criticalPath: criticalPathOf(folded),
      toolUse: tools.toolUse,
      turns: cap(folded.turns, 'turns'),
      calls: cap(folded.calls, 'calls'),
      waits: cap(folded.waits, 'waits'),
      delegates: cap(folded.delegates, 'delegates'),
      partialReason:
        capped.length === 0
          ? null
          : `showing the newest ${MAX_SPANS_PER_KIND} of this run's ${capped.join(' and ')} — it holds more than the card can draw`,
    };
  }

  /**
   * The whole run folded, UNCAPPED — every span the card would draw before
   * {@link read} keeps the newest {@link MAX_SPANS_PER_KIND} of each kind.
   * The thread analysis reads this, because a critical path computed over a
   * capped tail would miss the start of a long run.
   *
   * `maxSeq` stops at a snapshot; null when the run (or the snapshot) has no
   * rows.
   */
  async fold(
    runId: string,
    maxSeq?: number,
    txEm?: EntityManager,
    /**
     * Whether the run was working at `maxSeq`, as recorded when the snapshot
     * was taken; absent reads the live status.
     */
    workingAtSnapshot?: boolean,
  ): Promise<RunWaterfallFold | null> {
    const em = txEm ?? this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    const [spine, payloadRows, nodeStates, delegateSeqs, handOffs] =
      await Promise.all([
        this.itemDao.timelineSpine(runId, em, maxSeq),
        this.kindRows
          .rowsOf(runId, WATERFALL_PAYLOAD_KINDS)
          .then((rows) =>
            maxSeq === undefined
              ? rows
              : rows.filter((row) => row.seq <= maxSeq),
          ),
        this.nodeStateDao.listByRun(runId, em),
        this.itemDao.delegateToolCallSeqs(runId, em, maxSeq),
        run.teamId === null
          ? Promise.resolve([])
          : this.itemDao.poolHandOffRows(runId, em, maxSeq),
      ]);
    const delegated = new Set(delegateSeqs);

    if (spine.length === 0) {
      return null;
    }
    const from = spine[0]!.createdAt.getTime();
    const to = spine[spine.length - 1]!.createdAt.getTime();

    // Whether a span still open at the last row is WORK IN PROGRESS or a
    // record that simply never got its ending. Only the first is drawn: on a
    // settled run an unclosed span has no honest end to be drawn to.
    // A snapshot read takes the working flag recorded when the snapshot was
    // taken, so the same snapshot always folds the same.
    const working = workingAtSnapshot ?? !isTerminalRunStatus(run.status);
    const pooled = poolMembers(run.teamSnapshot);
    const finished = foldTurns(payloadRows, laneRows(spine), pooled);
    const unfinished =
      run.teamId === null
        ? foldUnfinishedChatTurns(spine, payloadRows, working, to)
        : foldUnfinishedNodeTurns(
            [...payloadRows, ...handOffs].sort((a, b) => a.seq - b.seq),
            finished.ends,
            working,
            to,
            pooled,
          );
    const waits = foldWaits(payloadRows);
    const cards = cardTimeOf(waits, payloadRows);
    const turns = withHolds(
      withToolCounts(
        [...finished.turns, ...unfinished].sort(
          (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt),
        ),
        spine,
        delegated,
      ),
      cards,
    );
    const calls = foldCalls(payloadRows, working, to);
    const delegates = foldDelegates(payloadRows);
    // A CHAT is decided by the run, never by the emptiness of `nodeStates` —
    // and that distinction is the whole of a defect this shipped with.
    //
    // A chat DOES carry a node state: `ChatService` files its session under the
    // `agent` pseudo-node, so `nodeStates` is non-empty for every chat that has
    // ever run (measured on a real profile: 191 of them), while its ITEMS carry
    // `nodeId: null` and its lane is therefore keyed null. So the old
    // `nodeStates.length === 0` guard never fired, and the map it was meant to
    // seed was keyed `agent` against a lane asking for null.
    //
    // The visible half was a lane labelled `—` instead of `claude`. The half
    // that matters is the second fallback: a polled-spend chat prices no turn on
    // the wire, so without the run's polled bill its lane reads as costing nothing
    // under a total that carries the real figure — the exact "$0.00 about money
    // nobody measured" this card exists to refuse.
    const isChat = run.teamId === null;
    const agentKinds = new Map<string | null, AgentKind | null>(
      nodeStates.map((state) => [state.memberId, state.agentKind]),
    );

    const pollsSpend = (kind: string | null): boolean =>
      this.polledSpend.pollsSpend(kind);
    const poolKinds = snapshotPoolKinds(run.teamSnapshot);
    const polledByNode = new Map<string | null, PolledSpend>(
      nodeStates
        .filter(
          (state) =>
            pollsSpend(state.agentKind) ||
            (poolKinds.get(state.memberId) ?? []).some(pollsSpend),
        )
        .map((state) => [
          state.memberId,
          nodePolledSpend(state, pollsSpend, poolKinds.get(state.memberId)),
        ]),
    );
    // A chat produces exactly ONE lane, so the run row answers for it whatever
    // key that lane ended up under — which is what keeps this independent of
    // the sentinel a chat's rows happen to be filed under.
    if (isChat) {
      agentKinds.set(null, run.agentKind);
      if (pollsSpend(run.agentKind)) {
        polledByNode.set(null, run);
      }
    }

    const lanes = foldLanes({
      spend: spendByMember(payloadRows, agentKinds, pollsSpend),
      warmed: warmupsByMember(isChat ? [] : nodeStates),
      spine,
      delegated,
      turnStarts: laneTurnStarts(payloadRows),
      turns,
      agentKinds,
      polledByNode,
    });

    const waitedMs = waits.reduce((sum, wait) => sum + wait.durationMs, 0);
    return {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      working,
      lanes,
      turns,
      calls,
      waits,
      delegates,
      // A polled-spend CLI prices no turn on its own wire — its only price is
      // the one polled onto the run and member rows — so the raw sum would report
      // its run as costing nothing while the panel beside this card shows the
      // real figure. Which helper applies is the split `ChatMetricsService`
      // already makes: a single-CLI chat has nothing to add the bill TO, so it
      // REPLACES, while a team's self-pricing members priced their own turns
      // and the polled member's bill goes on top.
      totals: withPolledSpend(
        {
          ...sumUsagePayloads(
            payloadRows
              .filter((row) => carriesUsage(row.kind))
              .map((row) => row.payload),
          ),
          workedMs: agentTimeNetOfCards(payloadRows, cards),
        },
        // A team's own figure judged per TURN, as `ChatMetricsService`
        // totals it: a polled CLI's turns are its bill's to account for.
        sumUsagePayloads(
          payloadRows
            .filter(
              (row) =>
                carriesUsage(row.kind) &&
                (row.memberId === null ||
                  !pollsSpend(
                    turnAgentKindOf(parsed(row.payload)) ??
                      agentKinds.get(row.memberId) ??
                      null,
                  )),
            )
            .map((row) => row.payload),
        ),
        run,
        [...polledByNode.values()],
        nodeStates,
      ),
      // Null rather than 0 when nothing was ever asked: "the run never stopped
      // for anybody" and "every card was answered instantly" are different
      // facts, and only one of them is worth a tile.
      waitedOnUserMs: waits.length === 0 ? null : waitedMs,
    };
  }
}

type PayloadRow = {
  seq: number;
  kind: string;
  payload: string;
  memberId: string | null;
  createdAt: Date;
};

type SpineRow = {
  seq: number;
  kind: string;
  role: string | null;
  memberId: string | null;
  /** The call whose card the row is drawn in — `''` for the member's own flow, null when not stamped yet. */
  inCall?: string | null;
  createdAt: Date;
};

function empty(): RunWaterfallWire {
  const now = new Date().toISOString();
  return {
    from: now,
    to: now,
    lanes: [],
    toolUse: [],
    turns: [],
    calls: [],
    waits: [],
    delegates: [],
    criticalPath: [],
    totals: sumUsagePayloads([]),
    waitedOnUserMs: null,
    partialReason: null,
  };
}

/**
 * The run's critical path, on the wire's clock.
 *
 * Read off the UNCAPPED fold, for the reason `fold` exists: a path computed
 * over a capped tail would start halfway through a long run. Tool spans are
 * not needed — they refine an analysis's per-member figures, never the path.
 */
function criticalPathOf(
  folded: RunWaterfallFold,
): RunWaterfallWire['criticalPath'] {
  const timeline = foldThreadTimeline(
    {
      from: Date.parse(folded.from),
      to: Date.parse(folded.to),
      turns: folded.turns,
      calls: folded.calls,
      waits: folded.waits,
    },
    [],
  );
  return timeline.criticalPath.map((segment) => ({
    kind: segment.kind,
    memberId: segment.memberId,
    startedAt: new Date(segment.startMs).toISOString(),
    durationMs: Math.round(segment.durationMs),
  }));
}

/**
 * The run's totals with whatever its polled-spend CLIs were charged folded in.
 *
 * A chat REPLACES and a team ADDS, which is not a shortcut either way: a
 * polled-spend chat's own turns report no price at all, so there is nothing to
 * add a bill to, while a team's other members priced their turns and
 * replacing would report the polled member's bill as the whole run's cost.
 */
function withPolledSpend(
  totals: ChatTotalsWire,
  /** The turns run on a CLI that prices itself — what a team's bills are added to. */
  selfPriced: ChatTotalsWire,
  run: { teamId: string | null } & PolledSpend,
  perNode: readonly PolledSpend[],
  warmed: readonly PromptCacheWarmupSpent[],
): ChatTotalsWire {
  if (run.teamId === null) {
    return applyPolledSpend(totals, run);
  }
  return addPromptCacheWarmupSpend(
    perNode.reduce(
      (carried, polled) => addPolledSpendToTotals(carried, polled),
      {
        ...totals,
        costUsd: selfPriced.costUsd,
        costedTurns: selfPriced.costedTurns,
      },
    ),
    warmed,
  );
}

function parsed(payload: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(payload));
  } catch {
    return null;
  }
}

/**
 * A turn's span reaches BACK from the row that closed it.
 *
 * `turn_complete` records the end, and the only honest start is that end minus
 * the CLI's own working time. A turn whose CLI reported no duration is dropped
 * rather than drawn at zero width or stretched to a wall clock it never claimed
 * — cursor-agent reports none, and inventing one would put its turns on the
 * card as facts nothing measured.
 */
function foldTurns(
  rows: readonly PayloadRow[],
  laneRows: ReadonlyMap<string | null, readonly LaneRow[]>,
  pooled: PoolMembers,
): { turns: RunWaterfallTurn[]; ends: Map<string, number[]> } {
  const out: RunWaterfallTurn[] = [];
  // Where each DRAWN turn ended, per (member, call) — what the unfinished fold
  // checks a status-bracketed stretch against, so a turn the CLI reported is
  // never drawn a second time as a derived one.
  const ends = new Map<string, number[]>();
  for (const row of rows) {
    if (row.kind !== 'turn_complete') {
      continue;
    }
    const body = parsed(row.payload);
    const usage = asRecord(body?.usage);
    if (usage === null) {
      continue;
    }
    const endedMs = row.createdAt.getTime();
    const reported = asNumber(usage.durationMs);
    // Bounded at BOTH ends. `asNumber` admits any finite number, and a figure
    // past this range makes `new Date` throw `RangeError` — which, uncaught,
    // fails the whole card on one bad row where every other unusable figure
    // here costs a single span.
    const usable =
      reported !== null && reported > 0 && reported <= MAX_SPAN_MS
        ? reported
        : null;
    // A turn the CLI did not time is MEASURED FROM THE ROWS rather than
    // dropped. Every ACP agent reports no timing at all, so dropping meant a
    // cursor callee's lane drew nothing and counted nothing while its caller
    // drew a long bar waiting on it — the picture said the agent had not run.
    const derived = usable === null ? derivedSpan(laneRows, row) : null;
    const durationMs = usable ?? derived;
    if (durationMs === null) {
      continue;
    }
    const key = turnKey(row.memberId, asString(body?.callId));
    ends.set(key, [...(ends.get(key) ?? []), endedMs]);
    out.push({
      memberId: row.memberId,
      callId: boundedLabel(asString(body?.callId)),
      startedAt: new Date(endedMs - durationMs).toISOString(),
      seq: firstSeqWithin(
        laneRows.get(row.memberId),
        endedMs - durationMs,
        endedMs,
        row.seq,
        asString(body?.callId),
      ),
      timingSource: usable === null ? 'derived' : 'cli',
      outcome: 'completed',
      toolCalls: 0,
      delegateToolCalls: 0,
      durationMs,
      workedMs: durationMs,
      holds: [],
      apiMs: asNumber(usage.apiMs),
      ttftMs: asNumber(usage.ttftMs),
      timeToRequestMs: asNumber(usage.timeToRequestMs),
      numTurns: asNumber(usage.numTurns),
      costUsd: asNumber(usage.costUsd),
      estimatedCostUsd: asNumber(usage.estimatedCostUsd),
      modelCosts: readModelCosts(usage.modelCosts, asNumber(usage.costUsd)),
      model: asString(usage.contextModel),
      member: poolMemberOf(pooled, row.memberId, body),
      inputTokens: asNumber(usage.inputTokens),
      outputTokens: asNumber(usage.outputTokens),
      cacheReadTokens: asNumber(usage.cacheReadTokens),
      contextTokens: asNumber(usage.contextTokens),
      contextWindowTokens: asNumber(usage.contextWindowTokens),
    });
  }
  return { turns: out, ends };
}

/**
 * A `turn_complete`'s cost split as the adapter stored it — re-checked against
 * the row's own cost, since the row is read back from disk, and limited to
 * entries the wire can carry.
 */
function readModelCosts(
  value: unknown,
  costUsd: number | null,
): RunWaterfallModelCost[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries: RunWaterfallModelCost[] = [];
  for (const item of value) {
    const entry = asRecord(item);
    const model = asString(entry?.model);
    const cost = asNumber(entry?.costUsd);
    if (
      model === null ||
      cost === null ||
      model.length > MAX_WATERFALL_LABEL_CHARS
    ) {
      return null;
    }
    entries.push({ model, costUsd: cost });
  }
  return splitOf(entries, costUsd);
}

/** Each pooled member's pool members, read from the run's own copy of the team. */
interface PoolMembers {
  /** Whether the member has a pool. */
  has(memberId: string | null): boolean;
  /** Member `n` (1-based) of the member's pool — its CLI and configured model. */
  member(memberId: string | null, n: number | null): TurnMember | null;
}

function poolMembers(snapshot: string | null): PoolMembers {
  const profiles = snapshotNodePoolProfiles(snapshot);
  return {
    has: (memberId) => memberId !== null && profiles.has(memberId),
    member: (memberId, n) => {
      const profile =
        memberId === null || n === null
          ? null
          : (profiles.get(memberId)?.[n - 1] ?? null);
      return profile === null
        ? null
        : { agentKind: profile.agentKind, model: profile.model };
    },
  };
}

/**
 * The pool member a usage row names, or — on a pooled member, for a row naming
 * none — pool member 1 (whose rows are left unnamed); null on a member without a
 * pool.
 */
function poolMemberOf(
  pooled: PoolMembers,
  memberId: string | null,
  body: Record<string, unknown> | null,
): TurnMember | null {
  return pooled.has(memberId)
    ? (turnMemberOf(body) ?? pooled.member(memberId, 1))
    : null;
}

/** One (member, call) conversation — the grain a turn opens and closes on. */
function turnKey(memberId: string | null, callId: string | null): string {
  return `${memberId ?? ''}\u0000${callId ?? ''}`;
}

/**
 * What the usage rows ending a bracketed turn spent — its `error` or its
 * `turn_cancelled`, the rows the lane is priced from too.
 */
interface TurnSpend {
  costUsd: number | null;
  estimatedCostUsd: number | null;
}

function addSpend(
  spend: TurnSpend | undefined,
  figures: UsageFigures | null,
): TurnSpend | undefined {
  if (figures === null) {
    return spend;
  }
  return {
    costUsd: addMeasured(spend?.costUsd ?? null, figures.costUsd),
    estimatedCostUsd: addMeasured(
      spend?.estimatedCostUsd ?? null,
      figures.estimatedCostUsd,
    ),
  };
}

/**
 * A turn bracketed by rows rather than reported by its CLI: a span, an
 * outcome and what its own usage rows spent — the CLI states its other figures
 * only on the `turn_complete` this turn never wrote.
 *
 * Null for a span past what the card will draw, on `foldTurns`' own bound.
 */
function bracketedTurn(
  memberId: string | null,
  startMs: number,
  endMs: number,
  outcome: RunWaterfallTurn['outcome'],
  /** The row that opened the stretch — where a reader is taken for it. */
  seq: number,
  member: TurnMember | null,
  callId: string | null,
  spent: TurnSpend | null,
): RunWaterfallTurn | null {
  const durationMs = Math.max(0, endMs - startMs);
  if (durationMs > MAX_SPAN_MS) {
    return null;
  }
  return {
    memberId,
    callId: boundedLabel(callId),
    startedAt: new Date(startMs).toISOString(),
    seq,
    timingSource: 'derived',
    outcome,
    toolCalls: 0,
    delegateToolCalls: 0,
    durationMs,
    workedMs: durationMs,
    holds: [],
    apiMs: null,
    ttftMs: null,
    timeToRequestMs: null,
    numTurns: null,
    costUsd: spent?.costUsd ?? null,
    estimatedCostUsd: spent?.estimatedCostUsd ?? null,
    modelCosts: null,
    model: null,
    member,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    contextTokens: null,
    contextWindowTokens: null,
  };
}

/**
 * A TEAM member's turns that no `turn_complete` drew — still running, failed,
 * or cancelled — read off the executor's status rows.
 *
 * A status row carries the member and, for a callee sub-turn, the call: `running`
 * opens that conversation's turn and the next status for it closes the turn.
 * The pair is drawn only when no reported turn ENDED inside it, which is what
 * keeps a finished turn from appearing twice. One still open at the last row is
 * drawn up to that row, and only while the run works: on a settled run it is a
 * record that lost its ending, not work in progress.
 */
function foldUnfinishedNodeTurns(
  rows: readonly PayloadRow[],
  ends: ReadonlyMap<string, readonly number[]>,
  working: boolean,
  to: number,
  pooled: PoolMembers,
): RunWaterfallTurn[] {
  const open = new Map<
    string,
    {
      memberId: string | null;
      startMs: number;
      seq: number;
      callId: string | null;
    }
  >();
  // The pool member running each conversation's open attempt: the one its
  // own usage rows (its `error`, its `turn_cancelled`) name, else the one the
  // conversation was last handed to — the only record of who ran a turn that
  // ended without a `turn_complete`.
  const members = new Map<string, TurnMember | null>();
  const handedTo = new Map<string, TurnMember | null>();
  const spent = new Map<string, TurnSpend>();
  const out: RunWaterfallTurn[] = [];
  const settle = (
    key: string,
    started: {
      memberId: string | null;
      startMs: number;
      seq: number;
      callId: string | null;
    },
    endMs: number,
    outcome: RunWaterfallTurn['outcome'],
  ): void => {
    const spend = spent.get(key) ?? null;
    spent.delete(key);
    const reported = (ends.get(key) ?? []).some(
      (ended) => ended >= started.startMs && ended <= endMs,
    );
    if (reported) {
      return;
    }
    const turn = bracketedTurn(
      started.memberId,
      started.startMs,
      endMs,
      outcome,
      started.seq,
      members.get(key) ?? null,
      started.callId,
      spend,
    );
    if (turn !== null) {
      out.push(turn);
    }
  };
  for (const row of rows) {
    if (row.kind === 'system') {
      // A hand-off ends the member's attempt as failed — the pool hands on
      // only on a failure — and the turn goes on under the member it names.
      const body = parsed(row.payload);
      const key = turnKey(row.memberId, asString(body?.callId));
      const to = pooled.member(row.memberId, asNumber(body?.member));
      handedTo.set(key, to);
      const started = open.get(key);
      if (started !== undefined) {
        const atMs = row.createdAt.getTime();
        members.set(
          key,
          members.get(key) ??
            pooled.member(row.memberId, asNumber(body?.fromMember)),
        );
        settle(key, started, atMs, 'failed');
        open.set(key, {
          memberId: started.memberId,
          startMs: atMs,
          seq: row.seq,
          callId: started.callId,
        });
        members.set(key, to);
      }
      continue;
    }
    if (row.kind !== 'status') {
      if (carriesUsage(row.kind)) {
        const body = parsed(row.payload);
        const key = turnKey(row.memberId, asString(body?.callId));
        if (open.has(key)) {
          members.set(key, poolMemberOf(pooled, row.memberId, body));
          const spend = addSpend(spent.get(key), usageFiguresFrom(body));
          if (spend !== undefined) {
            spent.set(key, spend);
          }
        }
      }
      continue;
    }
    const body = parsed(row.payload);
    const status = asString(body?.status);
    const memberId = row.memberId ?? asString(body?.nodeId);
    const key = turnKey(memberId, asString(body?.callId));
    const atMs = row.createdAt.getTime();
    if (status === 'running') {
      // The EARLIEST open is the start: a pass re-announcing `running` for a
      // turn already under way must not shrink it to its tail.
      if (!open.has(key)) {
        open.set(key, {
          memberId,
          startMs: atMs,
          seq: row.seq,
          callId: asString(body?.callId),
        });
        members.set(
          key,
          handedTo.get(key) ??
            (memberId !== null && asString(body?.callId) === null
              ? pooled.member(memberId, 1)
              : null),
        );
      }
      continue;
    }
    const started = open.get(key);
    if (started === undefined) {
      continue;
    }
    open.delete(key);
    if (
      status === 'completed' ||
      status === 'failed' ||
      status === 'cancelled'
    ) {
      settle(key, started, atMs, status);
    }
    spent.delete(key);
  }
  if (working) {
    for (const [key, started] of open) {
      settle(key, started, to, 'running');
    }
  }
  return out;
}

/**
 * A CHAT's turns that no `turn_complete` drew, read off the spine.
 *
 * A chat writes no status rows, so its turn is bracketed by what it does
 * write: the user's message opens one, and the turn's own terminal row closes
 * it — `turn_complete` (already drawn by `foldTurns`), `error` or
 * `turn_cancelled`. The last message still unanswered while the run works is
 * the turn in progress.
 */
function foldUnfinishedChatTurns(
  spine: readonly SpineRow[],
  payloadRows: readonly PayloadRow[],
  working: boolean,
  to: number,
): RunWaterfallTurn[] {
  const usageAt = new Map(
    payloadRows
      .filter((row) => carriesUsage(row.kind))
      .map((row) => [row.seq, usageFiguresFrom(parsed(row.payload))]),
  );
  const out: RunWaterfallTurn[] = [];
  let open: { atMs: number; seq: number } | null = null;
  const close = (
    endMs: number,
    outcome: RunWaterfallTurn['outcome'],
    closingSeq: number | null,
  ): void => {
    if (open === null) {
      return;
    }
    const turn = bracketedTurn(
      null,
      open.atMs,
      endMs,
      outcome,
      open.seq,
      null,
      null,
      closingSeq === null
        ? null
        : (addSpend(undefined, usageAt.get(closingSeq) ?? null) ?? null),
    );
    if (turn !== null) {
      out.push(turn);
    }
  };
  for (const row of spine) {
    if (row.memberId !== null) {
      continue;
    }
    const atMs = row.createdAt.getTime();
    if (row.kind === 'message' && row.role === 'user') {
      open ??= { atMs, seq: row.seq };
    } else if (row.kind === 'turn_complete') {
      open = null;
    } else if (row.kind === 'error' || row.kind === 'turn_cancelled') {
      close(atMs, row.kind === 'error' ? 'failed' : 'cancelled', row.seq);
      open = null;
    }
  }
  if (working) {
    close(to, 'running', null);
  }
  return out;
}

/**
 * Each turn's tool counts: the lane's tool calls inside its span, the agent's
 * own apart from its CLI sub-agents' (`delegated`, by seq).
 *
 * A delegate's calls land in the lane, and so the turn, that launched it. Two
 * concurrent calls on one member overlap, and a tool call inside both is counted
 * in both: the spine names no call, and the figure says what happened while the
 * turn ran rather than claiming an owner.
 */
function withToolCounts(
  turns: RunWaterfallTurn[],
  spine: readonly SpineRow[],
  delegated: ReadonlySet<number>,
): RunWaterfallTurn[] {
  const own = new Map<string | null, number[]>();
  const delegates = new Map<string | null, number[]>();
  for (const row of spine) {
    if (row.kind !== 'tool_call') {
      continue;
    }
    const byLane = delegated.has(row.seq) ? delegates : own;
    const times = byLane.get(row.memberId);
    if (times === undefined) {
      byLane.set(row.memberId, [row.createdAt.getTime()]);
    } else {
      times.push(row.createdAt.getTime());
    }
  }
  for (const times of [...own.values(), ...delegates.values()]) {
    times.sort((a, b) => a - b);
  }
  const inside = (
    times: readonly number[] | undefined,
    turn: RunWaterfallTurn,
  ): number => {
    if (times === undefined) {
      return 0;
    }
    const startMs = Date.parse(turn.startedAt);
    // Both ends inclusive: a tool call landing on the very instant a turn
    // opened or closed belongs to it.
    return (
      countBefore(times, (at) => at <= startMs + turn.durationMs) -
      countBefore(times, (at) => at < startMs)
    );
  };
  return turns.map((turn) => ({
    ...turn,
    toolCalls: inside(own.get(turn.memberId), turn),
    delegateToolCalls: inside(delegates.get(turn.memberId), turn),
  }));
}

/** How many leading entries of sorted `times` satisfy `before` (a prefix test). */
function countBefore(
  times: readonly number[],
  before: (at: number) => boolean,
): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (before(times[mid]!)) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/**
 * When each lane wrote something, in order — the evidence a derived span reads.
 *
 * Built off the SPINE, which carries no payload, so this costs nothing beyond
 * the walk the fold already makes.
 */
function laneRows(spine: readonly SpineRow[]): Map<string | null, LaneRow[]> {
  const byLane = new Map<string | null, LaneRow[]>();
  for (const row of spine) {
    const entry = {
      at: row.createdAt.getTime(),
      seq: row.seq,
      inCall: row.inCall ?? null,
    };
    const own = byLane.get(row.memberId);
    if (own === undefined) {
      byLane.set(row.memberId, [entry]);
    } else {
      own.push(entry);
    }
  }
  return byLane;
}

/** One row a lane wrote: when, its seq, and the call it is drawn in. */
type LaneRow = { at: number; seq: number; inCall: string | null };

/**
 * Where a reader is taken for a turn: the first row its lane wrote inside the
 * turn's span, which is the turn's own opening in the transcript. A turn that
 * wrote nothing inside its span falls back to the row that closed it, which
 * always exists. (A derived span starts AT the lane's previous row, so a
 * derived turn lands on the row its bar is drawn from.)
 *
 * Matched on the turn's CONVERSATION as well as its member: one member can answer
 * two calls at once, and the other call's row inside the same stretch would
 * open the wrong card. A row not stamped with its call yet (`inCall` null)
 * still counts — it is the member's, and the closing row is no closer.
 */
function firstSeqWithin(
  rows: readonly LaneRow[] | undefined,
  startMs: number,
  endMs: number,
  closingSeq: number,
  callId: string | null,
): number {
  const conversation = callId ?? '';
  const first = rows?.find(
    (row) =>
      row.at >= startMs &&
      row.at <= endMs &&
      (row.inCall === null || row.inCall === conversation),
  );
  return first?.seq ?? closingSeq;
}

/**
 * How long a turn took, measured from the rows its own lane wrote.
 *
 * The stretch runs from the lane's PREVIOUS row to this `turn_complete` — the
 * turn is, by definition, everything the agent did since it last stopped. The
 * renderer states this as derived rather than drawing it as the CLI's own
 * figure, and `workedMs` deliberately never includes it.
 *
 * Null when the lane wrote nothing before this row (its very first turn
 * produced no tool call, no message, nothing) — there is no evidence of a
 * stretch, so nothing is invented.
 */
function derivedSpan(
  laneRows: ReadonlyMap<string | null, readonly LaneRow[]>,
  row: PayloadRow,
): number | null {
  const rows = laneRows.get(row.memberId);
  if (rows === undefined) {
    return null;
  }
  const endedMs = row.createdAt.getTime();
  let previous: number | null = null;
  for (const { at } of rows) {
    if (at >= endedMs) {
      break;
    }
    previous = at;
  }
  if (previous === null) {
    return null;
  }
  const span = endedMs - previous;
  return span > 0 && span <= MAX_SPAN_MS ? span : null;
}

/**
 * `call_started` opens a span and the `call_result` carrying its id closes it.
 *
 * A call still unanswered at the last row is drawn up to it while the run
 * works — it is the stretch a caller is waiting on RIGHT NOW, and leaving it
 * off drew a callee hard at work beside a caller that had asked it nothing.
 */
function foldCalls(
  rows: readonly PayloadRow[],
  working: boolean,
  to: number,
): RunWaterfallCall[] {
  const open = new Map<
    string,
    {
      row: PayloadRow;
      body: Record<string, unknown>;
      parentCallId: string | null;
    }
  >();
  // A fresh call opens a conversation named after itself; a continuation
  // goes on in the conversation of the call it continues. A callee's call
  // names the conversation it was made from, and its parent is the newest call
  // of that conversation started before it.
  const conversationOf = new Map<string, string>();
  const newestIn = new Map<string, string>();
  const out: RunWaterfallCall[] = [];
  const span = (
    callId: string,
    started: {
      row: PayloadRow;
      body: Record<string, unknown>;
      parentCallId: string | null;
    },
    status: string | null,
    running: boolean,
    endMs: number,
  ): RunWaterfallCall => ({
    callId: callId.slice(0, MAX_WATERFALL_LABEL_CHARS),
    parentCallId: boundedLabel(started.parentCallId),
    callerMemberId: asString(started.body.callerNodeId),
    calleeMemberId: asString(started.body.calleeNodeId),
    mode: asString(started.body.mode),
    status,
    running,
    startedAt: started.row.createdAt.toISOString(),
    seq: started.row.seq,
    durationMs: Math.max(0, endMs - started.row.createdAt.getTime()),
  });
  for (const row of rows) {
    const body = parsed(row.payload);
    const callId = asString(body?.callId);
    if (body === null || callId === null) {
      continue;
    }
    if (row.kind === 'call_started') {
      const thread = asString(body.thread);
      const conversation =
        thread === null ? callId : (conversationOf.get(thread) ?? thread);
      conversationOf.set(callId, conversation);
      const madeIn = asString(body.callerConversationId);
      open.set(callId, {
        row,
        body,
        parentCallId: madeIn === null ? null : (newestIn.get(madeIn) ?? null),
      });
      newestIn.set(conversation, callId);
      continue;
    }
    if (row.kind !== 'call_result') {
      continue;
    }
    const started = open.get(callId);
    if (started === undefined) {
      continue;
    }
    open.delete(callId);
    out.push(
      span(
        callId,
        started,
        asString(body.status),
        false,
        row.createdAt.getTime(),
      ),
    );
  }
  if (working) {
    for (const [callId, started] of open) {
      out.push(span(callId, started, null, true, to));
    }
  }
  return out;
}

/** A label cut to what the wire carries, or null. */
function boundedLabel(value: string | null): string | null {
  return value === null ? null : value.slice(0, MAX_WATERFALL_LABEL_CHARS);
}

/**
 * An approval card and the verdict that answered it.
 *
 * A card the user never answered has no span: its stretch has not ended, and
 * drawing it to the end of the run would report a wait nobody has finished
 * waiting as though they had.
 */
function foldWaits(rows: readonly PayloadRow[]): RunWaterfallWait[] {
  const open = new Map<
    string,
    { row: PayloadRow; body: Record<string, unknown> }
  >();
  const out: RunWaterfallWait[] = [];
  for (const row of rows) {
    const body = parsed(row.payload);
    const id = asString(body?.id);
    if (body === null || id === null) {
      continue;
    }
    if (row.kind === 'approval_request') {
      open.set(id, { row, body });
      continue;
    }
    if (row.kind !== 'approval_verdict') {
      continue;
    }
    const started = open.get(id);
    if (started === undefined) {
      continue;
    }
    open.delete(id);
    out.push({
      memberId: started.row.memberId,
      // TWO ways a card is a question, because the two channels state it
      // differently: a CLI with a question tool of its own sets the flag, while
      // a question raised through geniro's own `ask_user_question` names that
      // tool and sets nothing — so reading the flag alone labelled every
      // host-raised question a permission request.
      question:
        asBoolean(started.body.requiresUserInteraction) === true ||
        isUserQuestion(
          HOST_QUESTION_TOOL,
          asString(started.body.toolName) ?? '',
        ),
      toolName: asString(started.body.toolName),
      allowed: asBoolean(body.allow),
      startedAt: started.row.createdAt.toISOString(),
      seq: started.row.seq,
      durationMs: Math.max(
        0,
        row.createdAt.getTime() - started.row.createdAt.getTime(),
      ),
    });
  }
  return out;
}

/**
 * A delegate runs from the announcement that opened it to the one that reported
 * its outcome — both of which are `subagent_info` rows carrying the same id.
 */
function foldDelegates(rows: readonly PayloadRow[]): RunWaterfallDelegate[] {
  const open = new Map<string, PayloadRow>();
  const out: RunWaterfallDelegate[] = [];
  for (const row of rows) {
    if (row.kind !== 'subagent_info') {
      continue;
    }
    const body = parsed(row.payload);
    // `delegateIdOf` rather than a second reading of the same field: it is the
    // exported rule the stranded-delegate fold and the renderer both key on,
    // and it refuses an empty id, which every row carrying one would otherwise
    // merge into a single phantom delegate.
    const id = delegateIdOf(body);
    if (body === null || id === null) {
      continue;
    }
    // OUTCOME FIRST, which is `open-delegates.ts`'s documented ranking and the
    // one the renderer mirrors: a backgrounded delegate's launching call is
    // answered within the second, so a stated outcome is the only field that
    // speaks about the WORK. Reading `backgroundOpen` first made a row
    // carrying both read as open here and closed everywhere else.
    const closed =
      asString(body.backgroundOutcome) !== null ||
      asBoolean(body.backgroundOpen) === false;
    if (!closed) {
      // The launch is announced once and then re-announced with facts as they
      // arrive, so the EARLIEST open is the start.
      if (asBoolean(body.backgroundOpen) === true && !open.has(id)) {
        open.set(id, row);
      }
      continue;
    }
    const started = open.get(id);
    if (started === undefined) {
      continue;
    }
    open.delete(id);
    out.push({
      memberId: started.memberId,
      startedAt: started.createdAt.toISOString(),
      seq: started.seq,
      durationMs: Math.max(
        0,
        row.createdAt.getTime() - started.createdAt.getTime(),
      ),
    });
  }
  return out;
}

/**
 * How many turns each lane OPENED, from the status rows that record one.
 *
 * A `turn_complete` is written when a turn ENDS, so a run cancelled mid-flight
 * leaves none — and the lane then reported `0 turns` beside the hundred and
 * thirty-six tool calls that turn had made, which is the contradiction this
 * answers. REPORTED as exactly that.
 *
 * Only the executor writes these: measured on a real install, every chat run
 * has zero `status` rows against hundreds of `turn_complete`s, so this is a
 * count of what a TEAM recorded and never the whole answer — the caller
 * takes whichever channel saw more of the run.
 */
function laneTurnStarts(
  payloadRows: readonly PayloadRow[],
): Map<string | null, number> {
  const starts = new Map<string | null, number>();
  for (const row of payloadRows) {
    if (row.kind !== 'status') {
      continue;
    }
    if (asString(parsed(row.payload)?.status) !== 'running') {
      continue;
    }
    starts.set(row.memberId, (starts.get(row.memberId) ?? 0) + 1);
  }
  return starts;
}

/**
 * What one member's usage rows spent: the figures its lane is priced from.
 */
interface MemberSpend {
  /** The rows that priced themselves; a polled bill is added on top ({@link laneCost}). */
  selfPricedCostUsd: number | null;
  /** Every row the member wrote with an estimate, as the header sums them. */
  estimatedCostUsd: number | null;
}

/**
 * What each member's usage rows spent, read off EVERY usage row it wrote: a
 * turn the lane draws, a failed attempt, a cancelled one. The header sums all of
 * them, so a lane counting only its drawn turns would not add up to the run. A
 * row of a polled-spend CLI is left out of the self-priced figure, since that
 * CLI's bill is its price.
 */
function spendByMember(
  rows: readonly PayloadRow[],
  agentKinds: ReadonlyMap<string | null, AgentKind | null>,
  pollsSpend: (kind: string | null) => boolean,
): Map<string | null, MemberSpend> {
  const spend = new Map<string | null, MemberSpend>();
  for (const row of rows) {
    if (!carriesUsage(row.kind)) {
      continue;
    }
    const body = parsed(row.payload);
    const figures = usageFiguresFrom(body);
    if (figures === null) {
      continue;
    }
    const current = spend.get(row.memberId) ?? {
      selfPricedCostUsd: null,
      estimatedCostUsd: null,
    };
    const selfPriced =
      figures.costUsd !== null &&
      !pollsSpend(
        turnAgentKindOf(body) ?? agentKinds.get(row.memberId) ?? null,
      );
    spend.set(row.memberId, {
      selfPricedCostUsd: selfPriced
        ? addMeasured(current.selfPricedCostUsd, figures.costUsd)
        : current.selfPricedCostUsd,
      estimatedCostUsd: addMeasured(
        current.estimatedCostUsd,
        figures.estimatedCostUsd,
      ),
    });
  }
  return spend;
}

/** A total with one measured figure added; an unmeasured figure adds nothing. */
function addMeasured(
  total: number | null,
  figure: number | null,
): number | null {
  return figure === null ? total : (total ?? 0) + figure;
}

/**
 * A lane's price: its self-priced spend with a priced polled bill added on top
 * (the bill alone on a lane with none). Null, not 0, when neither was measured:
 * reporting unmeasured work as free is a claim about money nothing made.
 */
function laneCost(
  polled: number | null,
  selfPriced: number | null,
): number | null {
  return polled === null ? selfPriced : polled + (selfPriced ?? 0);
}

/** Each member's node-state warm-ups, the spend {@link addPromptCacheWarmupSpend} adds to its lane. */
function warmupsByMember(
  states: readonly {
    memberId: string | null;
    promptCacheWarmupCostUsd: number;
  }[],
): Map<string | null, PromptCacheWarmupSpent[]> {
  const byMember = new Map<string | null, PromptCacheWarmupSpent[]>();
  for (const state of states) {
    const own = byMember.get(state.memberId);
    if (own === undefined) {
      byMember.set(state.memberId, [state]);
    } else {
      own.push(state);
    }
  }
  return byMember;
}

interface CardStretch {
  startMs: number;
  endMs: number;
}

/**
 * A closed approval card, with the conversation that raised it: `null` for the
 * member's own, a call id for a call's — the `callId` its row carries, as a
 * turn's does. Not `inCall`: a card is filed in its caller's flow.
 */
interface Card extends CardStretch {
  conversation: string | null;
}

/** Per member, the approval cards it raised. */
type CardTime = ReadonlyMap<string | null, readonly Card[]>;

/** The conversation a usage or card row names. */
function conversationOf(payload: string): string | null {
  return boundedLabel(asString(parsed(payload)?.callId));
}

function cardTimeOf(
  waits: readonly RunWaterfallWait[],
  rows: readonly PayloadRow[],
): CardTime {
  const conversations = new Map(
    rows
      .filter((row) => row.kind === 'approval_request')
      .map((row) => [row.seq, conversationOf(row.payload)]),
  );
  const byMember = new Map<string | null, Card[]>();
  for (const wait of waits) {
    const startMs = Date.parse(wait.startedAt);
    const card = {
      startMs,
      endMs: startMs + wait.durationMs,
      conversation: conversations.get(wait.seq) ?? null,
    };
    byMember.set(wait.memberId, [...(byMember.get(wait.memberId) ?? []), card]);
  }
  return byMember;
}

/**
 * The stretches of `[startMs, endMs]` a card of this member's conversation was
 * open, merged so no moment counts twice. A card of another conversation — a
 * parallel instance of the same member answering another call — takes nothing
 * out.
 */
function holdsWithin(
  cards: CardTime,
  memberId: string | null,
  conversation: string | null,
  startMs: number,
  endMs: number,
): CardStretch[] {
  const clipped = (cards.get(memberId) ?? [])
    .filter((card) => card.conversation === conversation)
    .map((card) => ({
      startMs: Math.max(card.startMs, startMs),
      endMs: Math.min(card.endMs, endMs),
    }))
    .filter((stretch) => stretch.endMs > stretch.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const merged: CardStretch[] = [];
  for (const stretch of clipped) {
    const last = merged[merged.length - 1];
    if (last !== undefined && stretch.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, stretch.endMs);
    } else {
      merged.push({ ...stretch });
    }
  }
  return merged;
}

function heldMs(stretches: readonly CardStretch[]): number {
  return stretches.reduce(
    (sum, stretch) => sum + stretch.endMs - stretch.startMs,
    0,
  );
}

/** Each turn's card stretches, and its span less them as the time it worked. */
function withHolds(
  turns: readonly RunWaterfallTurn[],
  cards: CardTime,
): RunWaterfallTurn[] {
  return turns.map((turn) => {
    const startMs = Date.parse(turn.startedAt);
    const holds = holdsWithin(
      cards,
      turn.memberId,
      turn.callId,
      startMs,
      startMs + turn.durationMs,
    );
    return {
      ...turn,
      workedMs: Math.max(0, turn.durationMs - heldMs(holds)),
      holds: holds.map((stretch) => ({
        startedAt: new Date(stretch.startMs).toISOString(),
        durationMs: stretch.endMs - stretch.startMs,
      })),
    };
  });
}

/**
 * The run's agent time: each usage row's own CLI-timed duration, less the time
 * a card of its conversation was open inside it. Null when no row carried a
 * timing.
 */
function agentTimeNetOfCards(
  rows: readonly PayloadRow[],
  cards: CardTime,
): number | null {
  let total: number | null = null;
  for (const row of rows) {
    if (!carriesUsage(row.kind)) {
      continue;
    }
    const durationMs =
      usageFiguresFrom(parsed(row.payload))?.durationMs ?? null;
    if (durationMs === null) {
      continue;
    }
    const endMs = row.createdAt.getTime();
    total =
      (total ?? 0) +
      Math.max(
        0,
        durationMs -
          heldMs(
            holdsWithin(
              cards,
              row.memberId,
              conversationOf(row.payload),
              endMs - durationMs,
              endMs,
            ),
          ),
      );
  }
  return total;
}

/**
 * One lane per member that did anything, in the order the run first reached it.
 *
 * The tool count is read off the SPINE, which carries no payload — which is
 * what makes a lane affordable on a run holding thousands of tool calls.
 *
 * A DELEGATE's tool calls land in the lane of the agent that launched it and
 * are counted apart (`delegated`, the seqs `ItemDao.delegateToolCallSeqs`
 * found): `toolCalls` is the agent's own, matching the `Run.toolCalls` its
 * agent card states, and `delegateToolCalls` its CLI sub-agents'.
 */
function foldLanes(input: {
  spine: readonly SpineRow[];
  /** Seqs of the spine's sub-agent tool calls. */
  delegated: ReadonlySet<number>;
  turnStarts: ReadonlyMap<string | null, number>;
  turns: readonly RunWaterfallTurn[];
  agentKinds: ReadonlyMap<string | null, AgentKind | null>;
  polledByNode: ReadonlyMap<string | null, PolledSpend>;
  /** Per lane, what its usage rows spent ({@link spendByMember}). */
  spend: ReadonlyMap<string | null, MemberSpend>;
  /** Per lane, the prompt-cache warm-ups its member's node recorded. */
  warmed: ReadonlyMap<string | null, readonly PromptCacheWarmupSpent[]>;
}): RunWaterfallLane[] {
  const {
    spine,
    delegated,
    turnStarts,
    turns,
    agentKinds,
    polledByNode,
    spend,
    warmed,
  } = input;
  type LaneCounts = {
    toolCalls: number;
    delegateToolCalls: number;
    turnRows: number;
  };
  const lanes = new Map<string | null, LaneCounts>();
  const laneFor = (memberId: string | null): LaneCounts => {
    const existing = lanes.get(memberId);
    if (existing !== undefined) {
      return existing;
    }
    const fresh = { toolCalls: 0, delegateToolCalls: 0, turnRows: 0 };
    lanes.set(memberId, fresh);
    return fresh;
  };

  for (const row of spine) {
    // A lane is opened by a row that IS work — a tool call or a finished turn.
    // Opening one for every row instead put a lane under the `nodeId: null` a
    // team run files its own seed message and terminal row under, which
    // drew an empty lane named `agent` beside the real ones. `turn_complete`
    // has to open one too: a member that only ever called an agent, with no tool
    // call of its own, still did something.
    if (row.kind !== 'tool_call' && row.kind !== 'turn_complete') {
      continue;
    }
    const lane = laneFor(row.memberId);
    if (row.kind !== 'tool_call') {
      // Counted HERE, off the row, and never from the drawable spans: a CLI
      // that reports no timing has no span, and counting spans is what made a
      // cursor lane read `0 turns` beside its own 130 tool calls.
      lane.turnRows += 1;
      continue;
    }
    if (delegated.has(row.seq)) {
      lane.delegateToolCalls += 1;
    } else {
      lane.toolCalls += 1;
    }
  }
  // A turn still running is work too, even before it has called a tool — an
  // agent's first minutes are routinely spent reading its brief and thinking.
  // Opened AFTER the walk, so such a lane lands last, which is also where the
  // run most recently reached.
  for (const turn of turns) {
    if (turn.outcome === 'running') {
      laneFor(turn.memberId);
    }
  }

  return (
    [...lanes.entries()]
      .map(([memberId, lane]) => {
        const timed = turns.filter(
          (turn) => turn.memberId === memberId && turn.timingSource === 'cli',
        );
        const memberSpend = spend.get(memberId);
        const priced = addPromptCacheWarmupSpend(
          {
            // A polled-spend lane's price is the POLLED bill plus what its other
            // turns cost; a lane with no polled bill is priced by its own rows.
            costUsd: laneCost(
              polledDollars(polledByNode.get(memberId)),
              memberSpend?.selfPricedCostUsd ?? null,
            ),
            estimatedCostUsd: memberSpend?.estimatedCostUsd ?? null,
          },
          warmed.get(memberId) ?? [],
        );
        return {
          memberId,
          agentKind: agentKinds.get(memberId) ?? null,
          costUsd: priced.costUsd,
          estimatedCostUsd: priced.estimatedCostUsd,
          // Whichever channel saw more of this lane's turns. They record
          // different moments — a status row when a turn OPENS (written by the
          // executor alone), a `turn_complete` when one ENDS — so neither is
          // the whole answer on its own: a chat writes no status row at all,
          // and a cancelled team member writes no completion. Taking the
          // larger is what keeps `0 turns · 136 tools` off the card without
          // inventing a turn: both figures are counts of rows the run really
          // wrote.
          turns: Math.max(lane.turnRows, turnStarts.get(memberId) ?? 0),
          toolCalls: lane.toolCalls,
          delegateToolCalls: lane.delegateToolCalls,
          // The CLI's OWN time only, less the cards that held each turn. A
          // derived span is drawn so the lane is visible; summing it here would
          // report a measurement nobody made.
          workedMs:
            timed.length === 0
              ? null
              : timed.reduce((sum, turn) => sum + turn.workedMs, 0),
        } satisfies RunWaterfallLane;
      })
      // A lane survives on EVIDENCE OF WORK — a tool call, or a turn that can
      // be placed on the clock — and never on its turn COUNT, which is now read
      // off the rows. A team files its seed message and its run-level
      // terminal row under `nodeId: null`, and that terminal row is a
      // `turn_complete` with no duration and no lane of its own: counted, it
      // put an empty lane named `agent` beside the real ones, taking the first
      // colour. A derived span needs a previous row in the lane, which that row
      // does not have, so the two cases stay apart by construction.
      .filter(
        (lane) =>
          lane.toolCalls + lane.delegateToolCalls > 0 ||
          turns.some((turn) => turn.memberId === lane.memberId),
      )
  );
}
