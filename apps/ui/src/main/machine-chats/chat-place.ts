import { existsSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import type { DaemonHandle } from '../../shared/contracts';
import { READ_CONFIG } from '../git-safe-config';
import { commitsOf, takeChatCode } from '../machine-code/chat-code';
import { askGit, runGit } from '../machine-code/code-git';
import {
  chatPlaceSchema,
  type CodeProject,
  type placedSchema,
  type preparedSchema,
  prepareSchema,
} from '../machine-code/code-wire';
import { layLocalFiles, localFilesSchema } from '../machine-code/local-files';
import { codeDir, forgetCode } from '../machine-code/pieces';
import { Turns } from '../machine-code/turns';
import {
  addressesOf,
  repositoryKeyOf,
  withoutLogin,
} from '../repository-source';
import { landsInWorktree } from '../worktree-include';
import {
  noteSettingsLaid,
  prepareChatWorktree,
  settleFinishedChatWorktree,
} from '../worktree-service';
import { askDaemon } from './daemon-json';
import { finishedChats } from './finished-chats';
import { gitlabWebAddressOf } from './gitlab-web-address';

/** A large repository over a slow line. */
const CLONE_TIMEOUT_MS = 14 * 60_000;
const FETCH_TIMEOUT_MS = 60_000;
/** Names tried for a project whose own is taken. */
const NAMES = 50;
/** In the config of a project whose `origin` does not say whose copy it is: the address on the Mac, or which folder of which Mac. */
const MADE_FROM = 'geniro.madeFrom';

/** Asks for no password, and reaches a repository by nothing but the ways git itself has. */
const AT_ORIGIN: Readonly<Record<string, string>> = {
  GIT_ALLOW_PROTOCOL: 'https:http:ssh:git',
  GIT_TERMINAL_PROMPT: '0',
  GIT_SSH_COMMAND: 'ssh -oBatchMode=yes',
};

interface KnownProject {
  id: string;
  folder: string;
}

const knownProjectSchema = z.object({ id: z.string(), folder: z.string() });

/** One project at a time is looked for or made for one key, whoever asks. */
const making = new Map<string, Promise<KnownProject>>();
/** One chat at a time takes its code into a project: each may write, and take back, where its history begins. */
const taking = new Turns();

/**
 * The first half of a start: the project of the chat's code is found, cloned or
 * made here, and the answer says which commits need not be sent.
 */
export async function prepareChatPlace(
  input: unknown,
  handle: DaemonHandle,
): Promise<z.infer<typeof preparedSchema>> {
  const { project, wanted } = prepareSchema.parse(input);
  const { folder } = await projectOf(project, handle);
  const found = await commitsOf(folder, wanted);
  if (!found.missing || project.url === null) {
    return { have: found.have };
  }
  // Without access to it, everything comes from the Mac.
  await askGit(['fetch', '--quiet', '--no-auto-maintenance', 'origin'], {
    cwd: folder,
    env: AT_ORIGIN,
    timeoutMs: FETCH_TIMEOUT_MS,
  });
  return { have: (await commitsOf(folder, wanted)).have };
}

/**
 * Where a chat of the owner's other Geniro works on this machine: in a folder
 * of its own, cut from the project with the same code, holding what the folder
 * it was started in held.
 */
export async function placeChat(
  input: unknown,
  handle: DaemonHandle,
): Promise<z.infer<typeof placedSchema>> {
  const { runId, place, sent, shallow } = chatPlaceSchema.parse(input);
  const project = await projectOf(place.project, handle);
  try {
    return await taking.run(project.folder, async () => {
      const takeBack = await takeChatCode(project.folder, runId, {
        head: place.head,
        work: place.work,
        isSent: sent.includes('code'),
        shallow,
      });
      try {
        const files = sent.includes('files')
          ? localFilesSchema.parse(
              JSON.parse(await readFile(join(codeDir(runId), 'files'), 'utf8')),
            )
          : [];
        const { path, branch, reused } = await prepareChatWorktree({
          runId,
          folder: project.folder,
          head: place.head,
          work: place.work,
          settingsFiles: files.map((file) => file.path),
        });
        noteSettingsLaid(
          runId,
          await layLocalFiles(realpathSync(path), files, { isFresh: !reused }),
        );
        return {
          cwd: await insideOf(path, place.folder),
          projectId: project.id,
          branch,
        };
      } catch (error) {
        await takeBack();
        throw error;
      }
    });
  } finally {
    await forgetCode(runId);
  }
}

/** That Geniro is done with the chat, or never started it: its folder goes, with what was unfinished put on its branch. */
export async function releaseChat(
  runId: string,
  handle: () => DaemonHandle | null,
): Promise<void> {
  await forgetCode(runId);
  await settleFinishedChatWorktree(
    runId,
    finishedChats(handle, { givenUp: true }),
  );
}

/** The folder in the chat's copy, made where git carried none; the copy itself where a link leads out of it. */
async function insideOf(root: string, folder: string): Promise<string> {
  const path = join(root, folder);
  if (folder === '' || !landsInWorktree(realpathSync(root), path)) {
    return root;
  }
  await mkdir(path, { recursive: true }).catch((error: unknown) => {
    throw new Error(
      `${folder} is no folder in this chat’s copy of the project any more, so the chat has nowhere to work`,
      { cause: error },
    );
  });
  return path;
}

/** The same address is the same project, and without one, the same folder of the same Mac. */
function keyOf({ url, id }: CodeProject): string {
  return repositoryKeyOf(url) ?? id;
}

function projectOf(
  project: CodeProject,
  handle: DaemonHandle,
): Promise<KnownProject> {
  const key = keyOf(project);
  const running =
    making.get(key) ??
    findProject(project, key, handle).finally(() => making.delete(key));
  making.set(key, running);
  return running;
}

async function findProject(
  project: CodeProject,
  key: string,
  handle: DaemonHandle,
): Promise<KnownProject> {
  const known = z
    .array(knownProjectSchema)
    .parse(await askDaemon(handle, 'GET', '/v1/projects'));
  for (const candidate of known) {
    if (await isCopyOf(candidate.folder, key)) {
      return candidate;
    }
  }
  const folder = await folderFor(project, key);
  return knownProjectSchema.parse(
    await askDaemon(handle, 'POST', '/v1/projects', {
      name: project.name,
      folder,
    }),
  );
}

async function isCopyOf(folder: string, key: string): Promise<boolean> {
  if (!existsSync(folder)) {
    return false;
  }
  const ask = (args: string[]) =>
    askGit(args, { cwd: folder, config: READ_CONFIG });
  const [origin, madeFrom] = await Promise.all([
    ask(['remote', 'get-url', 'origin']),
    ask(['config', '--local', '--get', MADE_FROM]),
  ]);
  return repositoryKeyOf(withoutLogin(origin)) === key || madeFrom === key;
}

/**
 * The folder that holds this project already, or a new one under the first
 * free name. It is made aside and put there whole, so neither another start
 * nor the owner of the machine ever finds it half made, or loses theirs.
 */
async function folderFor(project: CodeProject, key: string): Promise<string> {
  const { name } = project;
  const projects = join(homedir(), 'Geniro');
  let made: string | null = null;
  try {
    for (let at = 1; at <= NAMES; at += 1) {
      const folder = join(projects, at === 1 ? name : `${name}-${at}`);
      if (existsSync(folder)) {
        if (await isCopyOf(folder, key)) {
          return folder;
        }
        continue;
      }
      made ??= await makeProject(project, projects);
      if (await putAt(made, folder)) {
        return folder;
      }
    }
  } finally {
    if (made !== null) {
      await rm(dirname(made), { recursive: true, force: true });
    }
  }
  throw new Error(
    `${projects} there has too many folders named ${name}. Remove some, then start again`,
  );
}

/** Moves it under a name nobody has; false when somebody took that one first. */
async function putAt(made: string, folder: string): Promise<boolean> {
  // An empty folder of our own holds the name: a rename goes over nothing else.
  const isOurs = await mkdir(folder).then(
    () => true,
    () => false,
  );
  if (!isOurs) {
    return false;
  }
  return rename(made, folder).then(
    () => true,
    async () => {
      await rmdir(folder).catch(() => undefined);
      return false;
    },
  );
}

/** Cloned with whatever access this machine has; without any, an empty one for what the Mac sends. In a folder of its own beside the others. */
async function makeProject(
  project: CodeProject,
  projects: string,
): Promise<string> {
  const { url, id } = project;
  await mkdir(projects, { recursive: true });
  const folder = join(await mkdtemp(join(projects, '.making-')), 'project');
  const key = keyOf(project);
  const known = url === null ? [] : addressesOf(url);
  const web = url === null ? null : await gitlabWebAddressOf(url);
  // First: the other may be an SSH this machine waits minutes for in vain.
  const addresses = new Set([...(web === null ? [] : [web]), ...known]);
  for (const address of addresses) {
    const cloned = await runGit(['clone', '-q', '--', address, folder], {
      cwd: dirname(folder),
      env: AT_ORIGIN,
      timeoutMs: CLONE_TIMEOUT_MS,
    }).then(
      () => true,
      () => false,
    );
    if (cloned) {
      if (repositoryKeyOf(address) !== key) {
        await runGit(['config', MADE_FROM, key], { cwd: folder });
      }
      return folder;
    }
    await rm(folder, { recursive: true, force: true });
  }
  await runGit(['init', '-q', '--', folder], { cwd: dirname(folder) });
  await runGit(['config', MADE_FROM, id], { cwd: folder });
  if (url !== null) {
    await runGit(['remote', 'add', 'origin', url], { cwd: folder });
  }
  return folder;
}
