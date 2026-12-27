import { describe, expect, it } from 'vitest';

import type { AgentEvent, AgentUsage } from '../adapters/adapter.types';
import { foldTurnComplete } from './fold-turn-complete';

type TurnComplete = Extract<AgentEvent, { type: 'turn_complete' }>;

const NOTHING_MEASURED: AgentUsage = {
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  thinkingTokens: null,
  contextTokens: null,
  contextWindowTokens: null,
  contextModel: null,
  costUsd: null,
  durationMs: null,
  apiMs: null,
  ttftMs: null,
  timeToRequestMs: null,
  numTurns: null,
};

function complete(
  usage: Partial<AgentUsage> | null,
  finalText: string | null = null,
): TurnComplete {
  return {
    type: 'turn_complete',
    usage: usage === null ? null : { ...NOTHING_MEASURED, ...usage },
    stopReason: 'end_turn',
    finalText,
  };
}

describe('foldTurnComplete', () => {
  it('sums what each segment did', () => {
    const folded = foldTurnComplete(
      complete({ outputTokens: 100, costUsd: 1.1, durationMs: 600 }),
      complete({ outputTokens: 40, costUsd: 0.6, durationMs: 100 }),
    );

    expect(folded.usage).toMatchObject({
      outputTokens: 140,
      costUsd: 1.7000000000000002,
      durationMs: 700,
    });
  });

  it('sums only the priced-here part of the cost, keeping the CLI’s part plain', () => {
    const folded = foldTurnComplete(
      complete({ costUsd: 1, estimatedCostUsd: 1 }),
      complete({ costUsd: 0.5 }),
    );

    expect(folded.usage?.costUsd).toBe(1.5);
    expect(folded.usage?.estimatedCostUsd).toBe(1);
  });

  it('states no estimate when neither segment priced anything itself', () => {
    const folded = foldTurnComplete(
      complete({ costUsd: 1 }),
      complete({ costUsd: 0.5 }),
    );

    expect(folded.usage).not.toHaveProperty('estimatedCostUsd');
  });

  it('keeps the first request of the turn, which only the earlier segment made', () => {
    expect(
      foldTurnComplete(
        complete({
          contextTokens: 140_000,
          firstRequestContextTokens: 139_000,
          firstRequestFromStream: true,
        }),
        complete({
          contextTokens: 160_000,
          firstRequestContextTokens: 158_000,
          firstRequestFromStream: true,
        }),
      ).usage,
    ).toMatchObject({
      contextTokens: 160_000,
      firstRequestContextTokens: 139_000,
      firstRequestFromStream: true,
    });
    expect(
      foldTurnComplete(
        complete({ contextTokens: 140_000 }),
        complete({
          contextTokens: 160_000,
          firstRequestContextTokens: 158_000,
        }),
      ).usage,
    ).not.toHaveProperty('firstRequestContextTokens');
  });

  it('keeps a context estimate with the count it describes', () => {
    // The later count is the CLI's, so the earlier stand-in no longer applies.
    expect(
      foldTurnComplete(
        complete({ contextTokens: 900, contextEstimated: true }),
        complete({ contextTokens: 1_200 }),
      ).usage,
    ).not.toHaveProperty('contextEstimated');
    // The later segment said nothing, so the earlier stand-in is what is shown.
    expect(
      foldTurnComplete(
        complete({ contextTokens: 900, contextEstimated: true }),
        complete({}),
      ).usage,
    ).toMatchObject({ contextTokens: 900, contextEstimated: true });
  });

  it('merges both segments’ cost splits per model', () => {
    const folded = foldTurnComplete(
      complete({
        costUsd: 3,
        modelCosts: [
          { model: 'opus', costUsd: 2 },
          { model: 'haiku', costUsd: 1 },
        ],
      }),
      complete({
        costUsd: 1.5,
        modelCosts: [{ model: 'haiku', costUsd: 1.5 }],
      }),
    );

    expect(folded.usage?.modelCosts).toEqual([
      { model: 'haiku', costUsd: 2.5 },
      { model: 'opus', costUsd: 2 },
    ]);
  });

  it.each([null, 0])(
    'keeps the split beside a segment that cost %s',
    (cost) => {
      const folded = foldTurnComplete(
        complete({ costUsd: 3, modelCosts: [{ model: 'opus', costUsd: 3 }] }),
        complete({ costUsd: cost }),
      );

      expect(folded.usage?.modelCosts).toEqual([{ model: 'opus', costUsd: 3 }]);
    },
  );

  it('drops the split when one segment spent money it did not split', () => {
    const folded = foldTurnComplete(
      complete({ costUsd: 3, modelCosts: [{ model: 'opus', costUsd: 3 }] }),
      complete({ costUsd: 1 }),
    );

    expect(folded.usage?.costUsd).toBe(4);
    expect(folded.usage?.modelCosts).toBeNull();
  });

  it('keeps a figure neither segment measured as not measured, never zero', () => {
    const folded = foldTurnComplete(
      complete({ costUsd: 1 }),
      complete({ costUsd: 2 }),
    );

    expect(folded.usage?.thinkingTokens).toBeNull();
  });

  it('keeps the cache lifetime and its reason from the SAME segment', () => {
    // The later segment wrote the hour and stated no reason: the earlier
    // segment's extra-usage reason must not end up explaining it.
    const later = foldTurnComplete(
      complete({
        promptCacheTtlMs: 300_000,
        promptCacheTtlReason: 'extra-usage',
      }),
      complete({ promptCacheTtlMs: 3_600_000, promptCacheTtlReason: null }),
    );
    expect(later.usage).toMatchObject({
      promptCacheTtlMs: 3_600_000,
      promptCacheTtlReason: null,
    });

    // A later segment that wrote nothing keeps the earlier pair whole.
    const earlier = foldTurnComplete(
      complete({
        promptCacheTtlMs: 300_000,
        promptCacheTtlReason: 'extra-usage',
      }),
      complete({ promptCacheTtlMs: null }),
    );
    expect(earlier.usage).toMatchObject({
      promptCacheTtlMs: 300_000,
      promptCacheTtlReason: 'extra-usage',
    });
  });

  it('takes the window from the LATER reading, with the model it describes', () => {
    const folded = foldTurnComplete(
      complete({
        contextTokens: 200,
        contextWindowTokens: 1_000_000,
        contextModel: 'opus[1m]',
      }),
      complete({
        contextTokens: 300,
        contextWindowTokens: 200_000,
        contextModel: 'sonnet',
      }),
    );

    expect(folded.usage).toMatchObject({
      contextTokens: 300,
      contextWindowTokens: 200_000,
      contextModel: 'sonnet',
    });
  });

  it('keeps the earlier window and ITS model when the later names none', () => {
    const folded = foldTurnComplete(
      complete({ contextWindowTokens: 1_000_000, contextModel: 'opus[1m]' }),
      complete({ contextModel: 'sonnet' }),
    );

    expect(folded.usage).toMatchObject({
      contextWindowTokens: 1_000_000,
      contextModel: 'opus[1m]',
    });
  });

  it('ends on the later answer, and falls back to the earlier one', () => {
    expect(
      foldTurnComplete(complete(null, 'first'), complete(null, 'second'))
        .finalText,
    ).toBe('second');
    expect(
      foldTurnComplete(complete(null, 'first'), complete(null, null)).finalText,
    ).toBe('first');
  });

  it('keeps the one bill there is when a segment reported none', () => {
    expect(
      foldTurnComplete(complete({ costUsd: 1 }), complete(null)).usage?.costUsd,
    ).toBe(1);
  });

  it('sums numTurns — a COUNT of requests across both segments', () => {
    const folded = foldTurnComplete(
      complete({ numTurns: 3 }),
      complete({ numTurns: 2 }),
    );
    expect(folded.usage?.numTurns).toBe(5);
  });

  it('takes ttftMs and timeToRequestMs from the EARLIER segment, never the later', () => {
    // Both describe how the turn STARTED, which happened in the earlier
    // segment — a fold that took the later one would report a follow-up's
    // own startup latency as though it were the turn's first token.
    const folded = foldTurnComplete(
      complete({ ttftMs: 200, timeToRequestMs: 50 }),
      complete({ ttftMs: 9_999, timeToRequestMs: 9_999 }),
    );
    expect(folded.usage?.ttftMs).toBe(200);
    expect(folded.usage?.timeToRequestMs).toBe(50);
  });

  it('falls back to the LATER segment’s ttftMs/timeToRequestMs when the earlier reported none', () => {
    const folded = foldTurnComplete(
      complete({ ttftMs: null, timeToRequestMs: null }),
      complete({ ttftMs: 300, timeToRequestMs: 75 }),
    );
    expect(folded.usage?.ttftMs).toBe(300);
    expect(folded.usage?.timeToRequestMs).toBe(75);
  });
});
