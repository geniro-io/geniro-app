const ASK_AGAIN_MS = 10 * 60_000;
/** Well under what a request to this Geniro may take. */
const WAIT_MS = 10_000;

/**
 * What only the network knows, asked now and then. Nobody waits long for it:
 * an answer that is late is given next time, and until then the last one stands.
 */
export class SlowAnswer<T> {
  private known: { at: number; value: T } | null = null;
  private asking: Promise<void> | null = null;
  private isOutdated = true;
  /** Made while an answer is on its way, which knows nothing of them. */
  private changes: ((value: T) => T)[] = [];

  constructor(
    private readonly ask: (before: T | null) => Promise<T>,
    private readonly now: () => number = Date.now,
  ) {}

  /** Null while nothing is known. */
  async read(): Promise<T | null> {
    if (
      this.isOutdated ||
      this.known === null ||
      this.now() - this.known.at >= ASK_AGAIN_MS
    ) {
      this.asking ??= this.askNow().finally(() => {
        this.asking = null;
      });
      await noLongerThan(WAIT_MS, this.asking);
    }
    return this.known?.value ?? null;
  }

  /** This computer changed a part of it by itself, and the rest is asked anew. */
  change(next: (value: T) => T): void {
    if (this.known !== null) {
      this.known = { ...this.known, value: next(this.known.value) };
    }
    this.changes.push(next);
    this.isOutdated = true;
  }

  private async askNow(): Promise<void> {
    this.isOutdated = false;
    this.changes = [];
    let value: T = await this.ask(this.known?.value ?? null);
    for (const next of this.changes) {
      value = next(value);
    }
    this.known = { at: this.now(), value };
  }
}

function noLongerThan(ms: number, work: Promise<unknown>): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const end = (): void => {
      clearTimeout(timer);
      resolve();
    };
    work.then(end, end);
  });
}
