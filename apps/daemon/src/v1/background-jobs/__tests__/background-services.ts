import type { EntityManager } from '@mikro-orm/sqlite';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ChatMetricsService } from '../../agents/services/chat-metrics.service';
import type { ConfigDirPinService } from '../../agents/services/config-dir-pin.service';
import type { BackgroundStandInDao } from '../dao/background-stand-in.dao';
import type { BackgroundStandInRow } from '../entity/background-stand-in.entity';
import { BackgroundAccountsService } from '../services/background-accounts.service';
import { BackgroundJobsRegistry } from '../services/background-jobs.registry';
import { BackgroundStandInsService } from '../services/background-stand-ins.service';

export interface PlanWindowDouble {
  label: string;
  percent: number;
  resetsAt: string | null;
}

/** Reads a refusal as claude's adapter does. */
export function refusalReader(): AgentAdapterRegistry {
  return {
    for: () => ({
      failureFrom: (message: string) =>
        /hit your (?:[a-z0-9'-]+ )*limit/i.test(message)
          ? {
              class: 'rate_limited',
              resetsAt: /resets\s+(.+)$/i.exec(message)?.[1] ?? null,
            }
          : {
              class: /not logged in/i.test(message)
                ? 'auth_expired'
                : 'crashed',
              resetsAt: null,
            },
    }),
  } as unknown as AgentAdapterRegistry;
}

export const noPins = {
  forRun: () => null,
} as unknown as ConfigDirPinService;

/** The accounts, stand-ins and list of background work over doubles of what they read. */
export function backgroundServices(
  options: {
    /** The plan window known of an account, by its config folder. */
    planWindow?: (configDir: string | null) => PlanWindowDouble | null;
    signIns?: AccountSignIns;
    em?: EntityManager;
    /** The stand-ins' table; one kept in memory when absent. */
    rows?: BackgroundStandInDao;
  } = {},
) {
  const signIns = options.signIns ?? new AccountSignIns();
  const accounts = new BackgroundAccountsService(
    refusalReader(),
    {
      knownPlanWindow: (_agent: unknown, configDir: string | null) =>
        options.planWindow?.(configDir) ?? null,
    } as unknown as ChatMetricsService,
    signIns,
  );
  accounts.onModuleInit();
  const table = new Map<string, BackgroundStandInRow>();
  const em = options.em ?? ({ fork: () => ({}) } as unknown as EntityManager);
  const standIns = new BackgroundStandInsService(
    em,
    options.rows ??
      ({
        listAll: () => Promise.resolve([...table.values()]),
        put: (row: BackgroundStandInRow) => {
          table.set(row.id, row);
          return Promise.resolve();
        },
        drop: (ids: readonly string[]) => {
          ids.forEach((id) => table.delete(id));
          return Promise.resolve();
        },
      } as unknown as BackgroundStandInDao),
    accounts,
  );
  const registry = new BackgroundJobsRegistry(accounts, standIns);
  registry.onModuleInit();
  return { signIns, accounts, standIns, registry };
}
