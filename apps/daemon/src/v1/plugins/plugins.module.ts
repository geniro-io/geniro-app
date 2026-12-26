import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { BrowserModule } from '../browser/browser.module';
import { ProjectsModule } from '../projects/projects.module';
import { PluginPagesController } from './controllers/plugin-pages.controller';
import { PluginsController } from './controllers/plugins.controller';
import { PluginEventBus } from './services/plugin-events.bus';
import { PluginPagesService } from './services/plugin-pages.service';
import { PluginPreviewsService } from './services/plugin-previews.service';
import { PluginProposalService } from './services/plugin-proposal.service';
import { PluginProposalFilesService } from './services/plugin-proposal-files.service';
import { DeletePluginCard } from './services/plugin-resource-cards';
import { PluginRunnerService } from './services/plugin-runner.service';
import { PluginStoreService } from './services/plugin-store.service';
import { PluginsService } from './services/plugins.service';

/**
 * User-made plugins (`v1/plugins`): folders in `<userData>/plugins/`, their
 * approved copies, the pages framed from them, and the runner that runs an
 * approved command in a thread's folder or a project's. It imports `AgentsModule` and `ProjectsModule`; nothing
 * in `v1/agents` imports it back — an approved card writes through
 * `PluginProposalBroker`, which this module supplies the writer of.
 */
@Module({
  imports: [AgentsModule, BrowserModule, ProjectsModule],
  controllers: [PluginsController, PluginPagesController],
  providers: [
    PluginEventBus,
    {
      provide: PluginStoreService,
      useFactory: (events: PluginEventBus) =>
        new PluginStoreService({}, events),
      inject: [PluginEventBus],
    },
    PluginPagesService,
    PluginRunnerService,
    PluginsService,
    PluginProposalFilesService,
    PluginProposalService,
    PluginPreviewsService,
    DeletePluginCard,
  ],
  exports: [
    PluginStoreService,
    PluginEventBus,
    PluginRunnerService,
    PluginProposalService,
  ],
})
export class PluginsModule {}
