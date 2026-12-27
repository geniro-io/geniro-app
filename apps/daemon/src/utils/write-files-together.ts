import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

export interface FileWrite {
  path: string;
  /** The file's new text; null removes it. */
  content: string | null;
}

export interface TogetherOptions {
  /** Where the change is noted until it is whole, for {@link recoverFilesTogether} after a stop in the middle. */
  journal?: string;
  /** Kept in the journal, for whoever cleans up after an interrupted `alongside`. */
  note?: string;
  /** What belongs to the same change: its failure takes the files back. */
  alongside?: () => Promise<void>;
  /** Told the files a failed change could not take back, since somebody wrote them meanwhile. */
  onKept?: (paths: string[]) => void;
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
  { journal, note, alongside, onKept }: TogetherOptions = {},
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
  try {
    for (const { path, wrote } of files) {
      await mkdir(dirname(path), { recursive: true });
      await put(path, wrote);
    }
    await alongside?.();
  } catch (error) {
    const { kept, failed } = await takeBack(files);
    if (journal !== undefined && failed.length === 0) {
      await rm(journal, { force: true });
    }
    if (kept.length > 0) {
      onKept?.(kept);
    }
    throw error;
  }
  if (journal !== undefined) {
    await rm(journal, { force: true });
  }
}

/** Take back a change that never became whole. Null when there is none; throws, keeping the journal, when a file cannot be put back. */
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
  await rm(journal, { force: true });
  return { note, kept };
}
