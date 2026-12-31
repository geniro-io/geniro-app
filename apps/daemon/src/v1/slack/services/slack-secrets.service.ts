import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import {
  type KeychainCommandRunner,
  KeychainStore,
} from '../../agents/utils/keychain-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  SLACK_COMMAND_RUNNER,
  SLACK_KEYCHAIN_SERVICE,
  type SlackCompanyKey,
  SlackCompanyKeySchema,
  type SlackCredentials,
  SlackCredentialsSchema,
  type SlackTokens,
} from '../slack.types';

/**
 * The two tokens of a connection and whose they are, in one Keychain item named
 * by its id, and while there is one, a company app's key in another.
 */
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
    const kept = await this.kept(id, SlackCredentialsSchema);
    if (kept !== null) {
      registerTokens(kept);
    }
    return kept;
  }

  write(id: string, credentials: SlackCredentials): Promise<void> {
    return this.keep(id, credentials);
  }

  /** The key of a company app, in the item named by the bot it is kept for. */
  async readKey(botId: string): Promise<SlackCompanyKey | null> {
    const kept = await this.kept(botId, SlackCompanyKeySchema);
    if (kept !== null) {
      registerCompanyKey(kept);
    }
    return kept;
  }

  writeKey(botId: string, key: SlackCompanyKey): Promise<void> {
    return this.keep(botId, key);
  }

  private async kept<T>(id: string, schema: z.ZodType<T>): Promise<T | null> {
    const stored = await this.store.read(id);
    return stored === null
      ? null
      : (schema.safeParse(
          asRecord(
            parseJsonColumn(Buffer.from(stored, 'base64').toString('utf8')),
          ),
        ).data ?? null);
  }

  private async keep(id: string, value: object): Promise<void> {
    await this.store.write(
      id,
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64'),
    );
  }

  /** Idempotent: an item already gone is a success. */
  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}

export function registerCompanyKey({ access, refresh }: SlackCompanyKey): void {
  registerSecret(access, 'Slack company app key');
  registerSecret(refresh, 'Slack company app refresh token');
}

export function registerTokens({ appToken, botToken }: SlackTokens): void {
  registerSecret(appToken, 'Slack app token');
  registerSecret(botToken, 'Slack bot token');
}
