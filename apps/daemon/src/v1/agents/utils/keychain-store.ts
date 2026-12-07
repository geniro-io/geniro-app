import { BadRequestException, InternalException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import type { ManagedCommandResult } from './managed-command';

const SECURITY = '/usr/bin/security';
const KEYCHAIN_TIMEOUT_MS = 10_000;
/** `security`'s exit status for "no such item". */
const ITEM_NOT_FOUND = 44;

export type KeychainCommandRunner = (command: {
  label: string;
  command: string;
  args: string[];
  stdin?: string;
  timeoutMs: number;
}) => Promise<ManagedCommandResult>;

export interface KeychainStoreOptions {
  /** The Keychain service every item of this kind is filed under. */
  service: string;
  /** What one value is, in messages and the debug log's redaction label: `share key`. */
  what: string;
  /** Prefix of the error codes: `SHARE_KEYCHAIN` → `SHARE_KEYCHAIN_FAILED`. */
  code: string;
  /** What an account is, in the refusal of a malformed one: `share id`. */
  accountName: string;
  account: RegExp;
  value: RegExp;
}

/**
 * One kind of generic password in the macOS Keychain.
 *
 * A write goes through `security -i` with the command on STDIN: `-w <value>`
 * on the argv would put the value in the process table for anyone to read with
 * `ps`. The account and the value are written into that command line, so both
 * must match a pattern that is inert there. Every value read or written is
 * registered with the debug log's redaction before anything can log it.
 */
export class KeychainStore {
  constructor(
    private readonly run: KeychainCommandRunner,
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
    const result = await this.run({
      label: `keychain:${this.options.service}`,
      command: SECURITY,
      args: ['-i'],
      stdin: `add-generic-password -U -s ${this.options.service} -a ${account} -w ${value}\n`,
      timeoutMs: KEYCHAIN_TIMEOUT_MS,
    });
    // `-i` keeps going after a failed line, so its exit status is not the
    // verdict: reading the item back is.
    if (result.code !== 0 || (await this.read(account)) !== value) {
      throw this.failed('saved to', result);
    }
  }

  /** The value, or null when the Keychain holds none for this account. */
  async read(account: string): Promise<string | null> {
    this.assertAccount(account);
    const result = await this.run({
      label: `keychain:${this.options.service}`,
      command: SECURITY,
      args: [
        'find-generic-password',
        '-s',
        this.options.service,
        '-a',
        account,
        '-w',
      ],
      timeoutMs: KEYCHAIN_TIMEOUT_MS,
    });
    if (result.code === ITEM_NOT_FOUND) {
      return null;
    }
    const value = result.stdout.trim();
    if (result.code !== 0 || !this.options.value.test(value)) {
      throw this.failed('read from', result);
    }
    registerSecret(value, this.options.what);
    return value;
  }

  /** Idempotent: an item already gone is a success. */
  async delete(account: string): Promise<void> {
    this.assertAccount(account);
    const result = await this.run({
      label: `keychain:${this.options.service}`,
      command: SECURITY,
      args: [
        'delete-generic-password',
        '-s',
        this.options.service,
        '-a',
        account,
      ],
      timeoutMs: KEYCHAIN_TIMEOUT_MS,
    });
    if (result.code !== 0 && result.code !== ITEM_NOT_FOUND) {
      throw this.failed('removed from', result);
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

  private failed(
    verb: string,
    result: ManagedCommandResult,
  ): BadRequestException {
    const reason =
      result.spawnError ??
      (result.timedOut ? 'timed out' : result.stderr.trim().split('\n')[0]);
    return new BadRequestException(
      `${this.options.code}_FAILED`,
      `the ${this.options.what} could not be ${verb} the Keychain${reason ? `: ${reason}` : ''}`,
    );
  }
}
