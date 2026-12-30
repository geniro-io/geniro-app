import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../auth/main-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MachinesModule } from '../machines/machines.module';
import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { MemoryModule } from '../memory/memory.module';
import { ProjectsModule } from '../projects/projects.module';
import { MachineSyncController } from './controllers/machine-sync.controller';
import { CliFilesPart } from './parts/cli-files.part';
import { KnowledgePart } from './parts/knowledge.part';
import { McpServersPart } from './parts/mcp-servers.part';
import { MemoryPart } from './parts/memory.part';
import { HomeStores } from './services/home-stores.service';
import { MachineSync, SYNCED_PARTS } from './services/machine-sync.service';
import { SettledReturns } from './services/settled-returns.service';
import { SyncIntake } from './services/sync-intake.service';

const PARTS = [MemoryPart, KnowledgePart, CliFilesPart, McpServersPart];

/** What the user keeps on this Mac, in step with the machines its chats run on, and that machine's side of it. */
@Module({
  imports: [
    MachinesModule,
    AgentsModule,
    MemoryModule,
    KnowledgeModule,
    McpRegistryModule,
    ProjectsModule,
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
