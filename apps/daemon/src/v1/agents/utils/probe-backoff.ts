const FIRST_WAIT_MS = 30_000;

/** A CLI that answers again is noticed no later than a healthy one's refresh. */
const LONGEST_WAIT_MS = 30 * 60_000;

export class ProbeBackoff {
  private readonly misses = new Map<
    string,
    { version: string | null; count: number; retryAt: number }
  >();
  private generation = 0;

  async list<T>(
    profile: string | null,
    version: string | null,
    probe: () => Promise<T[]>,
  ): Promise<T[]> {
    const key = profile ?? '';
    const last = this.misses.get(key);
    const miss = last?.version === version ? last : undefined;
    if (miss && Date.now() < miss.retryAt) {
      return [];
    }
    const generation = this.generation;
    const listed = await probe();
    if (generation !== this.generation) {
      return listed;
    }
    if (listed.length > 0) {
      this.misses.delete(key);
    } else {
      const count = (miss?.count ?? 0) + 1;
      const wait = Math.min(FIRST_WAIT_MS * 2 ** (count - 1), LONGEST_WAIT_MS);
      this.misses.set(key, { version, count, retryAt: Date.now() + wait });
    }
    return listed;
  }

  clear(): void {
    this.generation += 1;
    this.misses.clear();
  }
}
