import { Inject, Injectable } from '@nestjs/common';

import type { SecretStore } from '../../agents/utils/keychain-store';
import {
  openSecretStore,
  type SecretsPlace,
} from '../../agents/utils/secret-file-store';
import { SHARE_SECRETS_PLACE } from '../shares.types';

/**
 * Share keys in the macOS Keychain — the only place a key is kept on the Mac;
 * on a server, in its 0600 secrets file.
 * Service `geniro.share`, the account is the share id.
 */
@Injectable()
export class ShareKeychain {
  private readonly store: SecretStore;

  constructor(@Inject(SHARE_SECRETS_PLACE) place: SecretsPlace) {
    this.store = openSecretStore(place, {
      service: 'geniro.share',
      what: 'share key',
      code: 'SHARE_KEYCHAIN',
      accountName: 'share id',
      account: /^[0-9a-f-]{36}$/,
      value: /^[A-Za-z0-9_-]{43}$/,
    });
  }

  write(shareId: string, key: string): Promise<void> {
    return this.store.write(shareId, key);
  }

  /** The key, or null when the Keychain holds none for this share. */
  read(shareId: string): Promise<string | null> {
    return this.store.read(shareId);
  }

  /** Idempotent: an item already gone is a success. */
  delete(shareId: string): Promise<void> {
    return this.store.delete(shareId);
  }
}
