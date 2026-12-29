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
    if (this.waits(key, version)) {
      return [];
    }
    const generation = this.generation;
    const listed = await probe();
    if (generation === this.generation) {
      this.note(key, version, listed.length > 0);
    }
    return listed;
  }

  /** Whether `key` missed under this version so recently that it is not asked again yet. */
  waits(key: string, version: string | null = null): boolean {
    const miss = this.missOf(key, version);
    return miss !== undefined && Date.now() < miss.retryAt;
  }

  /** What asking `key` came to: an answer ends its wait, a miss doubles it. */
  note(key: string, version: string | null, answered: boolean): void {
    if (answered) {
      this.misses.delete(key);
      return;
    }
    const count = (this.missOf(key, version)?.count ?? 0) + 1;
    const wait = Math.min(FIRST_WAIT_MS * 2 ** (count - 1), LONGEST_WAIT_MS);
    this.misses.set(key, { version, count, retryAt: Date.now() + wait });
  }

  private missOf(key: string, version: string | null) {
    const miss = this.misses.get(key);
    return miss?.version === version ? miss : undefined;
  }

  clear(): void {
    this.generation += 1;
    this.misses.clear();
  }
}
