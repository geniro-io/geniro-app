import type {
  AgentEvent,
  AgentModelCost,
  AgentUsage,
} from '../adapters/adapter.types';
import { mergeModelCosts, splitOf } from './model-costs';

type TurnComplete = Extract<AgentEvent, { type: 'turn_complete' }>;

/**
 * One `turn_complete` for a turn the CLI answered in TWO `result` lines.
 *
 * That happens when a follow-up written into the turn is taken only after its
 * first `result` (see `AgentEvent`'s `user_message_consumed`): geniro holds
 * the first line back and settles on the second, and both segments are the
 * same turn's work. Dropping the first would lose its bill — the adapter has
 * already turned each line into THAT segment's figures, so they add up.
 *
 * What the segments did is SUMMED (tokens, cost, time). What describes the
 * window NOW is the later reading, falling back to the earlier one only where
 * the later said nothing: a context measurement is a level, not a total. The
 * answer and the stop reason are the later segment's, since that is what the
 * turn ended on.
 */
export function foldTurnComplete(
  earlier: TurnComplete,
  later: TurnComplete,
): TurnComplete {
  return {
    ...later,
    usage: foldUsage(earlier.usage, later.usage),
    finalText: later.finalText ?? earlier.finalText,
  };
}

/** The usage of work whose money is all that was measured of it. */
export function spendOnlyUsage(
  costUsd: number,
  estimatedCostUsd: number | null,
): AgentUsage {
  return {
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    thinkingTokens: null,
    contextTokens: null,
    contextWindowTokens: null,
    contextModel: null,
    costUsd,
    ...(estimatedCostUsd !== null && estimatedCostUsd > 0
      ? { estimatedCostUsd }
      : {}),
    durationMs: null,
    apiMs: null,
    ttftMs: null,
    timeToRequestMs: null,
    numTurns: null,
  };
}

/**
 * Two segments' figures as one — summed where they are work done, the later
 * reading where they describe the window now. Also what folds a superseded
 * segment into a turn that ended in a failure or a Stop, whose own `usage` is
 * the last segment's alone.
 */
export function foldUsage(
  earlier: AgentUsage | null,
  later: AgentUsage | null,
): AgentUsage | null {
  if (earlier === null || later === null) {
    return later ?? earlier;
  }
  // The window and the model it describes travel as a PAIR: a window read off
  // one segment under the other segment's model name would be filed under the
  // wrong model by the cross-run window cache.
  const windowReading = later.contextWindowTokens !== null ? later : earlier;
  // Whether the count is an estimate belongs to the count it describes.
  const contextReading = later.contextTokens !== null ? later : earlier;
  const estimatedCostUsd = sum(
    earlier.estimatedCostUsd ?? null,
    later.estimatedCostUsd ?? null,
  );
  return {
    inputTokens: sum(earlier.inputTokens, later.inputTokens),
    outputTokens: sum(earlier.outputTokens, later.outputTokens),
    cacheReadTokens: sum(earlier.cacheReadTokens, later.cacheReadTokens),
    cacheCreationTokens: sum(
      earlier.cacheCreationTokens,
      later.cacheCreationTokens,
    ),
    thinkingTokens: sum(earlier.thinkingTokens, later.thinkingTokens),
    contextTokens: contextReading.contextTokens,
    ...(contextReading.contextEstimated === true
      ? { contextEstimated: true }
      : {}),
    contextWindowTokens: windowReading.contextWindowTokens,
    contextModel: windowReading.contextModel,
    costUsd: sum(earlier.costUsd, later.costUsd),
    ...(estimatedCostUsd === null ? {} : { estimatedCostUsd }),
    durationMs: sum(earlier.durationMs, later.durationMs),
    apiMs: sum(earlier.apiMs, later.apiMs),
    // A COUNT of requests made, like the token fields above — sums.
    numTurns: sum(earlier.numTurns, later.numTurns),
    // Both describe the START of the turn (time to the first token, time
    // before the first request), which happened in the EARLIER segment —
    // never summed, and falling back to the later reading only when the
    // earlier one said nothing.
    ...(earlier.firstRequestContextTokens === undefined
      ? {}
      : { firstRequestContextTokens: earlier.firstRequestContextTokens }),
    ...(earlier.firstRequestFromStream === undefined
      ? {}
      : { firstRequestFromStream: earlier.firstRequestFromStream }),
    ttftMs: earlier.ttftMs ?? later.ttftMs,
    timeToRequestMs: earlier.timeToRequestMs ?? later.timeToRequestMs,
    // Describes the cache as the turn LEFT it, so the later segment's reading —
    // and its reason travels with it, since a reason explains one lifetime.
    promptCacheTtlMs: later.promptCacheTtlMs ?? earlier.promptCacheTtlMs,
    promptCacheTtlReason:
      later.promptCacheTtlMs !== null && later.promptCacheTtlMs !== undefined
        ? later.promptCacheTtlReason
        : earlier.promptCacheTtlReason,
    modelCosts: foldModelCosts(earlier, later),
  };
}

/**
 * Both segments' splits merged — and none when either segment spent money it
 * did not split, since the merged split would then not add up to the sum.
 */
function foldModelCosts(
  earlier: AgentUsage,
  later: AgentUsage,
): AgentModelCost[] | null {
  const parts: AgentModelCost[][] = [];
  for (const segment of [earlier, later]) {
    const split = splitOf(segment.modelCosts, segment.costUsd);
    if (split !== null) {
      parts.push(split);
    } else if ((segment.costUsd ?? 0) !== 0) {
      return null;
    }
  }
  return parts.length === 0 ? null : mergeModelCosts(parts);
}

/** Null only when NEITHER segment measured it — null means "not measured". */
function sum(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
