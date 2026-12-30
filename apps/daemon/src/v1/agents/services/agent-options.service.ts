import { Injectable, Optional } from '@nestjs/common';

import { RunHomes } from '../../machines/services/run-homes.registry';
import {
  type AgentOptionsSnapshot,
  sanitizeAgentOptions,
} from '../utils/agent-options';

/**
 * The user's current agent switches, as Electron main pushed them
 * (`PUT /v1/agents/options`). In memory only: the daemon never reads
 * settings.json, so every daemon start is told again. A turn reads these rather
 * than the copy its run snapshotted, so a flip reaches open chats, cards and
 * team members from their next turn.
 */
@Injectable()
export class AgentOptionsService {
  private pushed: AgentOptionsSnapshot | null = null;

  constructor(@Optional() private readonly homes?: RunHomes) {}

  set(options: AgentOptionsSnapshot): void {
    this.pushed = sanitizeAgentOptions(options);
  }

  get current(): AgentOptionsSnapshot | null {
    return this.pushed;
  }

  /**
   * One CLI's switches for a turn: the pushed ones once Electron has pushed any,
   * else the run's own copy, and that alone for a run another Geniro started
   * here, whose user set theirs there. Undefined when the set does not carry
   * that CLI, which the adapter reads as each option's declared default.
   */
  forTurn(
    agentKind: string,
    runCopy: AgentOptionsSnapshot,
    runId: string,
  ): Record<string, boolean> | undefined {
    const isOwn = (this.homes?.of(runId) ?? null) === null;
    return ((isOwn ? this.pushed : null) ?? runCopy)[agentKind];
  }
}
