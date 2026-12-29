import type { NotificationPermissionState } from '../../shared/contracts';

type Answer = NonNullable<NotificationPermissionState['verdict']>;

/**
 * What macOS last answered to a notification, all that is known of the
 * permission Electron cannot read. Held in memory.
 */
export class PermissionAnswer {
  private verdict: Answer | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  answered(answer: { shown: boolean; error: string | null }): void {
    this.verdict = { ...answer, at: this.now().toISOString() };
    for (const listener of this.listeners) {
      listener();
    }
  }

  read(): Answer | null {
    return this.verdict;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** The app's one answer, shared by every {@link NotificationService} instance. */
export const appPermissionAnswer = new PermissionAnswer();
