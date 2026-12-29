import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { TeamsModule } from '../teams/teams.module';
import { PullRequestFollowsController } from './controllers/pull-request-follows.controller';
import { RunPullRequestFixController } from './controllers/run-pull-request-fix.controller';
import { MergeAskService } from './services/merge-ask.service';
import { PullRequestFollowService } from './services/pull-request-follow.service';

/**
 * Follows the pull requests the threads opened. It sits above Agents and Teams
 * and imports them one way; what a turn takes from it is
 * `PullRequestNewsService`, which lives in Agents.
 */
@Module({
  imports: [AgentsModule, TeamsModule],
  controllers: [PullRequestFollowsController, RunPullRequestFixController],
  providers: [DesktopOnlyGuard, MergeAskService, PullRequestFollowService],
  exports: [PullRequestFollowService],
})
export class PullRequestsModule {}
