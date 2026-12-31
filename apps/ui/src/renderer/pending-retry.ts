/**
 * How long to wait before asking again for a listing the daemon reported as
 * still being read.
 *
 * The daemon answers a cold MCP read immediately with `pending` and finishes
 * the dial behind it — that dial STARTS the user's own MCP servers, so it is
 * measured in seconds (6.7s here against nine of them) against a 400ms
 * first-paint budget. Asking again on this cadence is what turns the wait into
 * rows appearing rather than a spinner that ends in an empty panel.
 */
export const PENDING_RETRY_MS = 1000;

/**
 * Read, and read again every {@link PENDING_RETRY_MS} for as long as the answer
 * says the daemon is still reading. SHARED by both MCP hooks — the chat
 * panel's `useAgentMcp` and the team builder's `useNodeMcps` — so the cadence
 * and the loop exist once.
 *
 * The loop lives here, outside React state: each answer goes to `land`, and the
 * next ask is armed from that answer, never from a render. A poll whose answer
 * is the one held therefore redraws nothing, and a pending-then-pending answer
 * (the ordinary case for a cold dial) still asks again.
 *
 * `read(attempt)` must not reject — it answers a failure as a settled listing —
 * and a poll is a PLAIN re-read: only the first ask may bypass the daemon's
 * cache, since the dial being waited on is already running and a second one
 * would relaunch the user's servers. `firstDelayMs` null asks at once.
 * Answers the stop.
 */
export function readWhilePending<T>({
  read,
  land,
  pending,
  firstDelayMs,
}: {
  read: (attempt: number) => Promise<T>;
  land: (answer: T) => void;
  pending: (answer: T) => boolean;
  firstDelayMs: number | null;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = (attempt: number): void => {
    void read(attempt).then((answer) => {
      if (stopped) {
        return;
      }
      land(answer);
      if (!stopped && pending(answer)) {
        timer = setTimeout(() => ask(attempt + 1), PENDING_RETRY_MS);
      }
    });
  };
  if (firstDelayMs === null) {
    ask(0);
  } else {
    timer = setTimeout(() => ask(0), firstDelayMs);
  }
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
