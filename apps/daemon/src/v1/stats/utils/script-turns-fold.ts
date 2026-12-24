import {
  HOST_EXECUTE_TOOL,
  MIN_COMPARED_TURNS,
  SCRIPT_TURN_GROUPS,
  type ScriptTurnGroup,
  type ScriptTurnGroupWire,
} from '../../agents/chat.types';
import { HOST_MCP_SERVER_NAME } from '../../agents/utils/host-question';
import type { ScriptOrigin } from '../stats.types';

/** One finished turn's ledger row, with the figures the comparison reads. */
export interface ScriptTurnRow {
  runId: string;
  memberId: string | null;
  seq: number;
  agentKind: string | null;
  model: string | null;
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  durationMs: number | null;
  heldMs: number | null;
  numTurns: number | null;
}

/** Where a member's turn ended in its run: what tells one turn's calls from the last's. */
export interface TurnEnd {
  runId: string;
  memberId: string | null;
  seq: number;
}

/** One journaled tool call, as the comparison reads it. */
export interface TurnCallRow {
  runId: string;
  memberId: string | null;
  seq: number;
  tool: string;
  mcpServer: string | null;
  ok: boolean;
  origin: ScriptOrigin | null;
}

interface GroupTally {
  agentKind: string | null;
  model: string | null;
  group: ScriptTurnGroup;
  turns: number;
  actions: number;
  failedActions: number;
  modelCalls: number;
  turnsWithModelCalls: number;
  actionsInTurnsWithModelCalls: number;
  tokens: number;
  turnsWithTokens: number;
  costUsd: number;
  pricedTurns: number;
  workedMs: number;
  timedTurns: number;
}

/** Group tallies across windows of runs, keyed by agent, model and group. */
export type ScriptTurnTallies = Map<string, GroupTally>;

const keyOf = (runId: string, memberId: string | null): string =>
  `${runId}\u0000${memberId ?? ''}`;

function sortedBy<T>(
  rows: readonly T[],
  keyFn: (row: T) => string,
  seq: (row: T) => number,
): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFn(row);
    const held = by.get(key);
    if (held === undefined) {
      by.set(key, [row]);
    } else {
      held.push(row);
    }
  }
  for (const list of by.values()) {
    list.sort((a, b) => seq(a) - seq(b));
  }
  return by;
}

/** Index of the first element whose seq is above `seq`. */
function firstAbove<T>(
  list: readonly T[],
  seq: number,
  seqOf: (row: T) => number,
): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const item = list[mid];
    if (item !== undefined && seqOf(item) <= seq) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function isScriptItself(call: TurnCallRow): boolean {
  return (
    call.tool === HOST_EXECUTE_TOOL && call.mcpServer === HOST_MCP_SERVER_NAME
  );
}

function groupOf(calls: readonly TurnCallRow[]): ScriptTurnGroup {
  if (calls.some((call) => call.origin === 'script')) {
    return 'script';
  }
  return calls.some((call) => call.origin === 'cliScript')
    ? 'cliScript'
    : 'none';
}

function tokensOf(turn: ScriptTurnRow): number | null {
  const parts = [
    turn.inputTokens,
    turn.outputTokens,
    turn.cacheReadTokens,
    turn.cacheCreationTokens,
  ].filter((part): part is number => part !== null);
  return parts.length === 0 ? null : parts.reduce((sum, part) => sum + part, 0);
}

/**
 * Add one window's turns to the tallies. A turn's calls are the member's
 * journaled calls after its previous turn ended and up to its own end, read
 * from every turn end of the run (`ends`), so a turn whose previous one fell
 * outside the period is still split right.
 */
export function tallyScriptTurns(
  tallies: ScriptTurnTallies,
  input: {
    turns: readonly ScriptTurnRow[];
    ends: readonly TurnEnd[];
    calls: readonly TurnCallRow[];
  },
): void {
  const ends = sortedBy(
    input.ends,
    (end) => keyOf(end.runId, end.memberId),
    (end) => end.seq,
  );
  const calls = sortedBy(
    input.calls,
    (call) => keyOf(call.runId, call.memberId),
    (call) => call.seq,
  );
  for (const turn of input.turns) {
    const key = keyOf(turn.runId, turn.memberId);
    const memberEnds = ends.get(key) ?? [];
    const before =
      memberEnds[firstAbove(memberEnds, turn.seq - 1, (end) => end.seq) - 1];
    const previous = before === undefined ? -Infinity : before.seq;
    const memberCalls = calls.get(key) ?? [];
    const own = memberCalls.slice(
      firstAbove(memberCalls, previous, (call) => call.seq),
      firstAbove(memberCalls, turn.seq, (call) => call.seq),
    );
    const group = groupOf(own);
    const actions = own.filter((call) => !isScriptItself(call));
    const tallyKey = `${turn.agentKind ?? ''}\u0000${turn.model ?? ''}\u0000${group}`;
    const tally = tallies.get(tallyKey) ?? {
      agentKind: turn.agentKind,
      model: turn.model,
      group,
      turns: 0,
      actions: 0,
      failedActions: 0,
      modelCalls: 0,
      turnsWithModelCalls: 0,
      actionsInTurnsWithModelCalls: 0,
      tokens: 0,
      turnsWithTokens: 0,
      costUsd: 0,
      pricedTurns: 0,
      workedMs: 0,
      timedTurns: 0,
    };
    tally.turns += 1;
    tally.actions += actions.length;
    tally.failedActions += actions.filter((call) => !call.ok).length;
    if (turn.numTurns !== null) {
      tally.modelCalls += turn.numTurns;
      tally.turnsWithModelCalls += 1;
      tally.actionsInTurnsWithModelCalls += actions.length;
    }
    const tokens = tokensOf(turn);
    if (tokens !== null) {
      tally.tokens += tokens;
      tally.turnsWithTokens += 1;
    }
    if (turn.costUsd !== null) {
      tally.costUsd += turn.costUsd;
      tally.pricedTurns += 1;
    }
    if (turn.durationMs !== null) {
      tally.workedMs += Math.max(0, turn.durationMs - (turn.heldMs ?? 0));
      tally.timedTurns += 1;
    }
    tallies.set(tallyKey, tally);
  }
}

const per = (total: number, count: number): number | null =>
  count === 0 ? null : total / count;

const rounded = (value: number | null, places: number): number | null =>
  value === null ? null : Number(value.toFixed(places));

/** The tallies as groups, by agent, then model, then group. */
export function scriptTurnGroups(
  tallies: ScriptTurnTallies,
): ScriptTurnGroupWire[] {
  return [...tallies.values()]
    .sort(
      (a, b) =>
        (a.agentKind ?? '').localeCompare(b.agentKind ?? '') ||
        (a.model ?? '').localeCompare(b.model ?? '') ||
        SCRIPT_TURN_GROUPS.indexOf(a.group) -
          SCRIPT_TURN_GROUPS.indexOf(b.group),
    )
    .map((tally) => ({
      agentKind: tally.agentKind,
      model: tally.model,
      group: tally.group,
      turns: tally.turns,
      tooFew: tally.turns < MIN_COMPARED_TURNS,
      actions: tally.actions,
      failedActions: tally.failedActions,
      modelCallsPerTurn: rounded(
        per(tally.modelCalls, tally.turnsWithModelCalls),
        2,
      ),
      actionsPerModelCall: rounded(
        per(tally.actionsInTurnsWithModelCalls, tally.modelCalls),
        2,
      ),
      tokensPerTurn: rounded(per(tally.tokens, tally.turnsWithTokens), 0),
      costPerTurnUsd: rounded(per(tally.costUsd, tally.pricedTurns), 4),
      workedMsPerTurn: rounded(per(tally.workedMs, tally.timedTurns), 0),
      failedShare: rounded(per(tally.failedActions, tally.actions), 3),
    }));
}
