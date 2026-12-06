import { Inject, Injectable } from '@nestjs/common';

import { KeychainStore } from '../../agents/utils/keychain-store';
import { SHARE_COMMAND_RUNNER, type ShareCommandRunner } from '../shares.types';

/**
 * Share keys in the macOS Keychain — the only place a key is kept on the Mac.
 * Service `geniro.share`, the account is the share id.
 */
@Injectable()
export class ShareKeychain {
  private readonly store: KeychainStore;

  constructor(@Inject(SHARE_COMMAND_RUNNER) run: ShareCommandRunner) {
    this.store = new KeychainStore(run, {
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
