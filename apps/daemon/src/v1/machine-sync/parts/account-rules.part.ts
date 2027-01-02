import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AccountConnections } from '../../agents/services/account-connections.service';
import { CodeAccountService } from '../../agents/services/code-account.service';
import {
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import { markOf } from '../../machines/utils/given-rows';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import {
  ACCOUNT_RULES,
  type HomeAccountRules,
  HomeAccountRulesSchema,
} from '../services/home-store';
import { HomeStores } from '../services/home-stores.service';

const thereSchema = z.object({ rules: HomeAccountRulesSchema.nullable() });
type There = z.infer<typeof thereSchema>;

/** What the user allowed of their accounts, held to wherever a chat runs and whoever signed the machine in. */
@Injectable()
export class AccountRulesPart extends SyncedPart<There, HomeAccountRules> {
  readonly id = 'account-rules';
  readonly title = 'Rules, skills and plugins';
  readonly thereSchema = thereSchema;
  readonly givenSchema = HomeAccountRulesSchema;
  override readonly mustHold = true;

  constructor(
    private readonly homes: HomeStores,
    private readonly connections: AccountConnections,
    private readonly codeAccounts: CodeAccountService,
    private readonly projects: ProjectEventBus,
  ) {
    super();
  }

  async read(home: string): Promise<There> {
    return { rules: (await this.homes.open(home)).accountRules };
  }

  async take(home: string, given: HomeAccountRules): Promise<void> {
    const store = await this.homes.open(home);
    await store.setFact(ACCOUNT_RULES, JSON.stringify(given));
    store.accountRules = given;
  }

  async answer(
    { rules }: There,
    { known }: SyncedMachine,
  ): Promise<SyncAnswer<HomeAccountRules>> {
    const given = {
      connectionsOff: this.connections.everyOff(),
      githubAccounts: await this.githubAccounts(known.projectIds),
    };
    return {
      gives: rules !== null && markOf(rules) === markOf(given) ? [] : [given],
      holds: null,
      stayed: [],
    };
  }

  onChanged(listener: () => void): () => void {
    const stops = [
      this.connections.onChanged(listener),
      this.codeAccounts.onChanged(listener),
    ];
    const projects = this.projects.allChanges().subscribe(listener);
    return () => {
      for (const stop of stops) {
        stop();
      }
      projects.unsubscribe();
    };
  }

  private async githubAccounts(
    projectIds: readonly string[],
  ): Promise<HomeAccountRules['githubAccounts']> {
    try {
      const everywhere = await this.codeAccounts.loginOfProject(null);
      const projects: Record<string, string> = {};
      for (const id of projectIds.toSorted()) {
        const login = await this.codeAccounts.loginOfProject(id);
        if (login !== null && login !== everywhere) {
          projects[id] = login;
        }
      }
      return { default: everywhere, projects };
    } catch {
      return null;
    }
  }
}
