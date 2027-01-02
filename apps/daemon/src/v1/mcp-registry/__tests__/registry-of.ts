import { NotFoundException } from '@packages/common';

import type { RuntimeInfo } from '../../../auth/runtime';
import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { RunDao } from '../../agents/dao/run.dao';
import type { AccountConnections } from '../../agents/services/account-connections.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { McpGatewayDirectory } from '../../agents/services/mcp-gateway-directory';
import type { ResourceCardService } from '../../agents/services/resource-card.service';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { RunHomes } from '../../machines/services/run-homes.registry';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { ProjectsService } from '../../projects/services/projects.service';
import { McpAgentToolsService } from '../services/mcp-agent-tools.service';
import { McpClientPool } from '../services/mcp-client-pool.service';
import { McpDiscoveryService } from '../services/mcp-discovery.service';
import { McpGatewayService } from '../services/mcp-gateway.service';
import { McpOAuthService } from '../services/mcp-oauth.service';
import { McpRegistryService } from '../services/mcp-registry.service';
import { McpRegistryEventBus } from '../services/mcp-registry-events.bus';
import { McpSecretsService } from '../services/mcp-secrets.service';
import { McpServerProcesses } from '../services/mcp-server-processes.service';
import { McpServerRuntime } from '../services/mcp-server-runtime.service';
import { McpServerStoreService } from '../services/mcp-server-store.service';
import { McpTravel } from '../services/mcp-travel.service';
import { tempListsStore } from './mcp-registry-fixtures';

/** The registry of one Geniro as the app wires it, over a fake Keychain and with no CLI installed. */
export function registryOf(
  homes: RunHomes,
  /** The projects of this Geniro's own; any other id is refused, as the app does. */
  projectIds: readonly string[],
  runs: Pick<RunDao, 'getById'>,
) {
  const disabled = new Map<string, string[]>();
  const projects = {
    get: (id: string) =>
      projectIds.includes(id)
        ? Promise.resolve({ id, name: `Project ${id}`, folder: null })
        : Promise.reject(
            new NotFoundException('PROJECT_NOT_FOUND', `no project: ${id}`),
          ),
    mcpRegistryDisabled: (id: string) =>
      Promise.resolve(disabled.get(id) ?? []),
  } as unknown as ProjectsService;
  const events = new McpRegistryEventBus();
  const store = new McpServerStoreService({ root: tempDir('mcp-') }, events);
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(keychain.run);
  const oauth = new McpOAuthService(store, secrets, events, {
    port: 47615,
  } as RuntimeInfo);
  const pool = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  const runtime = new McpServerRuntime(
    store,
    secrets,
    pool,
    projects,
    events,
    oauth,
    tempListsStore(),
  );
  runtime.onModuleInit();
  const settings = {
    read: () => null,
  } as unknown as AppSettingsSnapshotService;
  const discovery = new McpDiscoveryService(
    { all: () => new Map() } as unknown as AgentAdapterRegistry,
    { listAll: () => Promise.resolve([]) } as unknown as ProjectDao,
    store,
    settings,
  );
  const registry = new McpRegistryService(
    store,
    secrets,
    discovery,
    projects,
    events,
    new ProjectEventBus(),
    runtime,
    oauth,
    { offByAgent: () => [] } as unknown as AccountConnections,
  );
  const agentTools = new McpAgentToolsService(
    registry,
    discovery,
    store,
    projects,
    {} as ProjectScopeService,
    { fork: () => undefined } as never,
    runs as RunDao,
    settings,
    {} as ResourceCardService,
    homes,
  );
  return {
    store,
    secrets,
    keychain,
    oauth,
    runtime,
    discovery,
    agentTools,
    disabled,
    gateway: new McpGatewayService(
      new McpGatewayDirectory(),
      store,
      runtime,
      projects,
      discovery,
      homes,
    ),
    travel: new McpTravel(
      store,
      secrets,
      oauth,
      runtime,
      projects,
      discovery,
      agentTools,
      events,
    ),
    close: () => {
      runtime.onModuleDestroy();
      pool.onApplicationShutdown();
    },
  };
}
