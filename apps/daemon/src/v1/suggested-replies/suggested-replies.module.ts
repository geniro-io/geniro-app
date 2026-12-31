import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { BackgroundJobsModule } from '../background-jobs/background-jobs.module';
import { UsageEventDao } from '../stats/dao/usage-event.dao';
import { TeamsModule } from '../teams/teams.module';
import { SuggestedRepliesController } from './controllers/suggested-replies.controller';
import { SuggestedRepliesConfigController } from './controllers/suggested-replies-config.controller';
import { ThreadSuggestedReplyController } from './controllers/thread-suggested-reply.controller';
import { SuggestedReplyDayDao } from './dao/suggested-reply-day.dao';
import { SuggestedRepliesService } from './services/suggested-replies.service';
import { SuggestedRepliesConfigService } from './services/suggested-replies-config.service';
import { SuggestedReplyThreadService } from './services/suggested-reply-thread.service';
import { SuggestedReplyWriterService } from './services/suggested-reply-writer.service';

/**
 * Suggested replies (`v1/suggested-replies`): a likely next message for the
 * thread on screen, written by the model the settings name. It observes
 * threads and writes nothing into them. The usage ledger's DAO is provided
 * here, which `StatsModule` does not export.
 */
@Module({
  imports: [AgentsModule, BackgroundJobsModule, TeamsModule],
  controllers: [
    ThreadSuggestedReplyController,
    SuggestedRepliesController,
    SuggestedRepliesConfigController,
  ],
  providers: [
    DesktopOnlyGuard,
    SuggestedReplyDayDao,
    UsageEventDao,
    SuggestedRepliesConfigService,
    SuggestedReplyThreadService,
    SuggestedReplyWriterService,
    SuggestedRepliesService,
  ],
  exports: [SuggestedRepliesConfigService, SuggestedReplyWriterService],
})
export class SuggestedRepliesModule {}
