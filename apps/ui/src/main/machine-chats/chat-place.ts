import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import type { DaemonHandle } from '../../shared/contracts';
import { gitFailureLine } from '../git-failure';
import { readGitStamp } from '../git-info';
import { branchNameSchema } from '../ipc-schemas';
import {
  addressesOf,
  readRepositorySource,
  repositoryKeyOf,
  withoutLogin,
} from '../repository-source';
import {
  prepareChatWorktree,
  settleFinishedChatWorktree,
} from '../worktree-service';
import { askDaemon } from './daemon-json';
import { finishedChats } from './finished-chats';

const execFileAsync = promisify(execFile);

/** A large repository over a slow line. */
const CLONE_TIMEOUT_MS = 14 * 60_000;

export const chatPlaceSchema = z.strictObject({
  runId: z.uuid(),
  repositoryUrl: z
    .string()
    .max(2_000)
    .refine((url) => withoutLogin(url) === url, 'not a repository address'),
  ref: branchNameSchema,
  folder: z
    .string()
    .max(1_000)
    .refine(
      (folder) =>
        folder === '' ||
        folder
          .split('/')
          .every((part) => part !== '' && part !== '.' && part !== '..'),
      'not a folder of the repository',
    ),
});
export type ChatPlaceInput = z.infer<typeof chatPlaceSchema>;

/** TWIN: `placedSchema` in `apps/daemon/src/v1/machine-chats/services/machine-placement.service.ts`. */
export interface PlacedChat {
  cwd: string;
  projectId: string | null;
  startSha: string | null;
}

interface KnownProject {
  id: string;
  folder: string;
}

const projectsSchema = z.array(
  z.object({ id: z.string(), folder: z.string() }),
);

/** One clone of a repository at a time, whoever asks. */
const clones = new Map<string, Promise<KnownProject>>();

/**
 * Where a chat of the owner's other Geniro works on this machine: in a folder
 * of its own, cut from the project that has the same repository. A machine
 * without one clones it, with whatever access to it this user has.
 */
export async function placeChat(
  input: ChatPlaceInput,
  handle: DaemonHandle,
): Promise<PlacedChat> {
  const project = await projectOf(input.repositoryUrl, handle);
  const { path } = await prepareChatWorktree({
    runId: input.runId,
    folder: project.folder,
    ref: input.ref,
  }).catch((error: unknown) => {
    throw new Error(gitFailureLine(error, messageOf(error)), { cause: error });
  });
  const cwd = insideOf(path, input.folder);
  const { sha } = await readGitStamp(path);
  return { cwd, projectId: project.id, startSha: sha };
}

/** That Geniro is done with the chat, or never started it: its folder goes, with what was unfinished put on its branch. */
export async function releaseChat(
  runId: string,
  handle: () => DaemonHandle | null,
): Promise<void> {
  await settleFinishedChatWorktree(
    runId,
    finishedChats(handle, { givenUp: true }),
  );
}

/** The folder in the chat's copy; the copy itself when the branch has no such folder, or a link that leads out. */
function insideOf(root: string, folder: string): string {
  const path = join(root, folder);
  return existsSync(path) &&
    realpathSync(path).startsWith(realpathSync(root) + sep)
    ? path
    : root;
}

async function projectOf(
  repositoryUrl: string,
  handle: DaemonHandle,
): Promise<KnownProject> {
  const key = repositoryKeyOf(repositoryUrl) ?? repositoryUrl;
  const known = await projectWith(key, handle);
  if (known !== null) {
    return known;
  }
  const cloning =
    clones.get(key) ??
    addProject(repositoryUrl, key, handle).finally(() => clones.delete(key));
  clones.set(key, cloning);
  return cloning;
}

async function projectWith(
  key: string,
  handle: DaemonHandle,
): Promise<KnownProject | null> {
  const projects = projectsSchema.parse(
    await askDaemon(handle, 'GET', '/v1/projects'),
  );
  for (const project of projects) {
    if (await isCopyOf(project.folder, key)) {
      return project;
    }
  }
  return null;
}

async function isCopyOf(folder: string, key: string): Promise<boolean> {
  const { repositoryUrl } = await readRepositorySource(folder);
  return repositoryUrl !== null && repositoryKeyOf(repositoryUrl) === key;
}

async function addProject(
  repositoryUrl: string,
  key: string,
  handle: DaemonHandle,
): Promise<KnownProject> {
  const name = basename(key, '.git');
  const folder = join(homedir(), 'Geniro', name);
  if (!existsSync(folder)) {
    await clone(repositoryUrl, folder);
  } else if (!(await isCopyOf(folder, key))) {
    throw new Error(
      `${folder} there holds something else, so ${name} could not be put there. Move it, then start again`,
    );
  }
  return projectsSchema.element.parse(
    await askDaemon(handle, 'POST', '/v1/projects', { name, folder }),
  );
}

async function clone(repositoryUrl: string, folder: string): Promise<void> {
  mkdirSync(dirname(folder), { recursive: true });
  let refusal: unknown = null;
  for (const address of addressesOf(repositoryUrl)) {
    try {
      await execFileAsync('git', ['clone', '--', address, folder], {
        timeout: CLONE_TIMEOUT_MS,
        env: {
          ...process.env,
          GIT_ALLOW_PROTOCOL: 'https:http:ssh:git',
          GIT_TERMINAL_PROMPT: '0',
          GIT_SSH_COMMAND: 'ssh -oBatchMode=yes',
        },
      });
      return;
    } catch (error) {
      refusal ??= error;
    }
  }
  throw new Error(
    `${basename(folder)} could not be cloned there: ${gitFailureLine(refusal, messageOf(refusal))}`,
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
