import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { backUpFile } from '../v1/teams/utils/team-backup';
import { teamFileHash } from '../v1/teams/utils/team-hash';
import { atomicWrite } from './atomic-file';

export const APPROVED_COPY_DIR = '.approved';
export const BACKUP_DIR = '.backups';
export const BACKUPS_KEPT = 20;

export type ApprovedFileState =
  'approved' | 'unapproved' | 'changed' | 'invalid';

export type ApprovedFileRead<V> =
  { ok: true; value: V } | { ok: false; error: string };

export interface StoredApprovedFile<V> {
  key: string;
  text: string;
  hash: string;
  approvedText: string | null;
  state: ApprovedFileState;
  value: V | null;
  error: string | null;
}

export interface ApprovedFileStoreOptions<V> {
  dir: string;
  /** For the user alone: the files may carry a key. */
  isPrivate?: boolean;
  suffix: string;
  key: RegExp;
  /** The refusal of a malformed key, ending in the key itself. */
  keyRule: string;
  /** The thing one file is, in messages: `plugin`. */
  noun: string;
  /** Prefix of the error codes: `PLUGIN` → `PLUGIN_CHANGED`. */
  code: string;
  /** The code a malformed key is refused with. */
  keyCode: string;
  /** The text read and checked; `key` is the name the file is stored under. */
  read: (text: string, key: string) => ApprovedFileRead<V>;
  onChange?: (key: string) => void;
  /** A deleted file takes its backups with it instead of leaving one more. */
  backupsGoWithFile?: boolean;
}

/**
 * Files the user approves: `<dir>/<key><suffix>`, each with the text the user
 * approved copied to `.approved/<key><suffix>`. A file is approved only while
 * its text equals that copy, so a hand edit is found on every read without a
 * watcher. A write made on the user's press puts the file first and the
 * approved copy last, each atomically, so a crash between them leaves it
 * unapproved, never approved by accident. Writes are serialized per key and
 * back the old file up first (the newest {@link BACKUPS_KEPT} kept).
 */
export class ApprovedFileStore<V> {
  private readonly saving = new Map<string, Promise<unknown>>();

  constructor(private readonly options: ApprovedFileStoreOptions<V>) {}

  get dir(): string {
    return this.options.dir;
  }

  pathOf(key: string): string {
    this.assertKey(key);
    return join(this.options.dir, `${key}${this.options.suffix}`);
  }

  private approvedPathOf(key: string): string {
    this.assertKey(key);
    return join(
      this.options.dir,
      APPROVED_COPY_DIR,
      `${key}${this.options.suffix}`,
    );
  }

  async list(): Promise<StoredApprovedFile<V>[]> {
    const { suffix } = this.options;
    const names = await readdir(this.options.dir).catch(() => [] as string[]);
    const keys = names
      .filter((name) => name.endsWith(suffix))
      .map((name) => name.slice(0, -suffix.length))
      .filter((key) => this.options.key.test(key))
      .sort();
    const read = await Promise.all(keys.map((key) => this.get(key)));
    return read.filter((file): file is StoredApprovedFile<V> => file !== null);
  }

  /** The file as it stands on disk, or null when there is none. */
  async get(key: string): Promise<StoredApprovedFile<V> | null> {
    const text = await this.readSource(this.pathOf(key));
    if (text === null) {
      return null;
    }
    return this.storedOf(
      key,
      text,
      await this.readSource(this.approvedPathOf(key)),
    );
  }

  async getOrThrow(key: string): Promise<StoredApprovedFile<V>> {
    const stored = await this.get(key);
    if (stored === null) {
      throw this.notFound(key);
    }
    return stored;
  }

  /**
   * Write `text` as the file. `baseHash` is the version the caller read: a
   * string must still be the file's, null means the caller saw no file,
   * undefined skips the check. `approve` also records the text as approved —
   * only for a write the user pressed for. `before` runs once the text and the
   * version are known to be good: when it rejects, the file stays as it was.
   */
  write(
    key: string,
    text: string,
    options: {
      baseHash?: string | null;
      approve: boolean;
      before?: () => Promise<void>;
    },
  ): Promise<StoredApprovedFile<V>> {
    return this.serialized(key, async () => {
      const path = this.pathOf(key);
      const existing = await this.readSource(path);
      this.assertBase(key, existing, options.baseHash);
      this.readOrThrow(text, key);
      if (existing !== null) {
        await this.backUp(key, existing);
      }
      await mkdir(this.options.dir, {
        recursive: true,
        ...(this.options.isPrivate === true ? { mode: 0o700 } : {}),
      });
      await options.before?.();
      await atomicWrite(path, text, this.rights());
      if (options.approve) {
        await this.writeApproved(key, text);
      }
      this.options.onChange?.(key);
      return this.storedOf(
        key,
        text,
        options.approve
          ? text
          : await this.readSource(this.approvedPathOf(key)),
      );
    });
  }

  /** Approve the text the caller saw; refused `<CODE>_CHANGED` once the file moved on. */
  approve(key: string, hash: string): Promise<StoredApprovedFile<V>> {
    return this.serialized(key, async () => {
      const text = await this.readSource(this.pathOf(key));
      if (text === null) {
        throw this.notFound(key);
      }
      this.assertBase(key, text, hash);
      this.readOrThrow(text, key);
      await this.writeApproved(key, text);
      this.options.onChange?.(key);
      return this.storedOf(key, text, text);
    });
  }

  /**
   * Rewrite the file with `change` made to it; an approved file stays
   * approved, because the user made the change. `baseHash` undefined takes the
   * text as it stands in this key's turn, for a change that fits any version.
   */
  update(
    key: string,
    baseHash: string | undefined,
    change: (text: string) => string,
  ): Promise<StoredApprovedFile<V>> {
    return this.serialized(key, async () => {
      const path = this.pathOf(key);
      const existing = await this.readSource(path);
      if (existing === null) {
        throw this.notFound(key);
      }
      this.assertBase(key, existing, baseHash);
      const approvedText = await this.readSource(this.approvedPathOf(key));
      const wasApproved = approvedText === existing;
      const text = change(existing);
      this.readOrThrow(text, key);
      await this.backUp(key, existing);
      await atomicWrite(path, text, this.rights());
      if (wasApproved) {
        await this.writeApproved(key, text);
      }
      this.options.onChange?.(key);
      return this.storedOf(key, text, wasApproved ? text : approvedText);
    });
  }

  /** Remove a file and its approved copy after backing it up; false when there was none. */
  delete(key: string): Promise<boolean> {
    return this.serialized(key, async () => {
      const path = this.pathOf(key);
      const existing = await this.readSource(path);
      await rm(this.approvedPathOf(key), { force: true });
      if (existing === null) {
        return false;
      }
      if (this.options.backupsGoWithFile === true) {
        await this.dropBackups(key);
      } else {
        await this.backUp(key, existing);
      }
      await rm(path, { force: true });
      this.options.onChange?.(key);
      return true;
    });
  }

  /** A file's text read into its state: invalid, unapproved (no approved copy), approved or changed. */
  storedOf(
    key: string,
    text: string,
    approvedText: string | null,
  ): StoredApprovedFile<V> {
    const read = this.options.read(text, key);
    const hash = teamFileHash(text);
    if (!read.ok) {
      return {
        key,
        text,
        hash,
        approvedText,
        state: 'invalid',
        value: null,
        error: read.error,
      };
    }
    return {
      key,
      text,
      hash,
      approvedText,
      state:
        approvedText === null
          ? 'unapproved'
          : approvedText === text
            ? 'approved'
            : 'changed',
      value: read.value,
      error: null,
    };
  }

  /** The file as it stands while nobody saves it, for what is kept beside it and saved together with it (`before`). */
  whileSteady<T>(
    key: string,
    read: (stored: StoredApprovedFile<V> | null) => Promise<T>,
  ): Promise<T> {
    return this.serialized(key, async () => read(await this.get(key)));
  }

  private readOrThrow(text: string, key: string): void {
    const read = this.options.read(text, key);
    if (!read.ok) {
      throw new BadRequestException(`${this.options.code}_INVALID`, read.error);
    }
  }

  private rights(): { mode?: number } {
    return this.options.isPrivate === true ? { mode: 0o600 } : {};
  }

  private async writeApproved(key: string, text: string): Promise<void> {
    await mkdir(join(this.options.dir, APPROVED_COPY_DIR), { recursive: true });
    await atomicWrite(this.approvedPathOf(key), text, this.rights());
  }

  private notFound(key: string): NotFoundException {
    return new NotFoundException(
      `${this.options.code}_NOT_FOUND`,
      `No ${this.options.noun} ${key}`,
    );
  }

  private assertKey(key: string): void {
    if (!this.options.key.test(key)) {
      throw new BadRequestException(
        this.options.keyCode,
        `${this.options.keyRule}: ${key}`,
      );
    }
  }

  private assertBase(
    key: string,
    existing: string | null,
    baseHash: string | null | undefined,
  ): void {
    if (baseHash === undefined) {
      return;
    }
    const current = existing === null ? null : teamFileHash(existing);
    if (current !== baseHash) {
      const { noun } = this.options;
      const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
      throw new ConflictException(
        `${this.options.code}_CHANGED`,
        current === null
          ? `${Noun} ${key} was removed since this copy was read`
          : baseHash === null
            ? `A ${noun} named ${key} already exists`
            : `${Noun} ${key} changed since this copy was read — reload it`,
      );
    }
  }

  private async backUp(key: string, source: string): Promise<void> {
    const dir = join(this.options.dir, BACKUP_DIR);
    await backUpFile(dir, key, source);
    const names = (await readdir(dir).catch(() => [] as string[])).filter(
      (name) => name.startsWith(`${key}.`) && name.endsWith('.yaml'),
    );
    if (names.length <= BACKUPS_KEPT) {
      return;
    }
    const dated = await Promise.all(
      names.map(async (name) => ({
        name,
        at: (await stat(join(dir, name)).catch(() => null))?.mtimeMs ?? 0,
      })),
    );
    dated.sort((a, b) => b.at - a.at || b.name.localeCompare(a.name));
    for (const { name } of dated.slice(BACKUPS_KEPT)) {
      await rm(join(dir, name), { force: true });
    }
  }

  private async dropBackups(key: string): Promise<void> {
    const dir = join(this.options.dir, BACKUP_DIR);
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      if (name.startsWith(`${key}.`) && name.endsWith('.yaml')) {
        await rm(join(dir, name), { force: true });
      }
    }
  }

  private async readSource(path: string): Promise<string | null> {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw new BadRequestException(
        `${this.options.code}_UNREADABLE`,
        `Cannot read the ${this.options.noun} file: ${(error as Error).message}`,
      );
    }
  }

  private serialized<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.saving.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(work);
    this.saving.set(key, next);
    void next
      .finally(() => {
        if (this.saving.get(key) === next) {
          this.saving.delete(key);
        }
      })
      .catch(() => undefined);
    return next;
  }
}
