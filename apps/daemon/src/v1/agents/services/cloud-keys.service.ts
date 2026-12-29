import { Inject, Injectable } from '@nestjs/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import type { SecretStore } from '../utils/keychain-store';
import { openSecretStore, type SecretsPlace } from '../utils/secret-file-store';

export const CLOUD_SECRETS_PLACE = Symbol('CLOUD_SECRETS_PLACE');

/** Cursor and Grok run their agents in one cloud, so its one key serves both. */
const ACCOUNT = 'cursor';

/**
 * The user's API key for the Cloud Agents API: the Keychain item
 * `geniro.cloud` on a Mac, the 0600 secrets file on a server.
 */
@Injectable()
export class CloudKeys {
  private readonly store: SecretStore;

  constructor(@Inject(CLOUD_SECRETS_PLACE) place: SecretsPlace) {
    this.store = openSecretStore(place, {
      service: 'geniro.cloud',
      what: 'cloud API key',
      code: 'CLOUD_KEYCHAIN',
      accountName: 'cloud',
      account: /^[a-z]+$/,
      // Kept encoded: a key may hold what the `security` prompt reads as syntax.
      value: /^[A-Za-z0-9_-]+$/,
    });
  }

  async read(): Promise<string | null> {
    const kept = await this.store.read(ACCOUNT);
    if (kept === null) {
      return null;
    }
    const key = Buffer.from(kept, 'base64url').toString('utf8');
    registerSecret(key, 'cloud API key');
    return key;
  }

  write(key: string): Promise<void> {
    registerSecret(key, 'cloud API key');
    return this.store.write(
      ACCOUNT,
      Buffer.from(key, 'utf8').toString('base64url'),
    );
  }

  /** Idempotent: a key already gone is a success. */
  remove(): Promise<void> {
    return this.store.delete(ACCOUNT);
  }
}
