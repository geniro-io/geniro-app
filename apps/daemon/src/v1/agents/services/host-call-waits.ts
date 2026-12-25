import { Injectable } from '@nestjs/common';

import type { AgentTurnHandle } from '../adapters/adapter.types';

/**
 * Which turn a call to geniro's own MCP endpoint keeps waiting, so the turn's
 * silence deadline does not run while geniro itself is what the CLI waits on:
 * a question or a card nobody pressed yet, a callee still working.
 */
@Injectable()
export class HostCallWaits {
  private readonly turns = new Map<string, AgentTurnHandle>();

  /** `caller` is the caller key the endpoint names the asking conversation by. */
  turnStarted(runId: string, caller: string, turn: AgentTurnHandle): void {
    const key = `${runId}::${caller}`;
    this.turns.set(key, turn);
    void turn.done.finally(() => {
      if (this.turns.get(key) === turn) {
        this.turns.delete(key);
      }
    });
  }

  async during<T>(
    runId: string,
    caller: string,
    call: () => Promise<T>,
  ): Promise<T> {
    const resume = this.turns.get(`${runId}::${caller}`)?.pauseSilence?.();
    try {
      return await call();
    } finally {
      resume?.();
    }
  }
}
