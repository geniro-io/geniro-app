import { link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { ConflictException } from '@packages/common';
import { z } from 'zod';

export interface FileWrite {
  path: string;
  /** The file's new text; null removes it. */
  content: string | null;
}

export interface TogetherOptions {
  /** Where the change is noted until it is whole, for {@link recoverFilesTogether} after a stop in the middle. */
  journal?: string;
  /** Kept in the journal, for whoever cleans up after an interrupted `first`. */
  note?: string;
  /** What belongs to the same change and is done before any file lands; answers how to undo it when a file then fails. */
  first?: () => Promise<() => Promise<void>>;
}

const JournalSchema = z.object({
  note: z.string().nullable(),
  files: z.array(
    z.object({
      path: z.string(),
      before: z.string().nullable(),
      wrote: z.string().nullable(),
    }),
  ),
});
type JournaledFile = z.infer<typeof JournalSchema>['files'][number];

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

/** Write a file that was not there when the change began, refusing one that has appeared since. */
async function putNew(path: string, content: string): Promise<void> {
  const staged = `${path}.${process.pid}.${sequence++}.together.tmp`;
  try {
    await writeFile(staged, content);
    await link(staged, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ConflictException(
        'FILE_APPEARED',
        `${basename(path)} was written by something else meanwhile, so nothing was changed — try again`,
      );
    }
    throw error;
  } finally {
    await rm(staged, { force: true });
  }
}

/** Put back every file that still holds what the change wrote; a file somebody wrote since is theirs. */
async function takeBack(
  files: readonly JournaledFile[],
): Promise<{ kept: string[]; failed: string[] }> {
  const kept: string[] = [];
  const failed: string[] = [];
  for (const { path, before, wrote } of [...files].reverse()) {
    try {
      const now = await textOf(path);
      if (now === before) {
        continue;
      }
      if (now !== wrote) {
        kept.push(path);
        continue;
      }
      await put(path, before);
    } catch {
      failed.push(path);
    }
  }
  return { kept, failed };
}

/**
 * Write several files as one change: when one fails, those already written are
 * put back and the error is thrown. With a journal, a change cut off by a stop
 * or one that could not be put back is finished by {@link recoverFilesTogether}.
 */
export async function writeFilesTogether(
  writes: readonly FileWrite[],
  { journal, note, first }: TogetherOptions = {},
): Promise<void> {
  const files: JournaledFile[] = [];
  for (const { path, content } of writes) {
    const before = await textOf(path);
    if (before !== content) {
      files.push({ path, before, wrote: content });
    }
  }
  if (journal !== undefined) {
    await mkdir(dirname(journal), { recursive: true });
    await put(journal, JSON.stringify({ note: note ?? null, files }));
  }
  const written: JournaledFile[] = [];
  let undoFirst: (() => Promise<void>) | undefined;
  try {
    undoFirst = await first?.();
    for (const file of files) {
      const { path, before, wrote } = file;
      await mkdir(dirname(path), { recursive: true });
      await (before === null && wrote !== null
        ? putNew(path, wrote)
        : put(path, wrote));
      written.push(file);
    }
  } catch (error) {
    const { failed } = await takeBack(written);
    await undoFirst?.();
    if (journal !== undefined && failed.length === 0) {
      await rm(journal, { force: true });
    }
    throw error;
  }
  if (journal !== undefined) {
    await rm(journal, { force: true });
  }
}

/**
 * Take back the files of a change that never became whole. Null when there is
 * none; throws when a file cannot be put back. The journal stays then, and
 * while it holds a note: whoever cleans up after that removes it.
 */
export async function recoverFilesTogether(
  journal: string,
): Promise<{ note: string | null; kept: string[] } | null> {
  const source = await textOf(journal);
  if (source === null) {
    return null;
  }
  const { note, files } = JournalSchema.parse(JSON.parse(source));
  const { kept, failed } = await takeBack(files);
  if (failed.length > 0) {
    throw new Error(`these could not be put back: ${failed.join(', ')}`);
  }
  if (note === null) {
    await rm(journal, { force: true });
  }
  return { note, kept };
}
