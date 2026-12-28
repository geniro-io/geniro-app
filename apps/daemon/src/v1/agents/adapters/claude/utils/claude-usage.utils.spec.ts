import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { catalogClaudePrices } from './__tests__/claude-list-prices';
import {
  FIRST_REQUEST_CONTEXT,
  LAST_REQUEST_CONTEXT,
  SEVERAL_REQUESTS_SESSION,
  severalRequestsLines,
  severalRequestsResult,
} from './__tests__/claude-several-requests-stream';
import { ClaudeCostTotalsFile } from './claude-cost-totals.utils';
import { mapClaudeMessage } from './claude-message.utils';
import {
  ClaudeSessionCostLedger,
  MAX_TRACKED_DELEGATE_MODELS,
  readClaudeAssistantContext,
  readClaudeUsage,
} from './claude-usage.utils';

/** Every real `result` line names its session; these fixtures are one turn each. */
const SESSION = 'sess-fixture';

/**
 * Verbatim `result.usage` of a real claude 2.1.220 turn that read six files
 * one tool call at a time. Its eight API requests each re-sent the whole
 * conversation, so the roll-up counts the same ~28k context seven times over;
 * `iterations` last entry is the final request, i.e. the context that existed.
 */
const SIX_TOOL_CALLS = {
  input_tokens: 14,
  cache_creation_input_tokens: 10_061,
  cache_read_input_tokens: 181_832,
  output_tokens: 863,
  iterations: [
    {
      input_tokens: 2,
      output_tokens: 5,
      cache_read_input_tokens: 28_123,
      cache_creation_input_tokens: 158,
      type: 'message',
    },
  ],
};

describe('readClaudeUsage', () => {
  it('reports the cache split as the CUMULATIVE roll-up, beside the input count', () => {
    // The pair is what makes a turn's cost explicable: 14 fresh input tokens
    // beside 181,832 cache reads is not "almost nothing was sent". Deliberately
    // the roll-up and NOT the last request's 158/28,123 — that reading is
    // `contextTokens`, and conflating the two is what this file exists to stop.
    const usage = readClaudeUsage(
      { usage: SIX_TOOL_CALLS },
      new ClaudeSessionCostLedger(),
    );

    expect(usage.inputTokens).toBe(14);
    expect(usage.cacheCreationTokens).toBe(10_061);
    expect(usage.cacheReadTokens).toBe(181_832);
  });

  it('reads the thinking share of the output when the CLI breaks it down', () => {
    const usage = readClaudeUsage(
      {
        usage: {
          ...SIX_TOOL_CALLS,
          output_tokens_details: { thinking_tokens: 412 },
        },
      },
      new ClaudeSessionCostLedger(),
    );

    expect(usage.thinkingTokens).toBe(412);
  });

  it('reads a turn that reported a thinking share of ZERO as zero, not unknown', () => {
    // The distinction the null exists for, from the other side: a build that
    // breaks output down and says 0 is a turn that did not think, which is a
    // reading — while a build that says nothing has not been measured.
    const withZero = readClaudeUsage(
      {
        usage: {
          ...SIX_TOOL_CALLS,
          output_tokens_details: { thinking_tokens: 0 },
        },
      },
      new ClaudeSessionCostLedger(),
    );
    const withNothing = readClaudeUsage(
      { usage: SIX_TOOL_CALLS },
      new ClaudeSessionCostLedger(),
    );

    expect(withZero.thinkingTokens).toBe(0);
    expect(withNothing.thinkingTokens).toBeNull();
  });

  it('reports the LAST request as context, not the turn-wide roll-up', () => {
    const usage = readClaudeUsage(
      {
        usage: SIX_TOOL_CALLS,
        session_id: SESSION,
        total_cost_usd: 0.213,
      },
      new ClaudeSessionCostLedger(),
    );

    expect(usage.contextTokens).toBe(28_283); // 2 + 158 + 28_123
    // The roll-up sums to 191_907 — reporting THAT is the "ctx 2.8M / 200k"
    // bug, and it is the only other number derivable from this payload.
    expect(usage.contextTokens).not.toBe(191_907);
    // Billing figures stay turn-wide: they are what the turn actually spent.
    expect(usage.inputTokens).toBe(14);
    expect(usage.outputTokens).toBe(863);
    expect(usage.costUsd).toBe(0.213);
  });

  it('takes the last iteration as context and no first request from the list', () => {
    const usage = readClaudeUsage(
      {
        usage: {
          iterations: [
            { input_tokens: 1, cache_read_input_tokens: 5_000 },
            { input_tokens: 1, cache_read_input_tokens: 7_000 },
            { input_tokens: 1, cache_read_input_tokens: 9_000 },
          ],
        },
      },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.contextTokens).toBe(9_001);
    expect(usage.firstRequestContextTokens).toBeNull();
  });

  it('answers null — never the roll-up — when a build reports no iterations', () => {
    const usage = readClaudeUsage(
      {
        usage: {
          input_tokens: 14,
          cache_creation_input_tokens: 10_061,
          cache_read_input_tokens: 181_832,
        },
      },
      new ClaudeSessionCostLedger(),
    );
    // Unknown reads as "no ctx shown"; the roll-up would read as a wrong one.
    expect(usage.contextTokens).toBeNull();
    expect(usage.firstRequestContextTokens).toBeNull();
    expect(usage.inputTokens).toBe(14);
  });

  it('reads the window of the model that ran the turn', () => {
    const usage = readClaudeUsage(
      {
        usage: SIX_TOOL_CALLS,
        modelUsage: {
          'claude-opus-5[1m]': {
            inputTokens: 14,
            cacheReadInputTokens: 181_832,
            cacheCreationInputTokens: 10_061,
            contextWindow: 1_000_000,
          },
        },
      },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.contextWindowTokens).toBe(1_000_000);
  });

  it('picks the model that did the work, not a side-errand model', () => {
    // A turn can bill a small model for background chores; measuring the main
    // model's context against THAT model's window is the mis-scaling this
    // whole field exists to stop.
    const usage = readClaudeUsage(
      {
        usage: SIX_TOOL_CALLS,
        modelUsage: {
          'claude-haiku-4-5': {
            inputTokens: 300,
            cacheReadInputTokens: 0,
            contextWindow: 200_000,
          },
          'claude-opus-5[1m]': {
            inputTokens: 14,
            cacheReadInputTokens: 181_832,
            contextWindow: 1_000_000,
          },
        },
      },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.contextWindowTokens).toBe(1_000_000);
  });

  it('answers null for a window nobody reported', () => {
    expect(
      readClaudeUsage({ usage: SIX_TOOL_CALLS }, new ClaudeSessionCostLedger())
        .contextWindowTokens,
    ).toBe(null);
    expect(
      readClaudeUsage(
        { usage: SIX_TOOL_CALLS, modelUsage: { m: { cost: 1 } } },
        new ClaudeSessionCostLedger(),
      ).contextWindowTokens,
    ).toBeNull();
  });

  it('survives a result line with no usage at all', () => {
    expect(readClaudeUsage({}, new ClaudeSessionCostLedger())).toEqual({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      contextTokens: null,
      firstRequestContextTokens: null,
      contextWindowTokens: null,
      contextModel: null,
      costUsd: null,
      durationMs: null,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
      promptCacheTtlMs: null,
      promptCacheTtlReason: null,
      modelCosts: null,
    });
  });

  describe('promptCacheTtlMs', () => {
    // The split as the 2.1.295 probe printed it, on a subscription profile.
    const wrote = (oneHour: number, fiveMinutes: number) => ({
      cache_creation: {
        ephemeral_1h_input_tokens: oneHour,
        ephemeral_5m_input_tokens: fiveMinutes,
      },
    });

    it('reads the one-hour lifetime off the last request', () => {
      expect(
        readClaudeUsage(
          { usage: { ...wrote(19_041, 0), iterations: [wrote(19_041, 0)] } },
          new ClaudeSessionCostLedger(),
        ).promptCacheTtlMs,
      ).toBe(60 * 60_000);
    });

    it('reads the five-minute lifetime an API-key profile writes', () => {
      expect(
        readClaudeUsage(
          { usage: { ...wrote(0, 512), iterations: [wrote(0, 512)] } },
          new ClaudeSessionCostLedger(),
        ).promptCacheTtlMs,
      ).toBe(5 * 60_000);
    });

    it('prefers the LAST request over the turn roll-up', () => {
      // The roll-up mixes every request of the turn; the last request is the
      // one whose cache the next message reads.
      expect(
        readClaudeUsage(
          {
            usage: {
              ...wrote(900, 300),
              iterations: [wrote(900, 0), wrote(0, 300)],
            },
          },
          new ClaudeSessionCostLedger(),
        ).promptCacheTtlMs,
      ).toBe(5 * 60_000);
    });

    it('falls back to the roll-up when the last request only READ the cache', () => {
      expect(
        readClaudeUsage(
          {
            usage: {
              ...wrote(2_000, 0),
              iterations: [wrote(2_000, 0), wrote(0, 0)],
            },
          },
          new ClaudeSessionCostLedger(),
        ).promptCacheTtlMs,
      ).toBe(60 * 60_000);
    });

    it('states no lifetime for a turn that wrote nothing to the cache', () => {
      expect(
        readClaudeUsage(
          { usage: { ...wrote(0, 0), iterations: [wrote(0, 0)] } },
          new ClaudeSessionCostLedger(),
        ).promptCacheTtlMs,
      ).toBeNull();
    });
  });

  it("reads the CLI's own turn timing off the result line", () => {
    // Verbatim from a live probe on 2.1.x (2026-08-14) — the fields alongside
    // `total_cost_usd` that were being dropped, which is why a finished turn
    // could report its cost and never how long it took.
    const usage = readClaudeUsage(
      {
        usage: SIX_TOOL_CALLS,
        duration_ms: 7618,
        duration_api_ms: 7176,
        session_id: SESSION,
        total_cost_usd: 0.211038,
      },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.durationMs).toBe(7618);
    // The split is the point: the remainder is the CLI's own work rather than
    // time the model spent thinking, which is what separates "the model was
    // slow" from "the agent did a lot".
    expect(usage.apiMs).toBe(7176);
  });

  it('reports no timing for a build that sends none, rather than a zero', () => {
    // A zero would render as `0s` — a turn that took no time at all — and the
    // consumer's wall-clock fallback would never be reached, since the field
    // would be present and numeric.
    const usage = readClaudeUsage(
      { usage: SIX_TOOL_CALLS },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.durationMs).toBeNull();
    expect(usage.apiMs).toBeNull();
  });

  it('reads ttft_ms, time_to_request_ms and num_turns straight off the result line', () => {
    // The three figures the anchor comment on `durationMs` names as having
    // been dropped alongside it — read straight, like `duration_ms`, with no
    // ledger involved.
    const usage = readClaudeUsage(
      {
        usage: SIX_TOOL_CALLS,
        ttft_ms: 842,
        time_to_request_ms: 118,
        num_turns: 4,
      },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.ttftMs).toBe(842);
    expect(usage.timeToRequestMs).toBe(118);
    expect(usage.numTurns).toBe(4);
  });

  it('reports the three as unmeasured, never zero, when the build sends none', () => {
    const usage = readClaudeUsage(
      { usage: SIX_TOOL_CALLS },
      new ClaudeSessionCostLedger(),
    );
    expect(usage.ttftMs).toBeNull();
    expect(usage.timeToRequestMs).toBeNull();
    expect(usage.numTurns).toBeNull();
  });
});

describe('readClaudeAssistantContext', () => {
  it('sums the whole prompt side of ONE assistant line', () => {
    // Captured verbatim from a live 2.1.220 turn. Cache traffic counts: on a
    // resumed conversation the cache read IS almost the entire context, so
    // reading `input_tokens` alone would report 2 tokens for a 55k context.
    expect(
      readClaudeAssistantContext({
        usage: {
          input_tokens: 2,
          cache_creation_input_tokens: 36_569,
          cache_read_input_tokens: 18_366,
          output_tokens: 1,
          service_tier: 'standard',
        },
      }),
    ).toBe(2 + 36_569 + 18_366);
  });

  it('counts no OUTPUT tokens — they are not context', () => {
    expect(
      readClaudeAssistantContext({
        usage: { input_tokens: 10, output_tokens: 5_000 },
      }),
    ).toBe(10);
  });

  it('answers null for a line that carries no usage, never zero', () => {
    // Null degrades to "the meter waits for the turn to finish"; a zero would
    // render as an emptied context on a conversation that has one.
    expect(readClaudeAssistantContext({})).toBeNull();
    expect(readClaudeAssistantContext({ usage: 'nope' })).toBeNull();
    expect(readClaudeAssistantContext({ usage: { service_tier: 'x' } })).toBe(
      null,
    );
  });
});

/**
 * The session roll-up, turned back into per-turn spend.
 *
 * The figures are the VERBATIM `result` fields of a two-turn probe against
 * claude 2.1.233 on one stdin session (`Reply with exactly: ONE`, then `TWO`),
 * which is what established that these two fields are session-scoped while the
 * token counts on the same line are not.
 */
describe('readClaudeUsage — cost is this turn, not the session so far', () => {
  const TURN_ONE = {
    session_id: 's-1',
    total_cost_usd: 0.1166802,
    duration_api_ms: 2219,
    duration_ms: 2395,
  };
  const TURN_TWO = {
    session_id: 's-1',
    total_cost_usd: 0.138462,
    duration_api_ms: 4159,
    duration_ms: 2093,
  };

  it('bills a turn for what it added, not for the running total', () => {
    const ledger = new ClaudeSessionCostLedger();
    expect(readClaudeUsage(TURN_ONE, ledger).costUsd).toBeCloseTo(0.1166802, 9);
    // The line SAYS 0.138462. Reading it as the turn's own is what billed a
    // $141 chat at $1,356 on the Stats page, because the ledger sums the rungs.
    expect(readClaudeUsage(TURN_TWO, ledger).costUsd).toBeCloseTo(0.0217818, 9);
  });

  it('bills API time the same way, and leaves the per-turn clock alone', () => {
    const ledger = new ClaudeSessionCostLedger();
    expect(readClaudeUsage(TURN_ONE, ledger).apiMs).toBe(2219);
    const second = readClaudeUsage(TURN_TWO, ledger);
    expect(second.apiMs).toBe(4159 - 2219);
    // `duration_ms` is already per-turn on the wire — subtracting it would turn
    // a correct figure into a negative one.
    expect(second.durationMs).toBe(2093);
  });

  it('keeps two concurrent sessions off each other s books', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(TURN_ONE, ledger);
    // A different process, mid-flight under team fan-out. Its own first turn
    // must not be discounted by the other session's total.
    expect(
      readClaudeUsage(
        { session_id: 's-2', total_cost_usd: 0.5, duration_api_ms: 10 },
        ledger,
      ).costUsd,
    ).toBeCloseTo(0.5, 9);
  });

  it('takes the total whole when it DROPS — a reused id on a fresh ledger', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(TURN_TWO, ledger);
    // Clamping to zero here would silently drop a real turn's spend.
    expect(
      readClaudeUsage(
        { session_id: 's-1', total_cost_usd: 0.01, duration_api_ms: 5 },
        ledger,
      ).costUsd,
    ).toBeCloseTo(0.01, 9);
  });

  it('reports nothing rather than a running total when the line names no session', () => {
    expect(
      readClaudeUsage(
        { total_cost_usd: 12.34, duration_api_ms: 99 },
        new ClaudeSessionCostLedger(),
      ).costUsd,
    ).toBeNull();
  });

  it('forgets a session, so a later turn on that id is billed whole', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(TURN_ONE, ledger);
    ledger.forget('s-1');
    expect(readClaudeUsage(TURN_TWO, ledger).costUsd).toBeCloseTo(0.138462, 9);
  });
});

/**
 * A running total the ledger CANNOT diff — measured on the reporter's team
 * run `a0877ce9`, where every call into the Engineer resumed one session and a
 * 12.8s call was billed $0.79 for $0.47 of tokens.
 */
/** The catalog's anthropic prices — what the cost ledgers below price with. */
const LIST_PRICES = catalogClaudePrices();

/** A result whose own tokens price at $0.0755 on Opus 5, calibrated 1.0. */
function pricedLine(total: number): Record<string, unknown> {
  return {
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    duration_ms: 5_000,
    duration_api_ms: 1_000,
    usage: {
      input_tokens: 100,
      output_tokens: 1_000,
      cache_read_input_tokens: 100_000,
      cache_creation_input_tokens: 0,
    },
    modelUsage: {
      'claude-opus-5': {
        contextWindow: 1_000_000,
        inputTokens: 100,
        outputTokens: 1_000,
        cacheReadInputTokens: 100_000,
        cacheCreationInputTokens: 0,
        costUSD: 0.0755,
      },
    },
  };
}

describe('readClaudeUsage — a running total that carries history', () => {
  // Money priced from tokens needs list prices: the catalog's, through the
  // daemon's own parser.

  // 100 in · 1,000 out · 100,000 cache read on Opus 5 list:
  // 100×5 + 1,000×25 + 100,000×0.5 = 75,500 per million → $0.0755.
  const TURN_USAGE = {
    input_tokens: 100,
    output_tokens: 1_000,
    cache_read_input_tokens: 100_000,
    cache_creation_input_tokens: 0,
  };
  const MODEL_USAGE = {
    'claude-opus-5': {
      contextWindow: 1_000_000,
      inputTokens: 100,
      outputTokens: 1_000,
      cacheReadInputTokens: 100_000,
      cacheCreationInputTokens: 0,
      // Calibration 1.0 — the table and the CLI agree about these tokens.
      costUSD: 0.0755,
    },
  };
  const line = (totalCostUsd: number) => ({
    session_id: 's-resumed',
    total_cost_usd: totalCostUsd,
    duration_api_ms: 900_000,
    usage: TURN_USAGE,
    modelUsage: MODEL_USAGE,
  });

  it('bills a RESUMED process’s first turn at its own tokens, not the session’s history', () => {
    // The CLI restores the session's saved totals on `--resume`, so this line
    // states $50 of earlier turns plus this one.
    const usage = readClaudeUsage(
      line(50),
      new ClaudeSessionCostLedger(LIST_PRICES),
    );
    expect(usage.costUsd).toBeCloseTo(0.0755, 6);
    // Its API time comes from the same restored total and has nothing to be
    // priced by — unmeasured, never 15 minutes of somebody else's turns.
    expect(usage.apiMs).toBeNull();
    // That figure is geniro's own pricing, not the CLI's bill.
    expect(usage.estimatedCostUsd).toBeCloseTo(0.0755, 6);
  });

  it('bounds an UNCALIBRATED turn at the long-context rate, so a 1M-window turn is not clipped', () => {
    // No `costUSD` to calibrate against: the bound assumes the doubled tier.
    // $0.20 is 2.6× the table's $0.0755 — inside 2× + margin, outside 1× + margin.
    const usage = readClaudeUsage(
      {
        ...line(0.2),
        modelUsage: {
          'claude-opus-5': {
            ...MODEL_USAGE['claude-opus-5'],
            costUSD: undefined,
          },
        },
      },
      new ClaudeSessionCostLedger(LIST_PRICES),
    );
    expect(usage.costUsd).toBeCloseTo(0.2, 9);
  });

  it('keeps the CLI’s exact figure for a first turn its tokens account for', () => {
    const usage = readClaudeUsage(
      line(0.08),
      new ClaudeSessionCostLedger(LIST_PRICES),
    );
    expect(usage.costUsd).toBeCloseTo(0.08, 9);
    expect(usage.apiMs).toBe(900_000);
    // The CLI's own figure, kept whole, is not an estimate.
    expect(usage.estimatedCostUsd).toBeUndefined();
  });

  it('counts the turn’s delegates into the bound, so a real fan-out is not clipped', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    // 20,000 output tokens on Opus 5 → $0.50 of delegate spend.
    ledger.delegates.record('s-resumed', 'toolu_1', {
      model: 'claude-opus-5',
      inputTokens: 0,
      outputTokens: 20_000,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    });
    ledger.delegates.settle('s-resumed', line(0.6));
    // $0.60 is far past the launcher's own $0.0755 and well inside it plus
    // the $0.50 its delegate cost.
    expect(readClaudeUsage(line(0.6), ledger).costUsd).toBeCloseTo(0.6, 9);
  });
});

/**
 * `noteDelegateModel`'s own bookkeeping — which delegate models have already
 * been announced. `MAX_TRACKED_DELEGATE_MODELS` is not exported, so the cap
 * below is MEASURED off the ledger's own public behaviour rather than
 * hardcoded: a delegate still being tracked answers `false` to a repeat of
 * its own model (nothing changed), while one the eviction loop has dropped
 * has no memory of it at all and answers `true` again, exactly as if it were
 * new. That is the only signal available from outside the class, and it is
 * also the exact fact the eviction branch exists to produce — so deriving the
 * cap this way tracks the production constant automatically if it ever
 * changes, instead of silently going stale.
 */
describe('noteDelegateModel — per-process bookkeeping of announced models', () => {
  /** True once `extraDistinctIds` further delegates have pushed the FIRST one out. */
  it('is news again once the SAME delegate reports a CHANGED model', () => {
    const ledger = new ClaudeSessionCostLedger();
    expect(ledger.noteDelegateModel('call-1', 'model-a')).toBe(true); // first ever: news
    expect(ledger.noteDelegateModel('call-1', 'model-a')).toBe(false); // unchanged: not news
    // Nothing on this wire changes a model mid-delegate, but reporting a
    // change costs one row where suppressing it would leave the transcript
    // naming a model the delegate had stopped using.
    expect(ledger.noteDelegateModel('call-1', 'model-b')).toBe(true);
  });

  it('evicts the OLDEST delegate once the tracked cap is exceeded', () => {
    // Against the EXPORTED bound, not one measured off the implementation: a
    // cap derived by probing `noteDelegateModel` and then asserted back at the
    // same n passes for every value the constant could hold, so the one thing
    // this test names is the one thing it could not catch.
    const cap = MAX_TRACKED_DELEGATE_MODELS;

    const ledger = new ClaudeSessionCostLedger();
    ledger.noteDelegateModel('delegate-0', 'm');
    for (let i = 1; i <= cap; i++) {
      ledger.noteDelegateModel(`delegate-${i}`, 'm');
    }
    // `delegate-0` was the oldest entry; a process that has since tracked
    // (cap + 1) distinct delegates has forgotten it, so the identical note
    // reads as news rather than as the suppressed repeat it would be if the
    // entry were still held.
    expect(ledger.noteDelegateModel('delegate-0', 'm')).toBe(true);
  });
});

/**
 * `modelUsage` as the CLI writes it: running per-model totals beside
 * `total_cost_usd`, here a turn whose cost is mostly its sub-agents' model.
 */
describe('readClaudeUsage — the cost split by model', () => {
  // Sonnet is listed FIRST, so a split that comes back haiku-first was sorted.
  const line = (total: number, haiku: number, sonnet: number) => ({
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    modelUsage: {
      'claude-sonnet-5-5': { inputTokens: 10, costUSD: sonnet },
      'claude-haiku-5-5': { inputTokens: 10, costUSD: haiku },
    },
  });

  it('reads a first turn’s split straight off modelUsage, costliest first', () => {
    const usage = readClaudeUsage(
      line(40.68, 39.03, 1.65),
      new ClaudeSessionCostLedger(),
    );

    expect(usage.costUsd).toBeCloseTo(40.68, 9);
    expect(usage.modelCosts).toEqual([
      { model: 'claude-haiku-5-5', costUsd: 39.03 },
      { model: 'claude-sonnet-5-5', costUsd: 1.65 },
    ]);
  });

  it('steps each model like the total — a later turn is billed what it added', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(line(3, 2, 1), ledger);
    const second = readClaudeUsage(line(4.5, 2, 2.5), ledger);

    expect(second.costUsd).toBeCloseTo(1.5, 9);
    expect(second.modelCosts).toEqual([
      { model: 'claude-sonnet-5-5', costUsd: 1.5 },
    ]);
  });

  it('splits a resumed process that restores nothing from zero, like its total', () => {
    const ledger = new ClaudeSessionCostLedger();
    ledger.seedForResume(SESSION, null);

    expect(readClaudeUsage(line(3, 2, 1), ledger).modelCosts).toEqual([
      { model: 'claude-haiku-5-5', costUsd: 2 },
      { model: 'claude-sonnet-5-5', costUsd: 1 },
    ]);
  });

  it('splits a total that went DOWN whole, as the cost step takes it', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(line(10, 1, 9), ledger);

    expect(readClaudeUsage(line(3, 2, 1), ledger).modelCosts).toEqual([
      { model: 'claude-haiku-5-5', costUsd: 2 },
      { model: 'claude-sonnet-5-5', costUsd: 1 },
    ]);
  });

  it('reads a model keyed like an Object member as a model, not a property', () => {
    const ledger = new ClaudeSessionCostLedger();
    const usage = readClaudeUsage(
      {
        type: 'result',
        session_id: SESSION,
        total_cost_usd: 2,
        modelUsage: { constructor: { costUSD: 2 } },
      },
      ledger,
    );

    expect(usage.modelCosts).toEqual([{ model: 'constructor', costUsd: 2 }]);
  });

  it('steps a resumed process off the per-model totals its transcript restored', () => {
    const ledger = new ClaudeSessionCostLedger();
    ledger.seedForResume(SESSION, {
      costUsd: 3,
      apiMs: null,
      costByModel: { 'claude-haiku-5-5': 2, 'claude-sonnet-5-5': 1 },
    });

    expect(readClaudeUsage(line(4, 3, 1), ledger).modelCosts).toEqual([
      { model: 'claude-haiku-5-5', costUsd: 1 },
    ]);
  });

  it('withholds the split when the base it would step from has none', () => {
    // A total kept before per-model figures were: the step is known, its
    // split is not — and a whole running per-model total would not add up.
    const ledger = new ClaudeSessionCostLedger();
    ledger.seedForResume(SESSION, { costUsd: 3, apiMs: null });

    const usage = readClaudeUsage(line(4, 3, 1), ledger);
    expect(usage.costUsd).toBeCloseTo(1, 9);
    expect(usage.modelCosts).toBeNull();
  });

  it('withholds the split of a turn whose cost was clipped to its own tokens', () => {
    // A resumed process's first line: its split adds up to the $50 running
    // total exactly, and both are history the ledger could not subtract.
    const usage = readClaudeUsage(
      {
        type: 'result',
        session_id: SESSION,
        total_cost_usd: 50,
        usage: {
          input_tokens: 100,
          output_tokens: 1_000,
          cache_read_input_tokens: 100_000,
          cache_creation_input_tokens: 0,
        },
        modelUsage: {
          'claude-opus-5': {
            contextWindow: 1_000_000,
            inputTokens: 100,
            outputTokens: 1_000,
            cacheReadInputTokens: 100_000,
            cacheCreationInputTokens: 0,
            costUSD: 50,
          },
        },
      },
      new ClaudeSessionCostLedger(LIST_PRICES),
    );
    expect(usage.costUsd).toBeLessThan(1);
    expect(usage.modelCosts).toBeNull();
  });

  it('carries the per-model totals through a daemon restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claude-cost-totals-'));
    const store = new ClaudeCostTotalsFile(join(dir, 'totals.json'));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      readClaudeUsage(
        line(3, 2, 1),
        new ClaudeSessionCostLedger(undefined, store),
      );
      // The ledger flushes its totals one batched second after they move.
      vi.advanceTimersByTime(1_000);
    } finally {
      vi.useRealTimers();
    }

    const after = new ClaudeSessionCostLedger(undefined, store);
    expect(readClaudeUsage(line(3.5, 2.5, 1), after).modelCosts).toEqual([
      { model: 'claude-haiku-5-5', costUsd: 0.5 },
    ]);
  });
});

describe('ClaudeSessionCostLedger.seedForResume — a resumed process', () => {
  /** A `/compact` result as 2.1.284 sends it: no tokens, a running total. */
  const compactResult = (total: number) => ({
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  });

  it('bills a resumed process’s first turn only what it added to the restored total', () => {
    // The reported overcount: a `/compact` in a resumed process carries every
    // earlier process's spend, and a zero-token turn has nothing the guard can
    // price it against — $198.67 billed for a compaction on a real chat.
    const ledger = new ClaudeSessionCostLedger();
    ledger.seedForResume(SESSION, { costUsd: 183.76, apiMs: 1_000 });

    expect(readClaudeUsage(compactResult(198.67), ledger).costUsd).toBeCloseTo(
      14.91,
      6,
    );
  });

  it('keeps the figure of a session it is still following, so spend after its last result is not dropped', () => {
    // The previous process last reported $500, then spent $70 on a turn the
    // user stopped (no result of its own) and wrote $570 at exit. Its
    // successor's first result is $571: $71 is this ledger's to bill.
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(compactResult(500), ledger);
    ledger.seedForResume(SESSION, { costUsd: 570, apiMs: null });

    expect(readClaudeUsage(compactResult(571), ledger).costUsd).toBeCloseTo(
      71,
      6,
    );
  });

  it('starts from what the CLI restores when the last total it knows is HIGHER — the previous process was killed', () => {
    // Killed at $500 without writing a cost-state, so the new process counts
    // on from the older $450 line. Its first result, $455, is $5 of new work.
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(compactResult(500), ledger);
    ledger.seedForResume(SESSION, { costUsd: 450, apiMs: null });

    expect(readClaudeUsage(compactResult(455), ledger).costUsd).toBeCloseTo(
      5,
      6,
    );
  });

  it('starts from zero when the session restores nothing and it knows no total', () => {
    // A known zero base trusts the step whole; an unknown one would clip it
    // to the line's own priced tokens ($0.0755).
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    ledger.seedForResume(SESSION, null);

    expect(readClaudeUsage(pricedLine(5), ledger).costUsd).toBeCloseTo(5, 6);
  });

  it('bills nothing for a first result that did no work and repeats the known total, when the read finds no cost-state', () => {
    const ledger = new ClaudeSessionCostLedger();
    readClaudeUsage(compactResult(40.676), ledger);
    ledger.expectResume(SESSION, () => null);
    ledger.noteInit(SESSION);

    expect(
      readClaudeUsage({ ...compactResult(40.676), duration_ms: 49 }, ledger)
        .costUsd,
    ).toBe(0);
  });
});

describe('ClaudeSessionCostLedger — money filed without a result line', () => {
  it('is not billed again by the next result, in the same process or a resumed one', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(pricedLine(100), ledger);
    ledger.noteRecorded(SESSION, 20);
    expect(readClaudeUsage(pricedLine(121), ledger).costUsd).toBeCloseTo(1, 6);

    ledger.noteRecorded(SESSION, 20);
    ledger.seedForResume(SESSION, { costUsd: 143, apiMs: null });
    expect(readClaudeUsage(pricedLine(145), ledger).costUsd).toBeCloseTo(4, 6);
  });

  it('is kept when the killed process saved an older total', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(pricedLine(100), ledger);
    ledger.noteRecorded(SESSION, 20);
    ledger.seedForResume(SESSION, { costUsd: 100, apiMs: null });

    expect(readClaudeUsage(pricedLine(103), ledger).costUsd).toBeCloseTo(3, 6);
  });

  it('bills no less than the process measured since its last result', () => {
    // A base nothing confirmed is bounded by the line's own tokens ($0.0755),
    // below the $20 the header already showed.
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    ledger.expectResume(SESSION, () => null);
    ledger.seedPendingResume(SESSION);
    ledger.noteMeasured(SESSION, 20);

    const usage = readClaudeUsage(pricedLine(160), ledger);
    expect(usage.costUsd).toBe(20);
    expect(usage.estimatedCostUsd).toBeUndefined();
    // Taken by that result: the next turn is its own step.
    expect(readClaudeUsage(pricedLine(161), ledger).costUsd).toBeCloseTo(1, 6);
  });
});

describe('ClaudeSessionCostLedger — the resume seed waits for the new process', () => {
  const result = (total: number) => ({
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    duration_ms: 5_000,
    usage: { input_tokens: 0, output_tokens: 0 },
  });

  it('reads the restored total when the process reports init, not when the seed is registered', () => {
    const ledger = new ClaudeSessionCostLedger();
    // Known from a process that was killed past its last line.
    readClaudeUsage(result(50), ledger);
    let onDisk: { costUsd: number; apiMs: null } | null = null;
    ledger.expectResume(SESSION, () => onDisk);
    // The older line the CLI restores lands after registration.
    onDisk = { costUsd: 40, apiMs: null };
    ledger.seedPendingResume(SESSION);

    expect(readClaudeUsage(result(41), ledger).costUsd).toBeCloseTo(1, 6);
  });

  it('seeds once per spawn, so a kept process’s later init leaves its own results alone', () => {
    const ledger = new ClaudeSessionCostLedger();
    ledger.expectResume(SESSION, () => ({ costUsd: 40, apiMs: null }));
    ledger.seedPendingResume(SESSION);
    readClaudeUsage(result(45), ledger);
    ledger.seedPendingResume(SESSION);

    expect(readClaudeUsage(result(46), ledger).costUsd).toBeCloseTo(1, 6);
  });

  it.each([
    ['finds no line', () => null],
    ['finds no transcript', () => undefined],
    [
      'fails',
      () => {
        throw new Error('EACCES');
      },
    ],
  ])('bounds the first result when the read %s', (_, readRestored) => {
    // Nothing confirmed what the CLI restored, so a total that still carries
    // the earlier $50 is bounded by the line's own tokens.
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(pricedLine(50), ledger);
    ledger.expectResume(SESSION, readRestored);
    ledger.seedPendingResume(SESSION);

    expect(readClaudeUsage(pricedLine(55), ledger).costUsd).toBeCloseTo(
      0.0755,
      6,
    );
  });

  it.each([
    ['from zero when the transcript holds no saved total', () => null, 0.0755],
    [
      'from the total it knows when the transcript cannot be read',
      () => undefined,
      0.0355,
    ],
  ])('measures the first result %s', (_, readRestored, billed) => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    ledger.noteRecorded(SESSION, 0.04);
    ledger.expectResume(SESSION, readRestored);
    ledger.seedPendingResume(SESSION);

    const usage = readClaudeUsage(pricedLine(0.0755), ledger);
    expect(usage.costUsd).toBeCloseTo(billed, 6);
    expect(usage.estimatedCostUsd).toBeUndefined();
    expect(readClaudeUsage(pricedLine(1.0755), ledger).costUsd).toBeCloseTo(
      1,
      6,
    );
  });

  it('does not bill twice what was filed for a turn stopped in a process that started from zero', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(pricedLine(50), ledger);
    ledger.expectResume(SESSION, () => null);
    ledger.seedPendingResume(SESSION);
    ledger.noteRecorded(SESSION, 0.04);

    expect(readClaudeUsage(pricedLine(0.1), ledger).costUsd).toBeCloseTo(
      0.06,
      6,
    );
  });

  it('trusts the first result when the read confirmed the restored total, and every later one', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(pricedLine(50), ledger);
    ledger.expectResume(SESSION, () => ({ costUsd: 50, apiMs: null }));
    ledger.seedPendingResume(SESSION);
    expect(readClaudeUsage(pricedLine(51), ledger).costUsd).toBeCloseTo(1, 6);

    ledger.expectResume(SESSION, () => null);
    ledger.seedPendingResume(SESSION);
    readClaudeUsage(pricedLine(52), ledger);
    expect(readClaudeUsage(pricedLine(53), ledger).costUsd).toBeCloseTo(1, 6);
  });

  it('drops a compaction noted before the process’s init', () => {
    // Kept, the stale compaction makes the replacement's quiet first line
    // unbounded: zero tokens price as nothing at all.
    const ledger = new ClaudeSessionCostLedger();
    ledger.expectResume(SESSION, () => null);
    ledger.noteCompaction(SESSION);
    ledger.noteInit(SESSION);

    expect(
      readClaudeUsage({ ...result(40), duration_ms: 49 }, ledger).costUsd,
    ).toBe(0);
  });
});

describe('readClaudeUsage — a result that made no request of its own', () => {
  const quietLine = (total: number, durationMs = 49) => ({
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    duration_ms: durationMs,
    num_turns: 0,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  });

  /** A resumed process whose seed found no cost-state: its first step is a guess. */
  function unconfirmed(): ClaudeSessionCostLedger {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    ledger.expectResume(SESSION, () => null);
    ledger.seedPendingResume(SESSION);
    return ledger;
  }

  it('holds an untrusted quiet step to nothing when no delegate settled on it', () => {
    expect(readClaudeUsage(quietLine(40.676), unconfirmed()).costUsd).toBe(0);
  });

  it('holds it to the spend of the delegates it settles', () => {
    const ledger = unconfirmed();
    // 20,000 output tokens on Opus 5 at calibration 1.0 → $0.50.
    ledger.delegates.record(SESSION, 'toolu_1', {
      model: 'claude-opus-5',
      inputTokens: 0,
      outputTokens: 20_000,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    });
    ledger.delegates.settle(SESSION, pricedLine(40.676));

    expect(readClaudeUsage(quietLine(40.676), ledger).costUsd).toBeCloseTo(
      0.5,
      6,
    );
  });

  it('is not quiet after a compaction, or at a second or more', () => {
    // Zero tokens price as nothing, so a line that is not quiet keeps its step.
    const compacted = unconfirmed();
    compacted.noteCompaction(SESSION);
    expect(readClaudeUsage(quietLine(0.4), compacted).costUsd).toBeCloseTo(
      0.4,
      6,
    );

    expect(
      readClaudeUsage(quietLine(0.4, 1_000), unconfirmed()).costUsd,
    ).toBeCloseTo(0.4, 6);
  });

  it('keeps the trusted step of a quiet line in a process it is following', () => {
    // Background sub-agent spend billed to a quiet line is real.
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(quietLine(10), ledger);

    expect(readClaudeUsage(quietLine(10.3), ledger).costUsd).toBeCloseTo(
      0.3,
      6,
    );
  });
});

describe('ClaudeSessionCostLedger — totals that survive a daemon restart', () => {
  const result = (total: number) => ({
    type: 'result',
    session_id: SESSION,
    total_cost_usd: total,
    usage: { input_tokens: 0, output_tokens: 0 },
  });

  it('bills a restarted daemon’s next turn against the total the last one saw, keeping what was spent after it', () => {
    // The previous process last reported $500, then spent $70 on a turn the
    // user stopped, and exited at $570. A daemon restart used to forget the
    // $500, so the next process's $571 could only be read against the
    // transcript's $570 — billing $1 and dropping the stopped turn's $70.
    const dir = mkdtempSync(join(tmpdir(), 'claude-cost-totals-'));
    const store = new ClaudeCostTotalsFile(join(dir, 'totals.json'));
    const before = new ClaudeSessionCostLedger(undefined, store);
    readClaudeUsage(result(500), before);

    const after = new ClaudeSessionCostLedger(undefined, store);
    after.seedForResume(SESSION, { costUsd: 570, apiMs: null });

    expect(readClaudeUsage(result(571), after).costUsd).toBeCloseTo(71, 6);
  });

  it('reads a missing or unreadable file as nothing remembered', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claude-cost-totals-'));
    writeFileSync(join(dir, 'bad.json'), 'not json');

    expect(new ClaudeCostTotalsFile(join(dir, 'bad.json')).read()).toEqual([]);
    expect(new ClaudeCostTotalsFile(join(dir, 'none.json')).read()).toEqual([]);
  });
});

describe('ClaudeSessionCostLedger — a step off a known base is trusted', () => {
  // $0.0755 of the turn's own tokens on Opus 5, calibrated 1.0 — the same
  // fixture the running-total guard above is pinned with.
  const line = (total: number) => ({
    session_id: 's-known',
    total_cost_usd: total,
    duration_api_ms: 1_000,
    usage: {
      input_tokens: 100,
      output_tokens: 1_000,
      cache_read_input_tokens: 100_000,
      cache_creation_input_tokens: 0,
    },
    modelUsage: {
      'claude-opus-5': {
        contextWindow: 1_000_000,
        inputTokens: 100,
        outputTokens: 1_000,
        cacheReadInputTokens: 100_000,
        cacheCreationInputTokens: 0,
        costUSD: 0.0755,
      },
    },
  });

  it('bills background sub-agent spend that lands in a later result instead of clipping it to the turn’s own tokens', () => {
    // The clip used to cut such a step to the turn's own priced tokens; on a
    // real profile it cut $2,385.51 of real spend down to $522.85 over 57 turns.
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(line(10), ledger);

    expect(readClaudeUsage(line(15), ledger).costUsd).toBeCloseTo(5, 6);
  });

  it('still bounds a step whose total went DOWN — two processes on one session', () => {
    const ledger = new ClaudeSessionCostLedger(LIST_PRICES);
    readClaudeUsage(line(10), ledger);

    expect(readClaudeUsage(line(6), ledger).costUsd).toBeCloseTo(0.0755, 6);
  });
});

describe('readClaudeUsage — the first request of a turn', () => {
  const turnUsage = (
    ledger: ClaudeSessionCostLedger,
    lines: Record<string, unknown>[],
  ) =>
    lines
      .flatMap((line) => mapClaudeMessage(line, ledger))
      .flatMap((event) =>
        event.type === 'turn_complete' ? [event.usage] : [],
      )[0];

  const delegateLine = {
    ...severalRequestsLines[3],
    parent_tool_use_id: 'toolu_delegate',
  };

  it('reads it off the stream of a turn whose iterations hold the last request alone', () => {
    expect(
      turnUsage(new ClaudeSessionCostLedger(), [
        ...severalRequestsLines,
        severalRequestsResult,
      ]),
    ).toMatchObject({
      firstRequestContextTokens: FIRST_REQUEST_CONTEXT,
      firstRequestFromStream: true,
      contextTokens: LAST_REQUEST_CONTEXT,
    });
  });

  it('reports none when no main-thread request was seen', () => {
    expect(
      turnUsage(new ClaudeSessionCostLedger(), [
        delegateLine,
        severalRequestsResult,
      ]),
    ).toMatchObject({
      firstRequestContextTokens: null,
      contextTokens: LAST_REQUEST_CONTEXT,
    });
  });

  it('never takes a sub-agent’s request for the turn’s own', () => {
    expect(
      turnUsage(new ClaudeSessionCostLedger(), [
        delegateLine,
        ...severalRequestsLines,
        severalRequestsResult,
      ])?.firstRequestContextTokens,
    ).toBe(FIRST_REQUEST_CONTEXT);
  });

  const withoutUsage = (
    line: Record<string, unknown>,
  ): Record<string, unknown> => ({
    ...line,
    message: { ...(line.message as object), usage: undefined },
  });

  it('reports none, never the second request, when the first one carried no usage', () => {
    const usage = turnUsage(new ClaudeSessionCostLedger(), [
      withoutUsage(severalRequestsLines[0]!),
      ...severalRequestsLines.slice(1),
      severalRequestsResult,
    ]);

    expect(usage).toMatchObject({
      firstRequestContextTokens: null,
      contextTokens: LAST_REQUEST_CONTEXT,
    });
    expect(usage).not.toHaveProperty('firstRequestFromStream');
  });

  it('takes the first request’s usage from a later line of the same response', () => {
    expect(
      turnUsage(new ClaudeSessionCostLedger(), [
        withoutUsage(severalRequestsLines[0]!),
        ...severalRequestsLines,
        severalRequestsResult,
      ]),
    ).toMatchObject({
      firstRequestContextTokens: FIRST_REQUEST_CONTEXT,
      firstRequestFromStream: true,
    });
  });

  it('starts over on the next turn of the session', () => {
    const ledger = new ClaudeSessionCostLedger();
    turnUsage(ledger, [...severalRequestsLines, severalRequestsResult]);

    expect(
      turnUsage(ledger, [severalRequestsLines[3]!, severalRequestsResult])
        ?.firstRequestContextTokens,
    ).toBe(LAST_REQUEST_CONTEXT);
  });

  it('keeps it across an init the CLI prints again in the middle of the turn', () => {
    const init = {
      type: 'system',
      subtype: 'init',
      session_id: SEVERAL_REQUESTS_SESSION,
    };

    expect(
      turnUsage(new ClaudeSessionCostLedger(), [
        severalRequestsLines[0]!,
        init,
        ...severalRequestsLines.slice(1),
        severalRequestsResult,
      ])?.firstRequestContextTokens,
    ).toBe(FIRST_REQUEST_CONTEXT);
  });

  it('drops the request of a process whose result never came once the session is resumed', () => {
    const ledger = new ClaudeSessionCostLedger();
    turnUsage(ledger, [severalRequestsLines[0]!]);
    ledger.expectResume(SEVERAL_REQUESTS_SESSION, () => undefined);

    expect(
      turnUsage(ledger, [severalRequestsLines[3]!, severalRequestsResult])
        ?.firstRequestContextTokens,
    ).toBe(LAST_REQUEST_CONTEXT);
  });
});
