import { Injectable } from '@nestjs/common';

/**
 * Every `execute` script of a run that is still working, its handed-back
 * calls included, so an archive or delete stops what they run (an `sh.run`
 * command, a wait) at once instead of at the command's own timeout.
 */
@Injectable()
export class RunScripts {
  private readonly live = new Map<string, Set<() => void>>();

  /** Holds one script's stop until the function returned is called. */
  hold(runId: string, stop: () => void): () => void {
    const stops = this.live.get(runId) ?? new Set<() => void>();
    stops.add(stop);
    this.live.set(runId, stops);
    return () => {
      const current = this.live.get(runId);
      if (current?.delete(stop) === true && current.size === 0) {
        this.live.delete(runId);
      }
    };
  }

  /** Stops every script the run holds. */
  abortRun(runId: string): void {
    const stops = this.live.get(runId);
    this.live.delete(runId);
    for (const stop of stops ?? []) {
      stop();
    }
  }
}
