import { randomBytes, randomUUID } from 'node:crypto';

import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import type { SecretStore } from '../../agents/utils/keychain-store';
import {
  openSecretStore,
  type SecretsPlace,
} from '../../agents/utils/secret-file-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  type HeldKey,
  type KeyAgentStarter,
  MACHINE_KEY_AGENTS,
  MACHINE_KEY_ID,
  MACHINE_KEY_SECRET,
  MACHINE_SECRETS_PLACE,
  type MachineKey,
  type MachineKeyAgent,
  type MachineKeyLoad,
} from '../machine-keys.types';
import { opensshPrivateKey, publicKeyOf } from '../utils/openssh-key';

const WHAT = 'machine key';

/**
 * The SSH keys Geniro makes, one for each machine it was given a connection
 * line of. A key is kept in the Keychain and leaves it only into an ssh-agent
 * this daemon starts for one connection: never one a caller names, a file, a
 * command line or an answer.
 */
@Injectable()
export class MachineKeys implements OnModuleDestroy {
  private readonly store: SecretStore;
  private readonly agents = new Map<string, HeldKey>();

  constructor(
    @Inject(MACHINE_SECRETS_PLACE) place: SecretsPlace,
    @Inject(MACHINE_KEY_AGENTS) private readonly start: KeyAgentStarter,
  ) {
    this.store = openSecretStore(place, {
      service: 'geniro.machine',
      what: WHAT,
      code: 'MACHINE_KEYCHAIN',
      accountName: 'machine key id',
      account: MACHINE_KEY_ID,
      value: MACHINE_KEY_SECRET,
    });
  }

  async create(): Promise<MachineKey> {
    const seed = randomBytes(32);
    const key = publicKeyOf(seed);
    await this.store.write(key.id, seed.toString('base64url'));
    return key;
  }

  onModuleDestroy(): void {
    for (const id of this.agents.keys()) {
      this.end(id);
    }
  }

  async load({ key }: MachineKeyLoad): Promise<MachineKeyAgent> {
    const secret = 'once' in key ? key.once : await this.store.read(key.id);
    if (secret === null) {
      throw new NotFoundException(
        'MACHINE_KEY_MISSING',
        'The key of this machine is not in the Keychain any more.',
      );
    }
    registerSecret(secret, WHAT);
    const seed = Buffer.from(secret, 'base64url');
    const held = await this.start(opensshPrivateKey(seed));
    if (held === null) {
      throw new BadRequestException(
        'MACHINE_KEY_NOT_LOADED',
        'ssh-agent did not take the key.',
      );
    }
    const id = randomUUID();
    this.agents.set(id, held);
    return { id, socket: held.socket };
  }

  /** The connection is made, or was given up: one that ended already is a success. */
  end(id: string): void {
    this.agents.get(id)?.end();
    this.agents.delete(id);
  }

  /** Idempotent: a key already gone is a success. */
  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}
