/** Lets at most `size` tasks run at once; the rest wait their turn, in order. */
export class AskSlots {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly size: number) {}

  /** `late` answers instead of a task whose turn did not come within `waitMs`. */
  async run<T>(
    task: () => Promise<T>,
    waitMs: number,
    late: () => T,
  ): Promise<T> {
    if (this.running >= this.size) {
      if (!(await this.turn(waitMs))) {
        return late();
      }
    } else {
      this.running += 1;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next === undefined) {
        this.running -= 1;
      } else {
        next();
      }
    }
  }

  private turn(waitMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const take = (): void => {
        clearTimeout(late);
        resolve(true);
      };
      const late = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(take), 1);
        resolve(false);
      }, waitMs);
      this.waiting.push(take);
    });
  }
}
