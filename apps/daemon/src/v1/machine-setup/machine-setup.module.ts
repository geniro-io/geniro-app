import { join } from 'node:path';

import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../auth/main-only.guard';
import { environment } from '../../environments';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import { runManagedCommand } from '../agents/utils/managed-command';
import { secretsPlaceOf } from '../agents/utils/secrets-place';
import { AuthModule } from '../auth/auth.module';
import { CodeAccountsModule } from '../code-accounts/code-accounts.module';
import type { CodeToolName } from '../code-accounts/code-accounts.types';
import { CodeSignInService } from '../code-accounts/services/code-sign-in.service';
import { CodeToolsService } from '../code-accounts/services/code-tools.service';
import { GithubAccountService } from '../code-accounts/services/github-account.service';
import { ServerGlab } from '../code-accounts/services/server-glab.service';
import { MachineSyncModule } from '../machine-sync/machine-sync.module';
import type { MachineLogin } from '../machines/adapters/machine-login';
import { MachinesModule } from '../machines/machines.module';
import { vendorProgram } from '../machines/utils/stand-vendors';
import { GithubMachineLogin } from './adapters/github-login';
import { GitlabMachineLogin } from './adapters/gitlab-login';
import { ChatSignInsController } from './controllers/chat-sign-ins.controller';
import { MachineIntakeController } from './controllers/machine-intake.controller';
import { MachineSetupController } from './controllers/machine-setup.controller';
import { ChatSignIns } from './services/chat-sign-ins.service';
import { MachineClock } from './services/machine-clock.service';
import {
  CODE_HOST_LOGINS,
  MachineLogins,
} from './services/machine-logins.service';
import {
  MachineSetup,
  PAGE_OPENER,
  type PageOpener,
} from './services/machine-setup.service';
import { SeenSignIns } from './services/seen-sign-ins.service';
import { UnendedSignIns } from './services/unended-sign-ins.service';
import { type HostCliRunner, hostCliRunner } from './utils/host-cli';

const OPEN_TIMEOUT_MS = 15_000;
/** Sends the browser on to the sign-in page, whose address belongs on no command line (`browser-return.ts`). */
const OWN_PAGE = /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+\/start\/[0-9a-f]{32}$/;

/** Gets a machine of the user's ready for their chats, and the side of that machine which takes the sign-ins. */
@Module({
  imports: [
    MachinesModule,
    MachineSyncModule,
    AgentsModule,
    AuthModule,
    CodeAccountsModule,
  ],
  controllers: [
    MachineSetupController,
    ChatSignInsController,
    MachineIntakeController,
  ],
  providers: [
    DesktopOnlyGuard,
    MainOnlyGuard,
    MachineClock,
    MachineLogins,
    UnendedSignIns,
    SeenSignIns,
    MachineSetup,
    ChatSignIns,
    {
      provide: CODE_HOST_LOGINS,
      inject: [
        ProcessRegistry,
        GithubAccountService,
        CodeToolsService,
        ServerGlab,
        CodeSignInService,
      ],
      useFactory: (
        processes: ProcessRegistry,
        accounts: GithubAccountService,
        tools: CodeToolsService,
        serverGlab: ServerGlab,
        signIns: CodeSignInService,
      ): MachineLogin<unknown>[] => {
        const place = {
          place: secretsPlaceOf(processes),
          windowless: environment.windowless,
        };
        const runner = (name: CodeToolName): HostCliRunner | null =>
          vendorProgram(name, name) === null
            ? null
            : hostCliRunner(
                name,
                () => vendorProgram(name, tools.find(name) ?? name) ?? name,
                processes,
              );
        const gitlab = new GitlabMachineLogin(
          place,
          runner('glab'),
          serverGlab,
        );
        signIns.onGitlabSignedIn((server) => gitlab.signedInHere(server));
        return [
          new GithubMachineLogin(
            place,
            runner('gh'),
            () => accounts.defaultLogin(),
            join(environment.userDataDir, 'sign-in-for-servers'),
          ),
          gitlab,
        ];
      },
    },
    {
      provide: PAGE_OPENER,
      inject: [ProcessRegistry],
      useFactory:
        (processes: ProcessRegistry): PageOpener =>
        async (url) => {
          if (!OWN_PAGE.test(url)) {
            throw new Error('Only a page of Geniro itself is opened for this.');
          }
          const open = vendorProgram('open', '/usr/bin/open');
          const { code } =
            open === null
              ? { code: null }
              : await runManagedCommand({
                  label: 'machine-login:open',
                  command: open,
                  args: [url],
                  timeoutMs: OPEN_TIMEOUT_MS,
                  processes,
                });
          if (code !== 0) {
            throw new Error('The browser of this Mac did not open.');
          }
        },
    },
  ],
  exports: [MachineSetup],
})
export class MachineSetupModule {}
