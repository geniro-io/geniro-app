import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, join } from 'node:path';

import { MACHINE_IPC } from '../../shared/contracts';
import { READ_CONFIG } from '../git-safe-config';
import { isKeyFolder } from '../key-files';
import { repositoryKeyOf, withoutLogin } from '../repository-source';
import { serverBaseOf } from '../worktree-base';
import { askGit } from './code-git';
import { snapshotOf } from './code-snapshot';
import {
  checkoutIdOf,
  type CodeFolder,
  codeFolderOf,
  CodeStore,
  keyRefusalOf,
  projectRootOf,
} from './code-store';
import {
  type ChatPlaceInput,
  type CodePlace,
  type CodeProject,
  MAX_CODE_BYTES,
  MAX_COMMITS_NAMED,
  type PieceInput,
  placedSchema,
  preparedSchema,
  type PrepareInput,
} from './code-wire';
import { localFilesOf, readLocalFiles } from './local-files';
import { codeRoot, eachPiece, forgetOldCode, TOO_MUCH_CODE } from './pieces';

/** A first chat may have a whole repository to clone there. Under the daemon's own `PLACE_TIMEOUT_MS`. */
const PLACE_TIMEOUT_MS = 14 * 60_000;

/** Asks the machine's own process, which runs git there. */
export type AskMachine = (
  channel: string,
  args: readonly unknown[],
  timeoutMs?: number,
) => Promise<unknown>;

export interface SendDeps {
  ask: AskMachine;
  /** This Mac among the user's others, for a folder with no address of its own. */
  macId: string;
  /** Whether the user lets this project's settings files go to their machines. */
  mayTake: (projectRoot: string) => boolean;
  log: (message: string) => void;
}

export interface SendRequest {
  runId: string;
  folder: string;
  /** A copy of its own from the project's base, as a card gets it here; else the folder as it is. */
  freshCopy: boolean;
  /** Whose GitHub account asks for that base; null leaves it to the folder's project. */
  projectId: string | null;
  /** The chat was there already and is put back: nothing but the settings files is sent again. */
  again: CodePlace | null;
}

export interface SentChat {
  cwd: string;
  projectId: string | null;
  /** The chat's branch there, for a folder that is a repository here. */
  branch: string | null;
  place: CodePlace;
  /** Which folder the code came from ({@link checkoutIdOf}); null when it was not needed. */
  checkout: string | null;
  /** Files of the folder the machine does not have. */
  left: string[];
  /** Files of settings and keys that went along beside the code. */
  settings: string[];
}

/** Has the chat's folder made on the machine with the code this Mac's folder holds. */
export async function sendChat(
  { runId, folder, freshCopy, projectId, again }: SendRequest,
  deps: SendDeps,
): Promise<SentChat> {
  await mkdir(codeRoot(), { recursive: true, mode: 0o700 });
  await forgetOldCode();
  const dir = await mkdtemp(join(codeRoot(), 'out-'));
  try {
    const from = await codeFolderOf(folder).catch((error: unknown) => {
      // What was sent once is there; only the settings files need the folder.
      if (again === null) {
        throw error;
      }
      return null;
    });
    if (from !== null && isKeyFolder(from.root)) {
      throw new Error(
        `${from.root} holds Geniro’s own data or your keys, so no chat takes it to another computer. Start it in another folder`,
      );
    }
    const sent: ChatPlaceInput['sent'] = [];
    let shallow: string[] = [];
    let left: string[] = [];
    let settings: string[] = [];
    let place = again;
    if (place === null && from !== null) {
      const store = await CodeStore.open(join(dir, 'store.git'), from);
      const start = await startOf(from, store, { freshCopy, projectId }, deps);
      left = start.left;
      place = {
        project: await projectOf(from, deps.macId),
        folder: from.inside,
        head: start.head,
        work: start.work,
      };
      const file = join(dir, 'code');
      const packed = await packFor(from, store, place, runId, file, deps);
      if (packed.size > 0) {
        await sendPart(deps.ask, runId, 'code', file);
        sent.push('code');
        shallow = (await cutsOf(from))
          .filter((commit) => packed.has(commit))
          .slice(0, MAX_COMMITS_NAMED);
      }
    }
    if (place === null) {
      throw new Error(`${folder} is not there any more`);
    }
    if (from !== null) {
      const local = await sendLocalFiles(from, runId, dir, deps);
      left = [...new Set([...left, ...local.left])].filter(
        (path) => !local.sent.has(path),
      );
      settings = [...local.sent];
      if (local.sent.size > 0) {
        sent.push('files');
      }
    }
    const input: ChatPlaceInput = { runId, place, sent, shallow };
    const placed = placedSchema.parse(
      await deps.ask(MACHINE_IPC.placeChat, [input], PLACE_TIMEOUT_MS),
    );
    return {
      ...placed,
      branch: from === null || from.repository === null ? null : placed.branch,
      place,
      checkout: from === null ? null : checkoutIdOf(from),
      left: left.toSorted(),
      settings,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The commit the chat starts from, and what is not committed on top of it. */
async function startOf(
  from: CodeFolder,
  store: CodeStore,
  { freshCopy, projectId }: Pick<SendRequest, 'freshCopy' | 'projectId'>,
  { log }: SendDeps,
): Promise<{ head: string; work: string | null; left: string[] }> {
  const own = from.repository?.head ?? null;
  if (freshCopy && own !== null) {
    const base = await serverBaseOf(
      from.root,
      (_level, line) => log(line),
      projectId === null ? {} : { projectId },
    );
    return { head: base ?? own, work: null, left: [] };
  }
  const { head, work, nested, local } = await snapshotOf(from, store);
  const left = [...nested.map((path) => `${path}/`), ...local];
  if (head !== null) {
    return { head, work, left };
  }
  if (work === null) {
    throw new Error(`git could not read ${from.root}`);
  }
  return { head: work, work: null, left };
}

async function projectOf(
  from: CodeFolder,
  macId: string,
): Promise<CodeProject> {
  const root = projectRootOf(from);
  const url = withoutLogin(
    await askGit(['remote', 'get-url', 'origin'], {
      cwd: from.root,
      config: READ_CONFIG,
    }),
  );
  const named = from.repository === null ? null : repositoryKeyOf(url);
  return {
    url: from.repository === null ? null : url,
    id: createHash('sha256').update(`${macId}\n${root}`).digest('hex'),
    name: folderNameOf(basename(named ?? root, '.git')),
  };
}

function folderNameOf(name: string): string {
  const plain = [...name]
    .filter((char) => char >= ' ' && char !== '/' && char !== '\\')
    .join('')
    .replace(/^[.-]+/u, '');
  return plain.slice(0, 100) || 'project';
}

/** One file with what the machine does not have, and the commits in it; none when it has it all. */
async function packFor(
  from: CodeFolder,
  store: CodeStore,
  { project, head, work }: CodePlace,
  runId: string,
  file: string,
  { ask }: SendDeps,
): Promise<ReadonlySet<string>> {
  const input: PrepareInput = {
    runId,
    project,
    wanted: [...new Set([head, ...(await edgesOf(from, head))])].slice(
      0,
      MAX_COMMITS_NAMED,
    ),
  };
  const { have } = preparedSchema.parse(
    await ask(MACHINE_IPC.prepareChat, [input], PLACE_TIMEOUT_MS),
  );
  const packed = await store.bundle(
    file,
    { head, ...(work === null ? {} : { work }) },
    await store.knows(have),
    keyRefusalOf(from.root),
  );
  if (packed.size > 0 && (await stat(file)).size > MAX_CODE_BYTES) {
    throw new Error(TOO_MUCH_CODE);
  }
  return packed;
}

/** The commits at `origin` that what is not pushed stands on. */
async function edgesOf(
  { root, repository }: CodeFolder,
  head: string,
): Promise<string[]> {
  if (repository === null || repository.head === null) {
    return [];
  }
  const said = await askGit(
    ['rev-list', '--boundary', head, '--not', '--remotes=origin'],
    { cwd: root, config: READ_CONFIG },
  );
  return (said ?? '')
    .split('\n')
    .filter((line) => line.startsWith('-'))
    .map((line) => line.slice(1));
}

/** Where the history of a shallow clone begins. */
async function cutsOf({ repository }: CodeFolder): Promise<string[]> {
  const path = repository && join(repository.commonDir, 'shallow');
  return path !== null && existsSync(path)
    ? (await readFile(path, 'utf8')).split('\n').filter((line) => line !== '')
    : [];
}

/** The files of settings and keys go when the user said so for this project, and are named when they stay. */
async function sendLocalFiles(
  from: CodeFolder,
  runId: string,
  dir: string,
  { ask, mayTake }: SendDeps,
): Promise<{ sent: ReadonlySet<string>; left: string[] }> {
  const found = await localFilesOf(from);
  if (found.files.length === 0 || !mayTake(projectRootOf(from))) {
    return { sent: new Set(), left: [...found.files, ...found.over] };
  }
  const { files, left } = await readLocalFiles(from.root, found.files);
  if (files.length > 0) {
    const path = join(dir, 'files');
    await writeFile(path, JSON.stringify(files), { mode: 0o600 });
    await sendPart(ask, runId, 'files', path);
  }
  return {
    sent: new Set(files.map((file) => file.path)),
    left: [...left, ...found.over],
  };
}

async function sendPart(
  ask: AskMachine,
  runId: string,
  part: PieceInput['part'],
  path: string,
): Promise<void> {
  await eachPiece(path, (offset, data) => {
    const piece: PieceInput = {
      runId,
      part,
      offset,
      data: data.toString('base64'),
    };
    return ask(MACHINE_IPC.putCode, [piece]);
  });
}
