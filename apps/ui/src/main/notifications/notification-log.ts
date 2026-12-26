import type {
  NotificationLogState,
  NotificationRecord,
} from '../../shared/contracts';

export const NOTIFICATION_LOG_SIZE = 20;

/**
 * What became of the last {@link NOTIFICATION_LOG_SIZE} notifications, newest
 * first, and what macOS last answered to one. Held in memory: a thread's title
 * never outlives this launch here.
 */
export class NotificationLog {
  private records: readonly NotificationRecord[] = [];
  private verdict: NotificationLogState['verdict'] = null;
  private nextId = 1;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  add(entry: Omit<NotificationRecord, 'id' | 'at' | 'error'>): number {
    const id = this.nextId++;
    // One monitor can print for hours; its withheld reports keep one row a thread.
    const kept =
      entry.kind === 'monitor' && entry.outcome === 'withheld'
        ? this.records.filter(
            (record) =>
              record.kind !== 'monitor' ||
              record.outcome !== 'withheld' ||
              record.runId !== entry.runId,
          )
        : this.records;
    this.records = [
      { ...entry, id, at: this.now().toISOString(), error: null },
      ...kept,
    ].slice(0, NOTIFICATION_LOG_SIZE);
    this.changed();
    return id;
  }

  /** macOS answered for the notification `id`. */
  answered(id: number, answer: { shown: boolean; error: string | null }): void {
    this.verdict = { ...answer, at: this.now().toISOString() };
    this.patch(id, {
      outcome: answer.shown ? 'shown' : 'refused',
      error: answer.error,
    });
  }

  withdrawn(id: number): void {
    const record = this.records.find((each) => each.id === id);
    if (record !== undefined && record.outcome !== 'refused') {
      this.patch(id, { outcome: 'withdrawn' });
    }
  }

  read(): Omit<NotificationLogState, 'supported'> {
    return { verdict: this.verdict, records: this.records };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private patch(id: number, change: Partial<NotificationRecord>): void {
    this.records = this.records.map((record) =>
      record.id === id ? { ...record, ...change } : record,
    );
    this.changed();
  }

  private changed(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** The app's one log, shared by every {@link NotificationService} instance. */
export const appNotificationLog = new NotificationLog();
