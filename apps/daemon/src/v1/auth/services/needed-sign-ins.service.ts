import { Injectable } from '@nestjs/common';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { effectiveAccountKey } from '../../agents/utils/plan-limits-ledger';
import type {
  NeededMcpSignIn,
  NeededSignIns,
  NeededSignInsQuery,
} from '../auth.types';

/**
 * What a chat or team run needs the user to sign in to, over the accounts its
 * agents run on: answered from what the daemon already knows, so asking it
 * never starts a CLI or one of its MCP servers. A CLI's own MCP servers are
 * judged per account, from its folderless listing: a listing in the run's
 * folder would launch them.
 */
@Injectable()
export class NeededSignInsService {
  constructor(
    private readonly signIns: AccountSignIns,
    private readonly mcp: AgentMcpService,
  ) {}

  read({ accounts }: NeededSignInsQuery): NeededSignIns {
    const seen = new Set<string>();
    const unique = accounts.filter(({ agent, configDir }) => {
      const key = effectiveAccountKey(agent, configDir, null, null) ?? agent;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
    return {
      accounts: unique
        .filter(({ agent, configDir }) =>
          this.signIns.isSignedOut(agent, configDir),
        )
        .map(({ agent, configDir }) => ({
          agent,
          configDir,
          loginUnreadable: this.signIns.isUnreadable(agent, configDir),
        })),
      working: unique.filter(({ agent, configDir }) =>
        this.signIns.isSignedIn(agent, configDir),
      ),
      mcpServers: unique.flatMap(({ agent, configDir }): NeededMcpSignIn[] =>
        (this.mcp.knownStatus(agent, configDir).servers ?? [])
          .filter(
            (server) =>
              server.status === 'needs_auth' &&
              server.signInUnavailableReason === null,
          )
          .map((server) => ({ agent, configDir, server: server.name })),
      ),
    };
  }
}
