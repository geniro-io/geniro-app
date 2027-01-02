import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { z } from 'zod';

import {
  ACCESS_KEY_NAME_MAX,
  ACCESS_KEY_RIGHTS,
  type AccessKeyInfo,
  type AccessKeyRight,
} from '../../shared/access-keys';

/** What a key starts with, so a person and a secret scanner know one when they see it. */
export const ACCESS_KEY_PREFIX = 'geniro_';

/** A key in use writes its last use at most this often. */
const TOUCH_EVERY_MS = 60_000;

const StoredKeySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(ACCESS_KEY_NAME_MAX),
  right: z.enum(ACCESS_KEY_RIGHTS),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
type StoredKey = z.infer<typeof StoredKeySchema>;

interface KeysFile {
  /** The port the Mac's own API listener took the first time, so an address a program was given goes on working. */
  port: number | null;
  /** As the file holds them: one this version does not read is written back untouched. */
  keys: unknown[];
}

/**
 * The access keys of this Geniro, in `access-keys.json` (0600), which holds a
 * fingerprint of each and never the key. One that does not read costs itself
 * alone, and a file that does not read lets nobody in and is never written over.
 */
export class AccessKeys {
  constructor(
    private readonly filePath: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): AccessKeyInfo[] {
    return readable(this.read().keys).map(({ hash: _hash, ...key }) => key);
  }

  create(
    name: string,
    right: AccessKeyRight,
  ): { secret: string; key: AccessKeyInfo } {
    const file = this.load();
    const secret = `${ACCESS_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
    const key: AccessKeyInfo = {
      id: randomUUID(),
      name: name.trim(),
      right,
      createdAt: this.now().toISOString(),
      lastUsedAt: null,
    };
    this.write({
      ...file,
      keys: [{ ...key, hash: fingerprintOf(secret) }, ...file.keys],
    });
    return { secret, key };
  }

  /** Whether there was such a key. Throws where the file does not read: the key may stand in it still. */
  revoke(id: string): boolean {
    const file = this.load();
    const keys = file.keys.filter((entry) => fieldOf(entry, 'id') !== id);
    if (keys.length === file.keys.length) {
      return false;
    }
    this.write({ ...file, keys });
    return true;
  }

  /**
   * The key this secret is, noting that it was used; null for any other. The
   * note is for the list alone: a disk that takes no more must not lock out a
   * program whose key is good.
   */
  use(secret: string): AccessKeyInfo | null {
    const hash = fingerprintOf(secret);
    const file = this.read();
    const found = readable(file.keys).find((key) => key.hash === hash);
    if (found === undefined) {
      return null;
    }
    const now = this.now();
    if (
      found.lastUsedAt === null ||
      now.getTime() - Date.parse(found.lastUsedAt) >= TOUCH_EVERY_MS
    ) {
      found.lastUsedAt = now.toISOString();
      try {
        this.write({
          ...file,
          keys: file.keys.map((entry) =>
            fieldOf(entry, 'hash') === hash
              ? { ...(entry as object), lastUsedAt: found.lastUsedAt }
              : entry,
          ),
        });
      } catch {
        // Tried again with the next request.
      }
    }
    const { hash: _hash, ...key } = found;
    return key;
  }

  port(): number | null {
    return this.read().port;
  }

  rememberPort(port: number): void {
    this.write({ ...this.load(), port });
  }

  private read(): KeysFile {
    try {
      return this.load();
    } catch {
      return { port: null, keys: [] };
    }
  }

  private load(): KeysFile {
    let text: string;
    try {
      text = readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { port: null, keys: [] };
      }
      throw new Error(
        'The access keys cannot be read now. Nothing was changed. Try again.',
        { cause: error },
      );
    }
    try {
      return z
        .object({
          port: z.number().int().min(1).max(65_535).nullable().catch(null),
          keys: z.array(z.unknown()).default([]),
        })
        .parse(JSON.parse(text));
    } catch (error) {
      throw new Error(
        `The file of access keys is damaged. Nothing was changed: ${this.filePath}`,
        { cause: error },
      );
    }
  }

  private write(file: KeysFile): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const next = `${this.filePath}.tmp`;
    writeFileSync(next, JSON.stringify(file, null, 2), { mode: 0o600 });
    renameSync(next, this.filePath);
  }
}

function readable(entries: readonly unknown[]): StoredKey[] {
  return entries.flatMap((entry) => {
    const key = StoredKeySchema.safeParse(entry);
    return key.success ? [key.data] : [];
  });
}

function fieldOf(entry: unknown, field: 'id' | 'hash'): unknown {
  return (entry as Partial<Record<typeof field, unknown>> | null)?.[field];
}

function fingerprintOf(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}
