/** The pauses before each try; past the last one only a turn or a press asks the server again. */
export const SILENT_RETRY_DELAYS_MS: readonly number[] = [
  15_000, 30_000, 60_000, 120_000, 300_000,
];

/** How many failed tries a quiet series makes before the user is told. */
export const QUIET_TRIES = 3;

interface Series {
  timer: NodeJS.Timeout | null;
  /** The user has not been told of this failure yet. */
  quiet: boolean;
}

/**
 * Tries a silent server again a few times, each after a longer pause, so a
 * short outage passes without the user. A quiet series keeps the failure from
 * them until {@link QUIET_TRIES} tries failed, then goes on trying. One series
 * per server at a time.
 */
export class SilentServerRetries {
  private readonly series = new Map<string, Series>();
  delaysMs = SILENT_RETRY_DELAYS_MS;

  constructor(
    /** Asks the server once and answers whether it is still worth another try. */
    private readonly tryAgain: (id: string) => Promise<boolean>,
    /** A quiet series stopped being quiet: the user is to be told. */
    private readonly onTold: (id: string) => void,
  ) {}

  start(id: string, quiet: boolean): void {
    if (!this.series.has(id)) {
      const series: Series = { timer: null, quiet };
      this.series.set(id, series);
      this.wait(id, series, 0);
    }
  }

  /** Whether a series for this server is under way. */
  running(id: string): boolean {
    return this.series.has(id);
  }

  /** Whether the server is being tried again and the user is not told yet. */
  quiet(id: string): boolean {
    return this.series.get(id)?.quiet === true;
  }

  /** Stop keeping the failure from the user; the tries go on. */
  tell(id: string): void {
    const series = this.series.get(id);
    if (series?.quiet === true) {
      series.quiet = false;
      this.onTold(id);
    }
  }

  stop(id: string): void {
    clearTimeout(this.series.get(id)?.timer ?? undefined);
    this.series.delete(id);
  }

  stopAll(): void {
    for (const id of [...this.series.keys()]) {
      this.stop(id);
    }
  }

  private wait(id: string, series: Series, attempt: number): void {
    const delay = this.delaysMs[attempt];
    if (attempt >= QUIET_TRIES || delay === undefined) {
      this.tell(id);
    }
    if (delay === undefined) {
      this.series.delete(id);
      return;
    }
    series.timer = setTimeout(() => {
      void this.tryAgain(id)
        .catch(() => false)
        .then((again) => {
          if (this.series.get(id) !== series) {
            return;
          }
          if (again) {
            this.wait(id, series, attempt + 1);
          } else {
            this.series.delete(id);
          }
        });
    }, delay);
    series.timer.unref();
  }
}
