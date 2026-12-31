import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import type { AgentKind } from '../../runs/runs.types';
import type { TeamMember } from '../teams.types';
import {
  type AccountConnectionNames,
  pickingAccounts,
} from '../utils/picked-connections';
import { TeamStoreService } from './team-store.service';

const keyOf = (agent: AgentKind, configDir: string | null): string =>
  `${agent}\u0000${configDir ?? ''}`;

/**
 * Turns the lists of picked connections an earlier version wrote into
 * switches (`TeamStoreService.switchPicked`), once their accounts are known
 * signed in and could be read: signed out, an app lists fewer connections than
 * the account has, and those left out would load after the next sign-in. Until
 * then such an agent goes on loading only what was picked. It asks an agent app
 * only for an account that has such a list, so a library without one starts
 * nothing.
 */
@Injectable()
export class PickedConnectionsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PickedConnectionsService.name);
  private stopWaiting: (() => void) | null = null;

  constructor(
    private readonly store: TeamStoreService,
    private readonly mcp: AgentMcpService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly signIns: AccountSignIns,
  ) {}

  onApplicationBootstrap(): void {
    this.stopWaiting = this.signIns.onChanged(() => void this.settle());
    void this.settle();
  }

  onModuleDestroy(): void {
    this.stopWaiting?.();
  }

  async settle(): Promise<string[]> {
    try {
      const accounts = new Map(
        (await this.store.everyRunner())
          .flatMap((member: Omit<TeamMember, 'id'>) => pickingAccounts(member))
          .map((account) => [keyOf(account.agent, account.configDir), account]),
      );
      if (accounts.size === 0) {
        this.stopWaiting?.();
        return [];
      }
      const names = new Map(
        await Promise.all(
          [...accounts].map(
            async ([key, { agent, configDir }]) =>
              [key, await this.namesOf(agent, configDir)] as const,
          ),
        ),
      );
      const written = await this.store.switchPicked(
        (agent, configDir) => names.get(keyOf(agent, configDir)) ?? null,
      );
      if (written.length > 0) {
        this.logger.log(
          `lists of picked connections became switches in ${written.join(', ')}`,
        );
      }
      return written;
    } catch (error) {
      this.logger.warn(
        `lists of picked connections stay as they are: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  private async namesOf(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<AccountConnectionNames> {
    if (
      this.adapters.for(agent).getConfig().mcp.allowListUnavailableReason !==
      null
    ) {
      return 'not-applied';
    }
    if (!this.signIns.isSignedIn(agent, configDir)) {
      return null;
    }
    try {
      return await this.mcp.everyNameOf(agent, configDir);
    } catch {
      return null;
    }
  }
}
