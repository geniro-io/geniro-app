import { describe, expect, it } from 'vitest';

import {
  scriptTurnGroups,
  type ScriptTurnRow,
  type ScriptTurnTallies,
  tallyScriptTurns,
  type TurnCallRow,
} from './script-turns-fold';

function turn(
  memberId: string | null,
  seq: number,
  extra: Partial<ScriptTurnRow> = {},
): ScriptTurnRow {
  return {
    runId: 'r1',
    memberId,
    seq,
    agentKind: 'claude',
    model: 'claude-test',
    costUsd: 0.5,
    inputTokens: 100,
    outputTokens: 20,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    durationMs: 10_000,
    heldMs: 0,
    numTurns: 2,
    ...extra,
  };
}

function call(
  memberId: string | null,
  seq: number,
  extra: Partial<TurnCallRow> = {},
): TurnCallRow {
  return {
    runId: 'r1',
    memberId,
    seq,
    tool: 'Read',
    mcpServer: null,
    ok: true,
    origin: null,
    ...extra,
  };
}

function fold(turns: ScriptTurnRow[], calls: TurnCallRow[]) {
  const tallies: ScriptTurnTallies = new Map();
  tallyScriptTurns(tallies, { turns, ends: turns, calls });
  return scriptTurnGroups(tallies);
}

describe('script turn groups', () => {
  it("gives each member's turn only that member's calls, though the members' turns interleave in one run", () => {
    const groups = fold(
      [turn('lead', 10), turn('dev', 20), turn('lead', 30)],
      [
        call('lead', 5, { origin: 'script' }),
        call('dev', 15),
        call('dev', 16),
        call('lead', 25),
      ],
    );

    expect(groups.map((g) => [g.group, g.turns, g.actions])).toEqual([
      ['none', 2, 3],
      ['script', 1, 1],
    ]);
  });

  it('files a turn with a Geniro script call and a CLI code-mode call as a script turn', () => {
    const groups = fold(
      [turn(null, 10)],
      [
        call(null, 3, { origin: 'cliScript', tool: 'Bash' }),
        call(null, 4, { origin: 'script' }),
      ],
    );

    expect(groups.map((g) => [g.group, g.actions])).toEqual([['script', 2]]);
  });

  it('counts no time for a turn whose cards held it longer than the CLI timed it', () => {
    const groups = fold(
      [turn(null, 10, { durationMs: 1_000, heldMs: 5_000 }), turn(null, 20)],
      [],
    );

    expect(groups[0]?.workedMsPerTurn).toBe(5_000);
  });

  it('leaves cost and tokens unmeasured when no turn reported them, never zero', () => {
    const groups = fold(
      [
        turn(null, 10, {
          costUsd: null,
          inputTokens: null,
          outputTokens: null,
          numTurns: null,
          durationMs: null,
        }),
      ],
      [call(null, 4, { ok: false })],
    );

    expect(groups[0]).toMatchObject({
      turns: 1,
      actions: 1,
      failedActions: 1,
      costPerTurnUsd: null,
      tokensPerTurn: null,
      modelCallsPerTurn: null,
      actionsPerModelCall: null,
      workedMsPerTurn: null,
      failedShare: 1,
    });
  });

  it('never counts the Geniro script call itself as an action', () => {
    const groups = fold(
      [turn(null, 10)],
      [
        call(null, 6, { origin: 'script' }),
        call(null, 7, { tool: 'execute', mcpServer: 'geniro' }),
      ],
    );

    expect(groups[0]).toMatchObject({ group: 'script', actions: 1 });
  });
});
