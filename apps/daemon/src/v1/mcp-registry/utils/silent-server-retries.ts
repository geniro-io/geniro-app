/** The pauses before each try; past the last one only a turn or a press asks the server again. */
export const SILENT_RETRY_DELAYS_MS: readonly number[] = [
  15_000, 30_000, 60_000, 120_000, 300_000,
];

/**
 * Tries a silent server again a few times, each after a longer pause, so a
 * short network outage does not leave it marked as failed until some turn
 * finds it working. One series per server at a time.
 */
export class SilentServerRetries {
  private readonly series = new Map<string, NodeJS.Timeout>();
  delaysMs = SILENT_RETRY_DELAYS_MS;

  /** `tryAgain` asks the server once and answers whether it is still worth another try. */
  constructor(private readonly tryAgain: (id: string) => Promise<boolean>) {}

  start(id: string): void {
    if (!this.series.has(id)) {
      this.wait(id, 0);
    }
  }

  /** Whether a series for this server is under way. */
  running(id: string): boolean {
    return this.series.has(id);
  }

  stop(id: string): void {
    clearTimeout(this.series.get(id));
    this.series.delete(id);
  }

  stopAll(): void {
    for (const id of [...this.series.keys()]) {
      this.stop(id);
    }
  }

  private wait(id: string, attempt: number): void {
    const delay = this.delaysMs[attempt];
    if (delay === undefined) {
      this.series.delete(id);
      return;
    }
    const timer = setTimeout(() => {
      void this.tryAgain(id)
        .catch(() => false)
        .then((again) => {
          if (this.series.get(id) !== timer) {
            return;
          }
          if (again) {
            this.wait(id, attempt + 1);
          } else {
            this.series.delete(id);
          }
        });
    }, delay);
    timer.unref();
    this.series.set(id, timer);
  }
}
