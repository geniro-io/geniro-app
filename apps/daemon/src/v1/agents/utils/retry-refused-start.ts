import type { AgentEvent, AgentTurnHandle } from '../adapters/adapter.types';
import { formatPause } from './format-pause';

/** The pauses before a turn the CLI refused to start is started again. */
export const REFUSED_START_RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000];

type TurnError = Extract<AgentEvent, { type: 'error' }>;

/**
 * Open a turn, and open it again after a pause while the CLI refuses to start
 * it for a cause that passes (`startRefused`). The refusals in between are told
 * as notices, so `onEvent` hears one ending, and `done` settles after it. A
 * notice an earlier start already gave is not given again.
 */
export function retryRefusedStart(
  open: (onEvent: (event: AgentEvent) => void) => AgentTurnHandle,
  onEvent: (event: AgentEvent) => void,
): AgentTurnHandle {
  const attempts = REFUSED_START_RETRY_DELAYS_MS.length;
  const attempt: { refused: TurnError | null } = { refused: null };
  const told = new Set<string>();
  let retries = 0;
  let cancelled = false;
  let endPause = (): void => {};
  const sink = (event: AgentEvent): void => {
    if (
      event.type === 'error' &&
      event.startRefused !== undefined &&
      retries < attempts
    ) {
      attempt.refused = event;
      return;
    }
    if (event.type === 'notice') {
      if (retries > 0 && told.has(event.message)) {
        return;
      }
      told.add(event.message);
    }
    onEvent(event);
  };
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      endPause = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  let current = open(sink);
  const done = (async (): Promise<void> => {
    for (;;) {
      await current.done;
      const cause = attempt.refused?.startRefused?.cause;
      attempt.refused = null;
      if (cause === undefined) {
        return;
      }
      if (!cancelled) {
        const delayMs = REFUSED_START_RETRY_DELAYS_MS[retries]!;
        retries += 1;
        onEvent({
          type: 'notice',
          severity: 'info',
          message: `${cause} Trying again in ${formatPause(delayMs)} (attempt ${retries} of ${attempts}).`,
        });
        await pause(delayMs);
      }
      if (cancelled) {
        onEvent({ type: 'turn_cancelled' });
        return;
      }
      try {
        current = open(sink);
      } catch (err) {
        onEvent({
          type: 'error',
          message: `turn start failed: ${err instanceof Error ? err.message : String(err)}`,
        });
        return;
      }
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      endPause();
      current.cancel();
    },
    respondApproval: (...args) => current.respondApproval(...args),
    sendUserMessage: (message) => current.sendUserMessage(message),
    subagentsAFollowUpCancels: () => current.subagentsAFollowUpCancels?.() ?? 0,
    pauseSilence: () => current.pauseSilence?.() ?? (() => {}),
    attributableDelegate: () => current.attributableDelegate(),
    setApprovalMode: (mode) => current.setApprovalMode(mode),
    // Told apart from a turn that can only be cancelled by being there at all.
    detach: current.detach === undefined ? undefined : () => current.detach?.(),
    get detached() {
      return current.detached;
    },
  };
}
