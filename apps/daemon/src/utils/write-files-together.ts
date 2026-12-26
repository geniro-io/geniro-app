import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface FileWrite {
  path: string;
  /** The file's new text; null removes it. */
  content: string | null;
}

let sequence = 0;

async function textOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function put(path: string, content: string | null): Promise<void> {
  if (content === null) {
    await rm(path, { force: true });
    return;
  }
  const staged = `${path}.${process.pid}.${sequence++}.together.tmp`;
  try {
    await writeFile(staged, content);
    await rename(staged, path);
  } finally {
    await rm(staged, { force: true });
  }
}

/** Write several files as one change: when one fails, those already written are put back and the error is thrown. */
export async function writeFilesTogether(
  writes: readonly FileWrite[],
): Promise<void> {
  const before = await Promise.all(writes.map(({ path }) => textOf(path)));
  const done: number[] = [];
  try {
    for (const [at, { path, content }] of writes.entries()) {
      if (content === before[at]) {
        continue;
      }
      await mkdir(dirname(path), { recursive: true });
      done.push(at);
      await put(path, content);
    }
  } catch (error) {
    for (const at of done.reverse()) {
      await put(writes[at]!.path, before[at] ?? null).catch(() => undefined);
    }
    throw error;
  }
}
