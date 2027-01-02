import { BadRequestException, InternalException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import type { ManagedCommandResult } from './managed-command';

const SECURITY = '/usr/bin/security';
const KEYCHAIN_TIMEOUT_MS = 10_000;
/** How long reads are refused at once after one the Keychain never answered. */
const UNANSWERED_READ_PAUSE_MS = 60_000;
/** `security`'s exit status for "no such item". */
const ITEM_NOT_FOUND = 44;

export type KeychainCommandRunner = (command: {
  label: string;
  command: string;
  args: string[];
  stdin?: string;
  timeoutMs: number;
}) => Promise<ManagedCommandResult>;

/** One kind of secret, kept outside the database, settings and log. */
export interface SecretStore {
  write(account: string, value: string): Promise<void>;
  /** The value, or null when none is kept for this account. */
  read(account: string): Promise<string | null>;
  /** Idempotent: one already gone is a success. */
  delete(account: string): Promise<void>;
}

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
 * `security -i` reads its input 4095 bytes at a time and runs what is left of
 * a longer line as a command of its own, so one line carries at most this much
 * of a value.
 */
const PART_LENGTH = 3000;
const PARTS_HEAD = /^parts:([12]):([1-9]\d{0,2})$/;
const GENERATIONS = [1, 2] as const;
const MAX_PARTS = 999;

interface StoredParts {
  generation: number;
  count: number;
}

function partAccount(
  account: string,
  generation: number,
  part: number,
): string {
  return `${account}.${generation}.${part}`;
}

function partsOf(head: string): StoredParts {
  const match = PARTS_HEAD.exec(head);
  return {
    generation: Number(match?.[1] ?? 0),
    count: Number(match?.[2] ?? 0),
  };
}

/**
 * One kind of generic password in the macOS Keychain.
 *
 * A write goes through `security -i` with the command on STDIN: `-w <value>`
 * on the argv would put the value in the process table for anyone to read with
 * `ps`. The account and the value are written into that command line, so both
 * must match a pattern that is inert there. A value longer than one line is
 * kept as numbered parts, items `<account>.<generation>.<n>`, with
 * `parts:<generation>:<count>` in the account's own item. A write puts its
 * parts under the other generation and the account's own item last, so a write
 * cut short leaves the value it found. Every value read or written is registered with the debug
 * log's redaction before anything can log it.
 */
export class KeychainStore implements SecretStore {
  /** When the Keychain last left a read unanswered, or null since it answered. */
  private unansweredAt: number | null = null;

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
    const parts =
      value.length > PART_LENGTH
        ? (value.match(new RegExp(`.{1,${PART_LENGTH}}`, 'g')) ?? [])
        : [];
    for (const part of parts) {
      registerSecret(part, this.options.what);
    }
    const stored = await this.storedParts(account, 'saved to');
    const generation = stored.generation === 1 ? 2 : 1;
    const items: [string, string][] = [
      ...parts.map((part, index): [string, string] => [
        partAccount(account, generation, index + 1),
        part,
      ]),
      [
        account,
        parts.length > 0 ? `parts:${generation}:${parts.length}` : value,
      ],
    ];
    const result = await this.run({
      label: `keychain:${this.options.service}`,
      command: SECURITY,
      args: ['-i'],
      stdin: items
        .map(
          ([item, kept]) =>
            `add-generic-password -U -s ${this.options.service} -a ${item} -w ${kept}\n`,
        )
        .join(''),
      timeoutMs: KEYCHAIN_TIMEOUT_MS,
    });
    // `-i` keeps going after a failed line, so its exit status is not the
    // verdict: reading the item back is.
    if (result.code !== 0 || (await this.readNow(account)) !== value) {
      throw this.failed('saved to', result);
    }
    await this.removeParts(account, stored);
  }

  /**
   * The value, or null when the Keychain holds none for this account. For
   * {@link UNANSWERED_READ_PAUSE_MS} after a read that timed out it fails at
   * once, so a Keychain that has stopped answering costs one timeout and not
   * one per item.
   */
  async read(account: string): Promise<string | null> {
    this.assertAccount(account);
    if (
      this.unansweredAt !== null &&
      Date.now() - this.unansweredAt < UNANSWERED_READ_PAUSE_MS
    ) {
      throw this.failed('read from', {
        code: null,
        stdout: '',
        stderr: '',
        timedOut: true,
      });
    }
    return this.readNow(account);
  }

  private async readNow(account: string): Promise<string | null> {
    const head = await this.find(account);
    if (head.code === ITEM_NOT_FOUND) {
      return null;
    }
    const results = [head];
    let value = head.stdout.trim();
    const { generation, count } = partsOf(head.code === 0 ? value : '');
    if (count > 0) {
      for (let part = 1; part <= count; part++) {
        results.push(await this.find(partAccount(account, generation, part)));
      }
      value = results
        .slice(1)
        .map((result) => result.stdout.trim())
        .join('');
    }
    const refused = results.find((result) => result.code !== 0);
    if (refused !== undefined || !this.options.value.test(value)) {
      throw this.failed('read from', refused ?? head);
    }
    for (const result of results.slice(1)) {
      registerSecret(result.stdout.trim(), this.options.what);
    }
    registerSecret(value, this.options.what);
    return value;
  }

  /**
   * Idempotent: an item already gone is a success. Removes the parts of both
   * generations, so those a write cut short left behind go too.
   */
  async delete(account: string): Promise<void> {
    this.assertAccount(account);
    for (const generation of GENERATIONS) {
      for (let part = 1; part <= MAX_PARTS; part++) {
        if (!(await this.remove(partAccount(account, generation, part)))) {
          break;
        }
      }
    }
    await this.remove(account);
  }

  private async find(account: string): Promise<ManagedCommandResult> {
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
    this.unansweredAt = result.timedOut ? Date.now() : null;
    return result;
  }

  private async storedParts(
    account: string,
    verb: string,
  ): Promise<StoredParts> {
    const head = await this.find(account);
    if (head.code !== 0 && head.code !== ITEM_NOT_FOUND) {
      throw this.failed(verb, head);
    }
    return partsOf(head.code === 0 ? head.stdout.trim() : '');
  }

  private async removeParts(
    account: string,
    { generation, count }: StoredParts,
  ): Promise<void> {
    for (let part = 1; part <= count; part++) {
      await this.remove(partAccount(account, generation, part));
    }
  }

  /** Whether there was an item to remove. */
  private async remove(account: string): Promise<boolean> {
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
    return result.code === 0;
  }

  private assertAccount(account: string): void {
    if (!this.options.account.test(account)) {
      throw new InternalException(
        `${this.options.code}_INVALID`,
        `not a ${this.options.accountName}`,
      );
    }
  }

  /**
   * Never quotes `security`'s output: `-i` echoes the unrecognised rest of a
   * line, which is part of the value being written.
   */
  private failed(
    verb: string,
    result: ManagedCommandResult,
  ): BadRequestException {
    const reason =
      result.spawnError ??
      (result.timedOut
        ? 'timed out'
        : result.code !== null && result.code !== 0
          ? `security exited with code ${result.code}`
          : null);
    return new BadRequestException(
      `${this.options.code}_FAILED`,
      `the ${this.options.what} could not be ${verb} the Keychain${reason === null ? '' : ` (${reason})`}`,
    );
  }
}
