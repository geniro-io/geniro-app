import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { environment } from '../../environments';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import { runManagedCommand } from '../agents/utils/managed-command';
import { secretsPlaceOf } from '../agents/utils/secrets-place';
import { AuthModule } from '../auth/auth.module';
import { MachinesModule } from '../machines/machines.module';
import { vendorProgram } from '../machines/utils/stand-vendors';
import { ghRunner, GithubMachineLogin } from './adapters/github-login';
import { MachineIntakeController } from './controllers/machine-intake.controller';
import { MachineSetupController } from './controllers/machine-setup.controller';
import { MachineClock } from './services/machine-clock.service';
import { GITHUB_LOGIN, MachineLogins } from './services/machine-logins.service';
import {
  MachineSetup,
  PAGE_OPENER,
  type PageOpener,
} from './services/machine-setup.service';

const OPEN_TIMEOUT_MS = 15_000;

/** Gets a machine of the user's ready for their chats, and the side of that machine which takes the sign-ins. */
@Module({
  imports: [MachinesModule, AgentsModule, AuthModule],
  controllers: [MachineSetupController, MachineIntakeController],
  providers: [
    DesktopOnlyGuard,
    MachineClock,
    MachineLogins,
    MachineSetup,
    {
      provide: GITHUB_LOGIN,
      inject: [ProcessRegistry],
      useFactory: (processes: ProcessRegistry) => {
        const gh = vendorProgram('gh', 'gh');
        return new GithubMachineLogin(
          {
            place: secretsPlaceOf(processes),
            windowless: environment.windowless,
          },
          gh === null ? null : ghRunner(gh, processes),
        );
      },
    },
    {
      provide: PAGE_OPENER,
      inject: [ProcessRegistry],
      useFactory:
        (processes: ProcessRegistry): PageOpener =>
        async (url) => {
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
