import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { LibraryPlacesService } from '../agent-library/services/library-places.service';
import { AgentsModule } from '../agents/agents.module';
import { CommitAttributionService } from '../agents/services/commit-attribution.service';
import { ResourceCardService } from '../agents/services/resource-card.service';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { KnowledgeService } from '../knowledge/services/knowledge.service';
import { ProjectsModule } from '../projects/projects.module';
import { AppSettingsController } from './controllers/app-settings.controller';
import { AppSettingsChangeService } from './services/app-settings-change.service';
import { AppSettingsSnapshotService } from './services/app-settings-snapshot.service';

/** The app's settings as the agents see them, the write behind a settings card, and the user's instructions a knowledge move's preview reads. */
@Module({
  imports: [AgentLibraryModule, AgentsModule, ProjectsModule, KnowledgeModule],
  controllers: [AppSettingsController],
  providers: [AppSettingsSnapshotService, AppSettingsChangeService],
  exports: [AppSettingsSnapshotService],
})
export class AppSettingsModule implements OnModuleInit {
  constructor(
    private readonly resources: ResourceCardService,
    private readonly snapshots: AppSettingsSnapshotService,
    private readonly commitAttribution: CommitAttributionService,
    private readonly knowledge: KnowledgeService,
    private readonly places: LibraryPlacesService,
  ) {}

  /** Every resource card names a CLI profile the user's way, from the copy the app pushed. */
  onModuleInit(): void {
    this.places.addSource(async ({ kind, id }) =>
      (this.snapshots.read()?.settings.runConfigs ?? [])
        .filter((config) => config.target === `${kind}:${id}`)
        .map((config) => ({
          kind: 'run-config',
          id: config.id,
          name: config.name,
          projectId: config.projectId ?? null,
        })),
    );
    this.resources.useConfigProfiles(() =>
      (this.snapshots.read()?.settings.configProfiles ?? []).map((profile) => ({
        name: profile.name,
        configDir: profile.dir,
        agentKind: profile.agent,
      })),
    );
    this.commitAttribution.useAppSettings(
      () => this.snapshots.read()?.settings.commitAttribution ?? null,
    );
    this.knowledge.useInstructionTexts(
      () => this.snapshots.read()?.settings.customInstructions ?? null,
    );
  }
}
