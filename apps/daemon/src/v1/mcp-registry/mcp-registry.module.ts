import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import type { KeychainCommandRunner } from '../agents/utils/keychain-store';
import { runManagedCommand } from '../agents/utils/managed-command';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { ProjectsModule } from '../projects/projects.module';
import { McpRegistryController } from './controllers/mcp-registry.controller';
import { MCP_REGISTRY_COMMAND_RUNNER } from './mcp-registry.types';
import { McpDiscoveryService } from './services/mcp-discovery.service';
import { McpRegistryService } from './services/mcp-registry.service';
import { McpRegistryEventBus } from './services/mcp-registry-events.bus';
import { McpSecretsService } from './services/mcp-secrets.service';
import { McpServerStoreService } from './services/mcp-server-store.service';

/**
 * Geniro's own MCP server registry (`v1/mcp-registry`): server files in
 * `<userData>/mcp-servers/`, their secrets in the Keychain (`geniro.mcp`), and
 * the move of the servers the user's CLIs define into it. Nothing in
 * `v1/agents` imports it.
 */
@Module({
  imports: [AgentsModule, ProjectsModule, AppSettingsModule],
  controllers: [McpRegistryController],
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
    McpRegistryService,
  ],
  exports: [McpRegistryEventBus],
})
export class McpRegistryModule {}
