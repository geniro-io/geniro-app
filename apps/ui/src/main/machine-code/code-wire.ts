import { z } from 'zod';

import { withoutLogin } from '../repository-source';

/** What the two Geniros say to each other about a chat's code. Both sides read it by these. */

/** As base64 it stays under what one call of the bridge may carry. */
export const PIECE_BYTES = 700_000;
/** Neither side takes more of the other in one go. */
export const MAX_CODE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_COMMITS_NAMED = 1_000;

const commit = z.string().regex(/^[0-9a-f]{40}$/u, 'not a commit');
const commits = z.array(commit).max(MAX_COMMITS_NAMED);

/** One part of a path, never an option of a command and never hidden. */
function isFolderName(name: string): boolean {
  return (
    !/^[.-]/u.test(name) &&
    ![...name].some((char) => char < ' ' || char === '/' || char === '\\')
  );
}

export const projectSchema = z.strictObject({
  /** The folder's `origin`, with no login in it; null when it has none another machine could ask. */
  url: z
    .string()
    .max(2_000)
    .refine((url) => withoutLogin(url) === url, 'not a repository address')
    .nullable(),
  /** The folder itself, for one with no address. */
  id: z.string().regex(/^[0-9a-f]{64}$/u, 'not a project'),
  name: z.string().min(1).max(100).refine(isFolderName, 'not a folder name'),
});
export type CodeProject = z.infer<typeof projectSchema>;

const runId = z.uuid();

export const prepareSchema = z.strictObject({
  runId,
  project: projectSchema,
  /** Commits the other side starts from; the answer says which are here. */
  wanted: commits,
});
export type PrepareInput = z.input<typeof prepareSchema>;
export const preparedSchema = z.object({ have: z.array(commit) });

export const PARTS = ['code', 'files'] as const;
export const pieceSchema = z.strictObject({
  runId,
  part: z.enum(PARTS),
  offset: z.number().int().min(0).max(MAX_CODE_BYTES),
  data: z.base64().max(PIECE_BYTES * 2),
});
export type PieceInput = z.input<typeof pieceSchema>;

/** What a chat's folder is cut from: enough to cut it again after an archive. */
export const placeSchema = z.strictObject({
  project: projectSchema,
  /** Where in the project the chat works; empty for its top. */
  folder: z
    .string()
    .max(1_000)
    .refine(
      (folder) =>
        folder === '' ||
        folder
          .split('/')
          .every((part) => part !== '' && part !== '.' && part !== '..'),
      'not a folder of the project',
    ),
  head: commit,
  /** What was not committed there, as a commit on `head`. */
  work: commit.nullable(),
});
export type CodePlace = z.infer<typeof placeSchema>;

export const chatPlaceSchema = z.strictObject({
  runId,
  place: placeSchema,
  /** Which parts were sent before this. */
  sent: z.array(z.enum(PARTS)),
  /** Where the history that was sent begins, when that side has no more of it. */
  shallow: commits,
});
export type ChatPlaceInput = z.input<typeof chatPlaceSchema>;
export const placedSchema = z.object({
  cwd: z.string().min(1),
  projectId: z.string().nullable(),
  /** The branch the chat's folder has out; an older machine says none. */
  branch: z.string().nullable().default(null),
});

export const packSchema = z.strictObject({ runId, have: commits });
export type PackInput = z.input<typeof packSchema>;
export const packedSchema = z.object({
  /** The chat's last commit. */
  head: commit,
  /** The same with what is not committed on top; `head` itself when all is. */
  tip: commit,
  /** What the chat started from. */
  start: commit,
  /** Nothing to fetch when zero. */
  bytes: z.number().int().min(0).max(MAX_CODE_BYTES),
  /** What stays there: repositories inside the folder and files of keys nobody gave to git. */
  nested: z.array(z.string()),
  local: z.array(z.string()),
});
export type Packed = z.infer<typeof packedSchema>;

export const readPieceSchema = z.strictObject({
  runId,
  offset: z.number().int().min(0).max(MAX_CODE_BYTES),
});
export type ReadPieceInput = z.input<typeof readPieceSchema>;
