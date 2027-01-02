import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { environment } from '../../environments';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import { runManagedCommand } from '../agents/utils/managed-command';
import { ProjectsModule } from '../projects/projects.module';
import {
  CODE_COMMAND_RUNNER,
  type CodeCommandRunner,
} from './code-accounts.types';
import { CodeAccountsController } from './controllers/code-accounts.controller';
import { CodeAccountsService } from './services/code-accounts.service';
import { CodeSignInService } from './services/code-sign-in.service';
import { CodeToolsService } from './services/code-tools.service';
import { GithubAccountService } from './services/github-account.service';
import { GLAB_RELEASE, ServerGlab } from './services/server-glab.service';
import { glabRelease } from './utils/glab-release';

/** The user's GitHub and GitLab logins (`v1/code-accounts`), held by `gh` and `glab` and never by geniro. */
@Module({
  imports: [AgentsModule, ProjectsModule],
  controllers: [CodeAccountsController],
  providers: [
    DesktopOnlyGuard,
    {
      provide: CODE_COMMAND_RUNNER,
      useFactory:
        (processes: ProcessRegistry): CodeCommandRunner =>
        (command) =>
          runManagedCommand({ ...command, processes }),
      inject: [ProcessRegistry],
    },
    CodeToolsService,
    {
      provide: GLAB_RELEASE,
      useFactory: () =>
        environment.standMode
          ? null
          : glabRelease(process.platform, process.arch),
    },
    ServerGlab,
    CodeAccountsService,
    CodeSignInService,
    GithubAccountService,
  ],
  exports: [
    GithubAccountService,
    CodeSignInService,
    CodeToolsService,
    ServerGlab,
  ],
})
export class CodeAccountsModule {}
