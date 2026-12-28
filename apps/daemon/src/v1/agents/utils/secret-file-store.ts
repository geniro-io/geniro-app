import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { BadRequestException, InternalException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import {
  type KeychainCommandRunner,
  KeychainStore,
  type KeychainStoreOptions,
  type SecretStore,
} from './keychain-store';

/** Every secret of this Geniro on a machine with no Keychain, 0600 in its data folder. */
export const SECRETS_FILE_NAME = 'secrets.json';

type SecretsByService = Record<string, Record<string, string>>;

/**
 * One kind of secret in a 0600 file, for a server: Linux has no Keychain that
 * works without a signed-in desktop. Held to what {@link KeychainStore} is held
 * to: a value is registered with the debug log's redaction before anything can
 * log it, a file that cannot be read is a failure, never "no such secret", and
 * no error names a value. Reads and writes are synchronous, so two services
 * writing the one file never lose each other's change.
 */
export class SecretFileStore implements SecretStore {
  constructor(
    private readonly path: string,
    private readonly options: KeychainStoreOptions,
  ) {}

  async write(account: string, value: string): Promise<void> {
    this.assertAccount(account);
    if (!this.options.value.test(value)) {
      throw new InternalException(
        `${this.options.code}_INVALID`,
        `not a ${this.options.what}`,
      );
    }
    registerSecret(value, this.options.what);
    const all = this.readAll('saved to');
    this.replace({
      ...all,
      [this.options.service]: {
        ...all[this.options.service],
        [account]: value,
      },
    });
  }

  async read(account: string): Promise<string | null> {
    this.assertAccount(account);
    const items = this.readAll('read from')[this.options.service] ?? {};
    const value = Object.hasOwn(items, account) ? items[account] : undefined;
    if (value === undefined) {
      return null;
    }
    if (!this.options.value.test(value)) {
      throw this.failed('read from');
    }
    registerSecret(value, this.options.what);
    return value;
  }

  async delete(account: string): Promise<void> {
    this.assertAccount(account);
    const all = this.readAll('removed from');
    const { [account]: removed, ...kept } = all[this.options.service] ?? {};
    if (removed !== undefined) {
      this.replace({ ...all, [this.options.service]: kept });
    }
  }

  private readAll(verb: string): SecretsByService {
    try {
      if (!this.closeToOthers()) {
        return {};
      }
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'));
      if (isSecretsByService(parsed)) {
        return parsed;
      }
    } catch {
      // Falls through to the one refusal, which never quotes the file.
    }
    throw this.failed(verb);
  }

  /** False when there is no file. A profile restored from a copy may have left it open to others. */
  private closeToOthers(): boolean {
    const stat = lstatSync(this.path, { throwIfNoEntry: false });
    if (stat === undefined) {
      return false;
    }
    if (!stat.isFile() || stat.uid !== process.getuid?.()) {
      throw new Error('not a file of this user');
    }
    if ((stat.mode & 0o077) !== 0) {
      chmodSync(this.path, 0o600);
    }
    return true;
  }

  /** Through a file no one had before: `mode` counts only where a file is made. */
  private replace(all: SecretsByService): void {
    const folder = dirname(this.path);
    const next = `${this.path}.${randomUUID()}.tmp`;
    try {
      mkdirSync(folder, { recursive: true });
      this.dropInterrupted(folder);
      writeFileSync(next, JSON.stringify(all), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      });
      renameSync(next, this.path);
    } catch {
      rmSync(next, { force: true });
      throw this.failed('saved to');
    }
  }

  /** What a write cut off by a crash left holds every secret too. */
  private dropInterrupted(folder: string): void {
    const own = `${basename(this.path)}.`;
    for (const name of readdirSync(folder)) {
      if (name.startsWith(own) && name.endsWith('tmp')) {
        rmSync(join(folder, name), { force: true });
      }
    }
  }

  private assertAccount(account: string): void {
    if (!this.options.account.test(account)) {
      throw new InternalException(
        `${this.options.code}_INVALID`,
        `not a ${this.options.accountName}`,
      );
    }
  }

  private failed(verb: string): BadRequestException {
    return new BadRequestException(
      `${this.options.code}_FAILED`,
      `the ${this.options.what} could not be ${verb} ${SECRETS_FILE_NAME} in Geniro's data folder`,
    );
  }
}

function isSecretsByService(value: unknown): value is SecretsByService {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (items) =>
        isRecord(items) &&
        Object.values(items).every((item) => typeof item === 'string'),
    )
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Where secrets are kept on this machine: a command that drives the Keychain, or a file. */
export type SecretsPlace = KeychainCommandRunner | { secretsFile: string };

export function openSecretStore(
  place: SecretsPlace,
  options: KeychainStoreOptions,
): SecretStore {
  return 'secretsFile' in place
    ? new SecretFileStore(place.secretsFile, options)
    : new KeychainStore(place, options);
}
