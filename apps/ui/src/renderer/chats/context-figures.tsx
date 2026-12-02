import { createContext } from 'react';

import {
  CONTEXT_ESTIMATE_NOTE,
  costEstimateTitle,
  formatExactUsd,
  formatTokens,
  markContextEstimate,
  markEstimate,
} from './agent-activity';
import type { LiveCost } from './call-context';
import { ContextMeter } from './context-meter';

/** A member's own running turn, as the live plane and its node row state it. */
export interface MemberTurnReading {
  contextTokens: number | null;
  contextWindowTokens: number | null;
  contextEstimated: boolean;
  runningCost: LiveCost | null;
}

/**
 * What a member's own turn reads while it runs, or null when it does not run
 * (or nothing measured it). Null for a surface with no team run.
 */
export const MemberTurnReadingContext = createContext<
  ((memberId: string) => MemberTurnReading | null) | null
>(null);

/**
 * An agent conversation's context ring, the ring's figure in words, and its
 * spend: the one look a call row and a member's block both state them in. Each
 * piece is drawn only when something measured it. The ring's readout asks for
 * the conversation it names (`memberId`, `callId`).
 */
export function ContextFigures({
  slot,
  runId,
  memberId = null,
  callId = null,
  contextTokens,
  contextWindowTokens,
  contextEstimated,
  costUsd,
  estimatedCostUsd,
  runningCost,
  live,
}: {
  /** Prefix of each piece's `data-slot`: `<slot>-context`, `-tokens`, `-cost`. */
  slot: string;
  runId: string | null;
  memberId?: string | null;
  callId?: string | null;
  contextTokens: number | null;
  contextWindowTokens: number | null;
  contextEstimated: boolean;
  costUsd: number | null;
  estimatedCostUsd: number | null;
  runningCost: LiveCost | null;
  live: boolean;
}): React.JSX.Element {
  return (
    <>
      {contextTokens === null ? null : (
        <span data-slot={`${slot}-context`} className="shrink-0">
          <ContextMeter
            runId={runId}
            memberId={memberId}
            callId={callId}
            contextTokens={contextTokens}
            contextWindowTokens={contextWindowTokens}
            contextEstimated={contextEstimated}
            live={live}
            runningCost={runningCost}
          />
        </span>
      )}
      {contextTokens === null ? null : (
        <span
          data-slot={`${slot}-tokens`}
          className="shrink-0 tabular-nums"
          title={contextEstimated ? CONTEXT_ESTIMATE_NOTE : undefined}>
          {markContextEstimate(
            contextWindowTokens === null
              ? `${formatTokens(contextTokens)} context`
              : `${formatTokens(contextTokens)} / ${formatTokens(contextWindowTokens)}`,
            contextEstimated,
          )}
        </span>
      )}
      {costUsd === null ? null : (
        <span
          data-slot={`${slot}-cost`}
          className="shrink-0 tabular-nums"
          title={costEstimateTitle(costUsd, estimatedCostUsd)}>
          {markEstimate(formatExactUsd(costUsd), estimatedCostUsd)}
        </span>
      )}
    </>
  );
}
