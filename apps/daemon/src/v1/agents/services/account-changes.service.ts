import { Injectable, Logger } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import { AgentSessionRegistry } from './agent-session.registry';
import { CacheResetService } from './cache-reset.service';

/**
 * A CLI is a different account now, or none: what it said of itself is
 * forgotten, and each process it keeps, started under the login before, is
 * replaced on its next turn. For an account of a CLI alone; a sign-in to one of
 * its MCP servers changes which tools a turn has, never which models are sold.
 */
@Injectable()
export class AccountChanges {
  private readonly logger = new Logger(AccountChanges.name);

  constructor(
    private readonly caches: CacheResetService,
    private readonly sessions: AgentSessionRegistry,
  ) {}

  changed(agent: AgentKind, because: string): void {
    const dropped = this.caches.forgetAgent(agent);
    const retired = this.sessions.markAgentStale(agent, because, 'account');
    if (dropped > 0 || retired > 0) {
      this.logger.log(
        `${agent}: dropped ${dropped} cached answer(s), ${retired} session(s) restart on their next turn — ${because}`,
      );
    }
  }
}
