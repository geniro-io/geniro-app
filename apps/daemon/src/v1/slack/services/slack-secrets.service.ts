import { Inject, Injectable } from '@nestjs/common';

import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import {
  type KeychainCommandRunner,
  KeychainStore,
} from '../../agents/utils/keychain-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  SLACK_COMMAND_RUNNER,
  SLACK_KEYCHAIN_SERVICE,
  type SlackCredentials,
  SlackCredentialsSchema,
  type SlackTokens,
} from '../slack.types';

/** The two tokens of a connection and whose they are, in one Keychain item named by its id. */
@Injectable()
export class SlackSecretsService {
  private readonly store: KeychainStore;

  constructor(@Inject(SLACK_COMMAND_RUNNER) run: KeychainCommandRunner) {
    this.store = new KeychainStore(run, {
      service: SLACK_KEYCHAIN_SERVICE,
      what: 'Slack tokens',
      code: 'SLACK_KEYCHAIN',
      accountName: 'Slack connection id',
      account: /^[0-9a-f-]{36}$/,
      value: /^[A-Za-z0-9+/]{4,4096}={0,2}$/,
    });
  }

  /** Null when there is no item, or none this version can read. */
  async read(id: string): Promise<SlackCredentials | null> {
    const stored = await this.store.read(id);
    const kept =
      stored === null
        ? null
        : (SlackCredentialsSchema.safeParse(
            asRecord(
              parseJsonColumn(Buffer.from(stored, 'base64').toString('utf8')),
            ),
          ).data ?? null);
    if (kept !== null) {
      registerTokens(kept);
    }
    return kept;
  }

  async write(id: string, credentials: SlackCredentials): Promise<void> {
    await this.store.write(
      id,
      Buffer.from(JSON.stringify(credentials), 'utf8').toString('base64'),
    );
  }

  /** Idempotent: an item already gone is a success. */
  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}

export function registerTokens({ appToken, botToken }: SlackTokens): void {
  registerSecret(appToken, 'Slack app token');
  registerSecret(botToken, 'Slack bot token');
}
