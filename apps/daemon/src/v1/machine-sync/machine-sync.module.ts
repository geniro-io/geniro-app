import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../auth/main-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MachinesModule } from '../machines/machines.module';
import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { MemoryModule } from '../memory/memory.module';
import { ProjectsModule } from '../projects/projects.module';
import { SharesModule } from '../shares/shares.module';
import { SuggestedRepliesModule } from '../suggested-replies/suggested-replies.module';
import { MachineSyncController } from './controllers/machine-sync.controller';
import { AccountRulesPart } from './parts/account-rules.part';
import { AppSettingsPart } from './parts/app-settings.part';
import { CliFilesPart } from './parts/cli-files.part';
import { KnowledgePart } from './parts/knowledge.part';
import { McpServersPart } from './parts/mcp-servers.part';
import { MemoryPart } from './parts/memory.part';
import { HomeStores } from './services/home-stores.service';
import { MachineSync, SYNCED_PARTS } from './services/machine-sync.service';
import { SettledReturns } from './services/settled-returns.service';
import { SyncIntake } from './services/sync-intake.service';

const PARTS = [
  // First: no chat of a Mac starts before its choice of a GitHub account is known.
  AccountRulesPart,
  MemoryPart,
  KnowledgePart,
  CliFilesPart,
  AppSettingsPart,
  McpServersPart,
];

/** What the user keeps on this Mac, in step with the machines its chats run on, and that machine's side of it. */
@Module({
  imports: [
    MachinesModule,
    AgentsModule,
    AppSettingsModule,
    MemoryModule,
    KnowledgeModule,
    McpRegistryModule,
    ProjectsModule,
    SharesModule,
    SuggestedRepliesModule,
  ],
  controllers: [MachineSyncController],
  providers: [
    DesktopOnlyGuard,
    MainOnlyGuard,
    HomeStores,
    SettledReturns,
    ...PARTS,
    {
      provide: SYNCED_PARTS,
      inject: PARTS,
      useFactory: (...parts: unknown[]) => parts,
    },
    MachineSync,
    SyncIntake,
  ],
  exports: [HomeStores, MachineSync],
})
export class MachineSyncModule {}
