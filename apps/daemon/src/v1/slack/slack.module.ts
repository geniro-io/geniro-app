import { join } from 'node:path';

import { Module } from '@nestjs/common';

import { environment } from '../../environments';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import type { KeychainCommandRunner } from '../agents/utils/keychain-store';
import { runManagedCommand } from '../agents/utils/managed-command';
import { TriggersModule } from '../triggers/triggers.module';
import { SlackController } from './controllers/slack.controller';
import { SlackCompanyController } from './controllers/slack-company.controller';
import { SlackSignInController } from './controllers/slack-sign-in.controller';
import { SlackCompanyDao } from './dao/slack-company.dao';
import { SlackConnectionDao } from './dao/slack-connection.dao';
import { SlackApiClient } from './services/slack-api.client';
import { SlackCliService } from './services/slack-cli.service';
import { SlackCompanyService } from './services/slack-company.service';
import { SlackConnectionService } from './services/slack-connection.service';
import { SlackSecretsService } from './services/slack-secrets.service';
import { SlackSetupService } from './services/slack-setup.service';
import { SlackStatusService } from './services/slack-status.service';
import {
  SLACK_API_URL,
  SLACK_CLI_FOLDER,
  SLACK_CLI_SOURCE,
  SLACK_COMMAND_RUNNER,
} from './slack.types';
import {
  slackCliRelease,
  type SlackCliSource,
} from './utils/slack-cli-release';

const SLACK_API = 'https://slack.com/api';

/** Slack's own tool reaches the real Slack alone, so a stand that talks to a stand-in has none unless it names one. */
function toolSource(): SlackCliSource {
  if (environment.slackCliProgram !== null) {
    return { program: environment.slackCliProgram };
  }
  return environment.slackApiUrl === SLACK_API
    ? slackCliRelease(process.arch)
    : null;
}

/**
 * Slack as a source of triggers: the user's own Slack app, connected to from
 * this Mac over Socket Mode, with no server of Geniro's between them.
 */
@Module({
  imports: [AgentsModule, TriggersModule],
  controllers: [SlackController, SlackCompanyController, SlackSignInController],
  providers: [
    {
      provide: SLACK_COMMAND_RUNNER,
      useFactory:
        (processes: ProcessRegistry): KeychainCommandRunner =>
        (command) =>
          runManagedCommand({ ...command, processes }),
      inject: [ProcessRegistry],
    },
    { provide: SLACK_API_URL, useValue: environment.slackApiUrl },
    {
      provide: SLACK_CLI_SOURCE,
      useValue: toolSource(),
    },
    {
      provide: SLACK_CLI_FOLDER,
      useValue: join(environment.userDataDir, 'slack-cli'),
    },
    SlackConnectionDao,
    SlackCompanyDao,
    SlackSecretsService,
    SlackApiClient,
    SlackConnectionService,
    SlackCliService,
    SlackSetupService,
    SlackCompanyService,
    SlackStatusService,
  ],
})
export class SlackModule {}
