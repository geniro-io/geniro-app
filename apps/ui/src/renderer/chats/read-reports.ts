/** While a thread streams under its reader, one report a second is enough for the other devices. */
export const READ_REPORT_EVERY_MS = 1_000;

/** What this window tells the daemon its reader has read. */
export interface ReadReports {
  /** The reader saw `runId` up to `seq`: told at once, then at most once per {@link READ_REPORT_EVERY_MS}. */
  note: (runId: string, seq: number) => void;
  /** Tells whatever has not been told yet, a failed report included. */
  flush: () => void;
}

export function createReadReports(
  send: (runId: string, seq: number) => Promise<void>,
): ReadReports {
  const untold = new Map<string, number>();
  let window: ReturnType<typeof setTimeout> | null = null;
  const hold = (runId: string, seq: number): void => {
    untold.set(runId, Math.max(seq, untold.get(runId) ?? seq));
  };
  const flush = (): void => {
    const told = [...untold];
    untold.clear();
    for (const [runId, seq] of told) {
      send(runId, seq).catch(() => hold(runId, seq));
    }
  };
  const open = (): void => {
    window = setTimeout(() => {
      window = null;
      if (untold.size > 0) {
        flush();
        open();
      }
    }, READ_REPORT_EVERY_MS);
  };
  return {
    note: (runId, seq) => {
      hold(runId, seq);
      if (window === null) {
        flush();
        open();
      }
    },
    flush,
  };
}
