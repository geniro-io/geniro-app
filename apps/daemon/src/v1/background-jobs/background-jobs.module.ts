import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { BackgroundJobsController } from './controllers/background-jobs.controller';
import { BackgroundStandInDao } from './dao/background-stand-in.dao';
import { BackgroundAccountsService } from './services/background-accounts.service';
import { BackgroundJobsRegistry } from './services/background-jobs.registry';
import { BackgroundStandInsService } from './services/background-stand-ins.service';

/**
 * Background jobs (`v1/background-jobs`): one list of the work geniro does on
 * the user's behalf off any thread's turn, the accounts that hold it, and the
 * ones the user put in their place. Each kind's module imports this one and
 * registers its source, and the notifications gateway observes the registry
 * for `background_jobs_changed`. `AgentsModule` comes in for what is known of
 * an account; it never imports this module.
 */
@Module({
  imports: [AgentsModule],
  controllers: [BackgroundJobsController],
  providers: [
    BackgroundStandInDao,
    BackgroundAccountsService,
    BackgroundStandInsService,
    BackgroundJobsRegistry,
  ],
  exports: [
    BackgroundAccountsService,
    BackgroundStandInsService,
    BackgroundJobsRegistry,
  ],
})
export class BackgroundJobsModule {}
