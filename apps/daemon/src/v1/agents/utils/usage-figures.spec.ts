import { describe, expect, it } from 'vitest';

import { foldUsage, spendOnlyUsage } from './fold-turn-complete';
import {
  addUsage,
  emptyTotals,
  sumUsagePayloads,
  type UsageFigures,
  usageFiguresFrom,
  usageFiguresFromRaw,
  workedMsOf,
} from './usage-figures';

/**
 * This module is the single point where "the CLI did not report it" becomes
 * null, for both the per-chat metrics panel and the Stats page's ledger. The
 * cases below are the ones that were missing: a PARTIAL payload — the actual
 * cursor-agent shape, where tokens are present and cost, cache and timings are
 * not — and non-numeric values. Without them, defaulting any field to 0 here
 * left every other spec in both features green while writing a fabricated
 * figure into an append-only ledger no backfill would go back and correct.
 */
describe('usageFiguresFrom', () => {
  it('reads every field a turn reported', () => {
    expect(
      usageFiguresFrom({
        usage: {
          costUsd: 0.4,
          estimatedCostUsd: 0.4,
          inputTokens: 800,
          outputTokens: 150,
          cacheReadTokens: 40,
          cacheCreationTokens: 5,
          thinkingTokens: 3,
          durationMs: 2_000,
          apiMs: 1_500,
          ttftMs: 210,
          timeToRequestMs: 40,
          numTurns: 3,
        },
      }),
    ).toEqual({
      costUsd: 0.4,
      estimatedCostUsd: 0.4,
      inputTokens: 800,
      outputTokens: 150,
      cacheReadTokens: 40,
      cacheCreationTokens: 5,
      thinkingTokens: 3,
      durationMs: 2_000,
      apiMs: 1_500,
      ttftMs: 210,
      timeToRequestMs: 40,
      numTurns: 3,
    });
  });

  it('leaves every UNREPORTED field null while keeping the reported ones', () => {
    // The cursor-agent shape: input/output tokens only. Defaulting any of the
    // absent fields to 0 would claim this turn was free and instantaneous.
    expect(
      usageFiguresFrom({ usage: { inputTokens: 800, outputTokens: 150 } }),
    ).toEqual({
      costUsd: null,
      estimatedCostUsd: null,
      inputTokens: 800,
      outputTokens: 150,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      durationMs: null,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
    });
  });

  it('keeps a genuinely reported zero, which is not the same as silence', () => {
    const figures = usageFiguresFrom({
      usage: { costUsd: 0, cacheReadTokens: 0 },
    });

    expect(figures?.costUsd).toBe(0);
    expect(figures?.cacheReadTokens).toBe(0);
    // …and the fields alongside them stay null, so one turn carries both
    // meanings at once without either collapsing into the other.
    expect(figures?.inputTokens).toBeNull();
  });

  it('refuses a value that is not a finite number rather than fabricating one', () => {
    const figures = usageFiguresFrom({
      usage: {
        costUsd: '0.4',
        inputTokens: Number.NaN,
        outputTokens: Number.POSITIVE_INFINITY,
        thinkingTokens: null,
        apiMs: { nested: 1 },
        numTurns: '3',
      },
    });

    // A version-volatile CLI payload degrades to "not measured" — never to a
    // coerced number, and never to a NaN that would poison every total it is
    // added into.
    expect(figures).toEqual({
      costUsd: null,
      estimatedCostUsd: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      durationMs: null,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
    });
  });

  it('answers null for a payload carrying no usage at all', () => {
    // Distinct from a payload whose usage is present but empty: this turn is
    // not counted at all, rather than counted with nothing measured.
    expect(usageFiguresFrom({ stopReason: 'end_turn' })).toBeNull();
    expect(usageFiguresFrom({ usage: null })).toBeNull();
    expect(usageFiguresFrom({ usage: 'nope' })).toBeNull();
    expect(usageFiguresFrom(null)).toBeNull();
  });

  it('counts a turn whose usage object is present but empty', () => {
    // The turn happened and reported an (empty) accounting, so it IS a turn —
    // with every figure unmeasured.
    expect(usageFiguresFrom({ usage: {} })).toEqual({
      costUsd: null,
      estimatedCostUsd: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      durationMs: null,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
    });
  });
});

describe('usageFiguresFromRaw', () => {
  it('reads a stored payload', () => {
    expect(
      usageFiguresFromRaw(JSON.stringify({ usage: { costUsd: 1.25 } }))
        ?.costUsd,
    ).toBe(1.25);
  });

  it('answers null for a payload that will not parse', () => {
    // One unreadable row costs its own turn's accounting, never the caller's
    // whole sweep.
    expect(usageFiguresFromRaw('not json {')).toBeNull();
    expect(usageFiguresFromRaw('')).toBeNull();
  });
});

function figures(overrides: Partial<UsageFigures> = {}): UsageFigures {
  return {
    costUsd: 0.1,
    estimatedCostUsd: null,
    inputTokens: 100,
    outputTokens: 20,
    cacheReadTokens: 5,
    cacheCreationTokens: 2,
    thinkingTokens: 1,
    durationMs: 1_000,
    apiMs: 800,
    ttftMs: 150,
    timeToRequestMs: 30,
    numTurns: 1,
    ...overrides,
  };
}

describe('addUsage', () => {
  it('accumulates every reported figure and counts the turn', () => {
    const totals = emptyTotals();

    addUsage(totals, figures());
    addUsage(totals, figures());

    expect(totals).toEqual({
      turns: 2,
      costedTurns: 2,
      costUsd: 0.2,
      estimatedCostUsd: null,
      inputTokens: 200,
      outputTokens: 40,
      cacheReadTokens: 10,
      cacheCreationTokens: 4,
      thinkingTokens: 2,
      workedMs: 2_000,
    });
  });

  it('leaves a figure null when no turn reported it', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ costUsd: null, thinkingTokens: null }));
    addUsage(totals, figures({ costUsd: null, thinkingTokens: null }));

    expect(totals.costUsd).toBeNull();
    expect(totals.thinkingTokens).toBeNull();
    expect(totals.inputTokens).toBe(200);
    expect(totals.turns).toBe(2);
  });

  it('does not let one CLI’s silence dilute another’s measurement', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ costUsd: 0.75 }));
    addUsage(totals, figures({ costUsd: null }));

    // 0.75, not 0.375 — the unreported turn contributes nothing rather than a
    // zero, so the sum is what was actually spent.
    expect(totals.costUsd).toBe(0.75);
    expect(totals.turns).toBe(2);
  });

  it('counts only the turns that reported a cost as costed', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ costUsd: 1 }));
    addUsage(totals, figures({ costUsd: null }));
    addUsage(totals, figures({ costUsd: 0 }));

    // Three turns happened; two priced them. An average spend divided by
    // `turns` would report 0.33 for work that actually cost 0.50 per priced
    // turn — the dilution this field exists to remove. A measured 0 IS a
    // price, so it counts.
    expect(totals.turns).toBe(3);
    expect(totals.costedTurns).toBe(2);
    expect(totals.costUsd).toBe(1);
  });

  it('totals the part geniro priced itself apart from the CLIs’ own bills', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ costUsd: 1, estimatedCostUsd: 1 }));
    addUsage(totals, figures({ costUsd: 2, estimatedCostUsd: null }));

    // $3 spent, of which $1 is geniro's list-price arithmetic.
    expect(totals.costUsd).toBe(3);
    expect(totals.estimatedCostUsd).toBe(1);
  });

  it('states no estimate for a period whose costs were all the CLIs’ own', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ costUsd: 1 }));

    expect(totals.estimatedCostUsd).toBeNull();
  });

  it('leaves worked time unmeasured when the CLI reported no duration', () => {
    const totals = emptyTotals();

    addUsage(totals, figures({ durationMs: null }));

    expect(totals.workedMs).toBeNull();
  });
});

describe('workedMsOf', () => {
  it("takes a turn's card time out of its CLI duration", () => {
    expect(workedMsOf({ durationMs: 10_000, heldMs: 4_000 })).toBe(6_000);
  });

  it('clamps at zero when the card time exceeds the CLI duration', () => {
    expect(workedMsOf({ durationMs: 1_000, heldMs: 4_000 })).toBe(0);
  });

  it('counts the CLI duration whole when no card time is given', () => {
    expect(workedMsOf({ durationMs: 10_000 })).toBe(10_000);
    expect(workedMsOf({ durationMs: 10_000, heldMs: null })).toBe(10_000);
  });

  it('is null when the CLI timed nothing, whatever the card time', () => {
    expect(workedMsOf({ durationMs: null, heldMs: 4_000 })).toBeNull();
  });
});

describe('addUsage with card time', () => {
  it('adds each turn at its worked time, less its card time', () => {
    const totals = emptyTotals();

    addUsage(totals, { ...figures({ durationMs: 10_000 }), heldMs: 4_000 });
    addUsage(totals, figures({ durationMs: 2_000 }));

    expect(totals.workedMs).toBe(8_000);
  });

  it('leaves worked time null when no turn timed its work', () => {
    const totals = emptyTotals();

    addUsage(totals, { ...figures({ durationMs: null }), heldMs: 4_000 });

    expect(totals.workedMs).toBeNull();
  });
});

describe('sumUsagePayloads', () => {
  it('totals the turns that reported usage and skips the rest', () => {
    const totals = sumUsagePayloads([
      JSON.stringify({ usage: { costUsd: 1, inputTokens: 100 } }),
      JSON.stringify({ stopReason: 'end_turn' }),
      'not json {',
      JSON.stringify({ usage: { costUsd: 2, inputTokens: 50 } }),
    ]);

    // Two of the four payloads carry usage; the turn count must reflect that
    // rather than the number of rows read.
    expect(totals).toMatchObject({ turns: 2, costUsd: 3, inputTokens: 150 });
  });

  it('counts no turn that only states its context, unless spend was folded in', () => {
    const contextOnly = {
      ...spendOnlyUsage(0, null),
      costUsd: null,
      contextOnly: true as const,
      contextTokens: 214,
    };

    expect(
      sumUsagePayloads([JSON.stringify({ usage: contextOnly })]).turns,
    ).toBe(0);
    expect(
      sumUsagePayloads([
        JSON.stringify({
          usage: foldUsage(contextOnly, spendOnlyUsage(0.5, null)),
        }),
      ]),
    ).toMatchObject({ turns: 1, costUsd: 0.5 });
  });

  it('answers an all-null total for a thread whose CLI reports nothing', () => {
    const totals = sumUsagePayloads([
      JSON.stringify({ usage: { inputTokens: 10 } }),
      JSON.stringify({ usage: { inputTokens: 20 } }),
    ]);

    expect(totals.turns).toBe(2);
    expect(totals.inputTokens).toBe(30);
    // "not measured", not "cost nothing" — the whole point of the fold.
    expect(totals.costUsd).toBeNull();
    expect(totals.workedMs).toBeNull();
  });
});
