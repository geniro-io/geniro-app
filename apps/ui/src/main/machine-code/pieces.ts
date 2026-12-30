import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { app } from 'electron';

import { MAX_CODE_BYTES, PIECE_BYTES } from './code-wire';

export const TOO_MUCH_CODE =
  'There is more code here than the 2 GB a chat can take along';
/** What a start or a bringing left half way is of no use to anybody after this. */
const OLD_MS = 24 * 60 * 60_000;

/** Where code on its way to or from another machine of the user's stands. */
export function codeRoot(): string {
  return join(app.getPath('userData'), 'machine-code');
}

/** A chat's own folder there. */
export function codeDir(runId: string): string {
  return join(codeRoot(), runId);
}

export async function forgetCode(runId: string): Promise<void> {
  await rm(codeDir(runId), { recursive: true, force: true });
}

/** Clears away what is still on its way since yesterday: its sender went silent. */
export async function forgetOldCode(now = Date.now()): Promise<void> {
  for (const name of await readdir(codeRoot()).catch(() => [])) {
    const path = join(codeRoot(), name);
    const isOnItsWay = /^(?:out-\w+|[0-9a-f-]{36})$/u.test(name);
    const at = isOnItsWay ? await stat(path).catch(() => null) : null;
    if (at !== null && now - at.mtimeMs > OLD_MS) {
      await rm(path, { recursive: true, force: true });
    }
  }
}

/** Adds one piece where the last one ended; the first starts the file anew. */
export async function putPiece(
  dir: string,
  name: string,
  offset: number,
  data: Buffer,
): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, name);
  const file = await open(path, offset === 0 ? 'w' : 'r+', 0o600);
  try {
    if ((await file.stat()).size !== offset) {
      throw new Error('a part of the code got lost on its way');
    }
    if (offset + data.length > MAX_CODE_BYTES) {
      throw new Error(TOO_MUCH_CODE);
    }
    await file.write(data, 0, data.length, offset);
  } finally {
    await file.close();
  }
}

export async function readPiece(path: string, offset: number): Promise<Buffer> {
  const file = await open(path, 'r');
  try {
    const { bytesRead, buffer } = await file.read(
      Buffer.alloc(PIECE_BYTES),
      0,
      PIECE_BYTES,
      offset,
    );
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

/** Every piece of a file in turn. */
export async function eachPiece(
  path: string,
  send: (offset: number, data: Buffer) => Promise<unknown>,
): Promise<void> {
  const { size } = await stat(path);
  for (let offset = 0; offset < size; offset += PIECE_BYTES) {
    await send(offset, await readPiece(path, offset));
  }
}
