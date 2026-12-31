import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';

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
 * switches (`TeamStoreService.switchPicked`), once their accounts could be
 * read. Until then such an agent goes on loading only what was picked, and the
 * next start tries again. It asks an agent app only for an account that has
 * such a list, so a library without one starts nothing.
 */
@Injectable()
export class PickedConnectionsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PickedConnectionsService.name);

  constructor(
    private readonly store: TeamStoreService,
    private readonly mcp: AgentMcpService,
    private readonly adapters: AgentAdapterRegistry,
  ) {}

  onApplicationBootstrap(): void {
    void this.settle();
  }

  async settle(): Promise<string[]> {
    try {
      const accounts = new Map(
        (await this.store.everyRunner())
          .flatMap((member: Omit<TeamMember, 'id'>) => pickingAccounts(member))
          .map((account) => [keyOf(account.agent, account.configDir), account]),
      );
      if (accounts.size === 0) {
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
    try {
      return await this.mcp.everyNameOf(agent, configDir);
    } catch {
      return null;
    }
  }
}
