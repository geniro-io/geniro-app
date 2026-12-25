import { Injectable } from '@nestjs/common';

import { AgentEventBus } from './agent-events.bus';

/**
 * The calls an `execute` script handed back that still run, per run: the
 * agent is told their result later, so its thread is waiting on them, not
 * done. Each change is announced as `run_status.scriptWaits`, and the same
 * list rides every run row (`RunWire.scriptWaits`).
 */
@Injectable()
export class ScriptWaits {
  private readonly open = new Map<string, Map<number, string>>();
  private next = 0;

  constructor(private readonly bus: AgentEventBus) {}

  /** One handed-back call waiting on geniro's `tool`; the function returned ends it, once. */
  begin(runId: string, tool: string): () => void {
    const id = ++this.next;
    const calls = this.open.get(runId) ?? new Map<number, string>();
    calls.set(id, tool);
    this.open.set(runId, calls);
    this.announce(runId);
    return () => {
      const current = this.open.get(runId);
      if (current?.delete(id) !== true) {
        return;
      }
      if (current.size === 0) {
        this.open.delete(runId);
      }
      this.announce(runId);
    };
  }

  /** The tools the run's handed-back calls wait on, oldest first. */
  toolsOf(runId: string): string[] {
    return [...(this.open.get(runId)?.values() ?? [])];
  }

  private announce(runId: string): void {
    this.bus.publishRunStatus({
      runId,
      status: null,
      scriptWaits: this.toolsOf(runId),
    });
  }
}
