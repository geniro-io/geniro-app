import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { AppSettingsController } from './controllers/app-settings.controller';
import { AppSettingsChangeService } from './services/app-settings-change.service';
import { AppSettingsSnapshotService } from './services/app-settings-snapshot.service';

/** The app's settings as the agents see them, and the write behind a settings card. */
@Module({
  imports: [AgentsModule],
  controllers: [AppSettingsController],
  providers: [AppSettingsSnapshotService, AppSettingsChangeService],
  exports: [AppSettingsSnapshotService],
})
export class AppSettingsModule {}
