import { Inject, Injectable } from '@nestjs/common';

import {
  type KeychainCommandRunner,
  KeychainStore,
} from '../../agents/utils/keychain-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  SLACK_COMMAND_RUNNER,
  SLACK_KEYCHAIN_SERVICE,
  type SlackTokens,
} from '../slack.types';

/** The two tokens of a connection, in one Keychain item named by its id. */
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

  async read(id: string): Promise<SlackTokens | null> {
    const stored = await this.store.read(id);
    if (stored === null) {
      return null;
    }
    const tokens = JSON.parse(
      Buffer.from(stored, 'base64').toString('utf8'),
    ) as SlackTokens;
    registerTokens(tokens);
    return tokens;
  }

  async write(id: string, tokens: SlackTokens): Promise<void> {
    await this.store.write(
      id,
      Buffer.from(JSON.stringify(tokens), 'utf8').toString('base64'),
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
