import type { UnmeasuredContextStore } from '../unmeasured-context.store';

/** The column {@link UnmeasuredContextStore} writes, in memory, so a spec can restart the live plane over it. */
export class FakeUnmeasuredContextStore {
  readonly runs = new Map<string, string>();

  set(runId: string, marks: string | null): void {
    if (marks === null) {
      this.runs.delete(runId);
    } else {
      this.runs.set(runId, marks);
    }
  }

  loadAll(): Promise<{ id: string; unmeasuredContext: string }[]> {
    return Promise.resolve(
      [...this.runs].map(([id, unmeasuredContext]) => ({
        id,
        unmeasuredContext,
      })),
    );
  }

  asStore(): UnmeasuredContextStore {
    return this as unknown as UnmeasuredContextStore;
  }
}
