import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ModelsService } from '../../agents/services/models.service';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import { CliProfilesService } from '../services/cli-profiles.service';

export const CLI_NAMES: Record<AgentKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  'cursor-agent': 'Cursor',
  grok: 'Grok',
};

/** The real service over the profiles named in Settings and those projects run on. */
export function knownCliProfiles({
  named = [],
  projects = [],
  unsupported = null,
  models = {},
}: {
  named?: { name: string; configDir: string; agentKind: AgentKind }[];
  projects?: { agentKind: AgentKind | null; configDir: string | null }[];
  unsupported?: string | null;
  /** The model ids each profile folder lists (`''` the default profile); a folder with no entry lists none. */
  models?: Record<string, string[]>;
} = {}): CliProfilesService {
  const em = { fork: () => em } as unknown as EntityManager;
  const resources = new ResourceCardService();
  resources.useConfigProfiles(() => named);
  return new CliProfilesService(
    em,
    resources,
    { listAll: async () => projects } as unknown as ProjectDao,
    {
      for: (kind: AgentKind) => ({
        getConfig: () => ({
          identity: { displayName: CLI_NAMES[kind] },
          configDir: { unavailableReason: unsupported },
        }),
      }),
    } as unknown as AgentAdapterRegistry,
    {
      list: async (_kind: AgentKind, configDir: string | null = null) =>
        (models[configDir ?? ''] ?? []).map((id) => ({
          id,
          label: id,
          source: 'cli' as const,
        })),
    } as unknown as ModelsService,
  );
}
