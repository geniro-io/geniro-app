import { Module } from '@nestjs/common';

import { environment } from '../../environments';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import type { KeychainCommandRunner } from '../agents/utils/keychain-store';
import { runManagedCommand } from '../agents/utils/managed-command';
import { TriggersModule } from '../triggers/triggers.module';
import { SlackController } from './controllers/slack.controller';
import { SlackConnectionDao } from './dao/slack-connection.dao';
import { SlackApiClient } from './services/slack-api.client';
import { SlackConnectionService } from './services/slack-connection.service';
import { SlackSecretsService } from './services/slack-secrets.service';
import { SLACK_API_URL, SLACK_COMMAND_RUNNER } from './slack.types';

/**
 * Slack as a source of triggers: the user's own Slack app, connected to from
 * this Mac over Socket Mode, with no server of Geniro's between them.
 */
@Module({
  imports: [AgentsModule, TriggersModule],
  controllers: [SlackController],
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
    SlackConnectionDao,
    SlackSecretsService,
    SlackApiClient,
    SlackConnectionService,
  ],
})
export class SlackModule {}
