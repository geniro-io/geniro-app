import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { BrowserModule } from '../browser/browser.module';
import { CommandCenterModule } from '../command-center/command-center.module';
import { MachinesModule } from '../machines/machines.module';
import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { ProjectsModule } from '../projects/projects.module';
import { PluginDataController } from './controllers/plugin-data.controller';
import { PluginMessagesController } from './controllers/plugin-messages.controller';
import { PluginPagesController } from './controllers/plugin-pages.controller';
import { PluginsController } from './controllers/plugins.controller';
import { PluginInstallDao } from './dao/plugin-install.dao';
import { PluginMessageDao } from './dao/plugin-message.dao';
import { PluginPlaceDao } from './dao/plugin-place.dao';
import { PluginRecordDao } from './dao/plugin-record.dao';
import { PluginButtonRunService } from './services/plugin-button-run.service';
import { PluginEventBus } from './services/plugin-events.bus';
import { PluginInstallsService } from './services/plugin-installs.service';
import { PluginItemsService } from './services/plugin-items.service';
import { PluginMessagesService } from './services/plugin-messages.service';
import { PluginPagesService } from './services/plugin-pages.service';
import { PluginPreviewsService } from './services/plugin-previews.service';
import { PluginProposalService } from './services/plugin-proposal.service';
import { PluginProposalFilesService } from './services/plugin-proposal-files.service';
import { DeletePluginCard } from './services/plugin-resource-cards';
import { PluginRunnerService } from './services/plugin-runner.service';
import { PluginScheduleService } from './services/plugin-schedule.service';
import { PluginStepsService } from './services/plugin-steps.service';
import { PluginStoreService } from './services/plugin-store.service';
import { PluginsService } from './services/plugins.service';

/**
 * User-made plugins (`v1/plugins`): folders in `<userData>/plugins/`, their
 * approved copies, the pages framed from them, and the runner that runs an
 * approved command in a thread's folder or a project's, on a press or at the
 * plugin's own times. Its messages stand in the manager's chat, so it sits above
 * `CommandCenterModule`; nothing in `v1/agents` or there imports it back — an approved card writes through
 * `PluginProposalBroker`, which this module supplies the writer of.
 */
@Module({
  imports: [
    AgentsModule,
    BrowserModule,
    CommandCenterModule,
    MachinesModule,
    McpRegistryModule,
    ProjectsModule,
  ],
  controllers: [
    PluginsController,
    PluginPagesController,
    PluginMessagesController,
    PluginDataController,
  ],
  providers: [
    PluginEventBus,
    {
      provide: PluginStoreService,
      useFactory: (events: PluginEventBus) =>
        new PluginStoreService({}, events),
      inject: [PluginEventBus],
    },
    PluginInstallDao,
    PluginMessageDao,
    PluginPlaceDao,
    PluginRecordDao,
    PluginInstallsService,
    PluginMessagesService,
    PluginStepsService,
    PluginButtonRunService,
    PluginPagesService,
    PluginRunnerService,
    PluginItemsService,
    PluginScheduleService,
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
    PluginItemsService,
  ],
})
export class PluginsModule {}
