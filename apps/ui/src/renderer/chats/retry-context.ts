import { createContext } from 'react';

/** The open chat's Retry: run one failed row's turn again. */
export interface RetryOffer {
  retry: (seq: number) => void;
  /** The error rows already tried again, which offer it no more. */
  tried: ReadonlySet<number>;
}

/**
 * The rows a retry opened say which error row they answer.
 *
 * TWIN PARSER: `retryOf` is stamped by `ChatService.sendMessage` in the daemon.
 */
export function triedRows(rows: readonly { payload: unknown }[]): number[] {
  return rows.flatMap((row) => {
    const payload = row.payload;
    const seq =
      typeof payload === 'object' && payload !== null
        ? (payload as { retryOf?: unknown }).retryOf
        : undefined;
    return typeof seq === 'number' ? [seq] : [];
  });
}

/**
 * Null when there is no active run to retry — the row then renders as an
 * ordinary error rather than offering a button that cannot act.
 *
 * Whether the retry would actually SUCCEED is deliberately not asked here: the
 * daemon's route is the authority (`RUN_NOT_RESUMABLE`, `RETRY_STALE`, each in
 * words), which is the division the approval chip follows for `RUN_BUSY`.
 */
export const RetryContext = createContext<RetryOffer | null>(null);
