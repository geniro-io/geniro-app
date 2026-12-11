import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import type { KeychainCommandRunner } from '../agents/utils/keychain-store';
import { runManagedCommand } from '../agents/utils/managed-command';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { AuthModule } from '../auth/auth.module';
import { ProjectsModule } from '../projects/projects.module';
import { McpOAuthCallbackController } from './controllers/mcp-oauth-callback.controller';
import { McpRegistryController } from './controllers/mcp-registry.controller';
import { MCP_REGISTRY_COMMAND_RUNNER } from './mcp-registry.types';
import { McpAgentToolsService } from './services/mcp-agent-tools.service';
import { McpCliHeldService } from './services/mcp-cli-held.service';
import { McpClientPool } from './services/mcp-client-pool.service';
import { McpDiscoveryService } from './services/mcp-discovery.service';
import { McpGatewayService } from './services/mcp-gateway.service';
import { McpOAuthService } from './services/mcp-oauth.service';
import { McpRegistryService } from './services/mcp-registry.service';
import { McpRegistryEventBus } from './services/mcp-registry-events.bus';
import { McpSecretsService } from './services/mcp-secrets.service';
import {
  DeleteMcpServerCard,
  MoveMcpServersCard,
  SaveMcpServerCard,
  SwitchMcpServerCard,
} from './services/mcp-server-cards';
import { McpServerListsStore } from './services/mcp-server-lists.store';
import { McpServerProcesses } from './services/mcp-server-processes.service';
import { McpServerRuntime } from './services/mcp-server-runtime.service';
import { McpServerStoreService } from './services/mcp-server-store.service';

/**
 * Geniro's own MCP server registry (`v1/mcp-registry`): server files in
 * `<userData>/mcp-servers/`, their secrets in the Keychain (`geniro.mcp`), and
 * the move of the servers the user's CLIs define into it, and the gateway's
 * side of every turn (`McpGatewayService`, registered into `v1/agents`'s
 * `McpGatewayDirectory`). Nothing in `v1/agents` imports it.
 */
@Module({
  imports: [AgentsModule, AuthModule, ProjectsModule, AppSettingsModule],
  controllers: [McpRegistryController, McpOAuthCallbackController],
  providers: [
    DesktopOnlyGuard,
    {
      provide: MCP_REGISTRY_COMMAND_RUNNER,
      useFactory:
        (processes: ProcessRegistry): KeychainCommandRunner =>
        (command) =>
          runManagedCommand({ ...command, processes }),
      inject: [ProcessRegistry],
    },
    McpRegistryEventBus,
    {
      provide: McpServerStoreService,
      useFactory: (events: McpRegistryEventBus) =>
        new McpServerStoreService({}, events),
      inject: [McpRegistryEventBus],
    },
    McpSecretsService,
    McpDiscoveryService,
    McpServerProcesses,
    McpClientPool,
    McpOAuthService,
    {
      provide: McpServerListsStore,
      useFactory: () => new McpServerListsStore(),
    },
    McpCliHeldService,
    McpServerRuntime,
    McpRegistryService,
    McpGatewayService,
    McpAgentToolsService,
    SaveMcpServerCard,
    DeleteMcpServerCard,
    SwitchMcpServerCard,
    MoveMcpServersCard,
  ],
  exports: [
    McpRegistryEventBus,
    McpGatewayService,
    McpServerProcesses,
    // For `v1/mcp`'s `read_mcp_servers` and `check_mcp_server`.
    McpAgentToolsService,
  ],
})
export class McpRegistryModule {}
