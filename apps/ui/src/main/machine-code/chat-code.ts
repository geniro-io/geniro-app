import { existsSync } from 'node:fs';
import {
  appendFile,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { chatSettingsFiles, chatWorktreePath } from '../worktree-service';
import { askGit, runGit } from './code-git';
import { snapshotOf } from './code-snapshot';
import {
  codeFolderOf,
  CodeStore,
  keyRefusalOf,
  takeBundle,
} from './code-store';
import {
  type Packed,
  packSchema,
  pieceSchema,
  readPieceSchema,
} from './code-wire';
import { codeDir, forgetOldCode, putPiece, readPiece } from './pieces';

/** What the machine a chat works on does with its code, asked by the Geniro the chat was started in. */

const PACK = 'pack';
const HISTORIES = 500;

/** One piece of what that Geniro sends for the chat. */
export async function putChatCode(input: unknown): Promise<void> {
  const { runId, part, offset, data } = pieceSchema.parse(input);
  if (offset === 0) {
    await forgetOldCode();
  }
  await putPiece(codeDir(runId), part, offset, Buffer.from(data, 'base64'));
}

/** Which of the commits this project has, and the ends of its own histories: nothing before either is sent. */
export async function commitsOf(
  folder: string,
  wanted: readonly string[],
): Promise<{ missing: boolean; have: string[] }> {
  const [ends, types] = await Promise.all([
    askGit(
      [
        'for-each-ref',
        '--sort=-committerdate',
        `--count=${HISTORIES}`,
        '--format=%(objectname) %(objecttype)',
        'refs/heads',
        'refs/remotes',
        'refs/geniro',
      ],
      { cwd: folder },
    ),
    runGit(['cat-file', '--batch-check=%(objecttype)'], {
      cwd: folder,
      input: `${wanted.join('\n')}\n`,
    }),
  ]);
  const known = types.split('\n');
  const held = await wholeAmong(
    folder,
    wanted.filter((_commit, at) => known[at] === 'commit'),
  );
  return {
    missing: held.length < wanted.length,
    have: [
      ...new Set([
        ...held,
        ...(ends ?? '')
          .split('\n')
          .filter((line) => line.endsWith(' commit'))
          .map((line) => line.slice(0, line.indexOf(' '))),
      ]),
    ],
  };
}

/**
 * Those of `commits` that stand here with all that is before them: a refused
 * import leaves its objects behind, with the history they were cut from gone.
 */
async function wholeAmong(
  folder: string,
  commits: readonly string[],
): Promise<readonly string[]> {
  const isWhole = (some: readonly string[]) =>
    runGit(['rev-list', '--quiet', ...some, '--not', '--all'], {
      cwd: folder,
    }).then(
      () => true,
      () => false,
    );
  if (commits.length === 0 || (await isWhole(commits))) {
    return commits;
  }
  const whole: string[] = [];
  for (const commit of commits) {
    if (await isWhole([commit])) {
      whole.push(commit);
    }
  }
  return whole;
}

/**
 * Files what was sent in the project, and keeps where the chat starts from under
 * a name git never drops. Answers how to take back what this call added.
 */
export async function takeChatCode(
  folder: string,
  runId: string,
  {
    head,
    work,
    isSent,
    shallow,
  }: {
    head: string;
    work: string | null;
    isSent: boolean;
    shallow: readonly string[];
  },
): Promise<() => Promise<void>> {
  const before = await refsOf(folder, runId);
  let uncut = () => Promise.resolve();
  const takeBack = async (): Promise<void> => {
    for (const ref of (await refsOf(folder, runId)).keys()) {
      const was = before.get(ref);
      await runGit(
        ['update-ref', ...(was === undefined ? ['-d', ref] : [ref, was])],
        { cwd: folder },
      );
    }
    // Only now: these refs stand on the history the cut made whole.
    await uncut();
  };
  try {
    if (isSent) {
      uncut = await cutHistory(folder, shallow);
      await takeBundle(folder, join(codeDir(runId), 'code'), `chats/${runId}`);
    }
    for (const [name, commit] of Object.entries({ head, work })) {
      if (commit !== null) {
        await runGit(
          ['update-ref', `refs/geniro/chats/${runId}/${name}`, commit],
          { cwd: folder },
        );
      }
    }
  } catch (error) {
    await takeBack();
    throw error;
  }
  return takeBack;
}

async function refsOf(
  folder: string,
  runId: string,
): Promise<Map<string, string>> {
  const listed = await runGit(
    [
      'for-each-ref',
      '--format=%(refname) %(objectname)',
      `refs/geniro/chats/${runId}/`,
    ],
    { cwd: folder },
  );
  return new Map(
    listed
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.split(' ') as [string, string]),
  );
}

/**
 * A history that begins in the middle is whole to git only when it is told
 * where. A commit this project has is never named: that would hide what stands
 * before it from every folder of the project. Answers how to take the cut back.
 */
async function cutHistory(
  folder: string,
  shallow: readonly string[],
): Promise<() => Promise<void>> {
  const nothing = () => Promise.resolve();
  if (shallow.length === 0) {
    return nothing;
  }
  const { have } = await commitsOf(folder, shallow);
  const path = await askGit(
    ['rev-parse', '--path-format=absolute', '--git-path', 'shallow'],
    { cwd: folder },
  );
  if (path === null) {
    return nothing;
  }
  const lines = async (): Promise<string[]> =>
    existsSync(path)
      ? (await readFile(path, 'utf8')).split('\n').filter((line) => line !== '')
      : [];
  const known = new Set([...have, ...(await lines())]);
  const more = shallow.filter((commit) => !known.has(commit));
  if (more.length === 0) {
    return nothing;
  }
  await appendFile(path, more.map((commit) => `${commit}\n`).join(''));
  return async () => {
    // A commit something still stands on, a chat's branch already made, keeps its cut.
    const held = await Promise.all(
      more.map((commit) =>
        askGit(['for-each-ref', '--count=1', `--contains=${commit}`], {
          cwd: folder,
        }),
      ),
    );
    const gone = more.filter((_commit, at) => held[at] === null);
    const left = (await lines()).filter((commit) => !gone.includes(commit));
    await (left.length === 0
      ? rm(path, { force: true })
      : writeFile(path, left.map((commit) => `${commit}\n`).join('')));
  };
}

/** Puts what the chat's folder holds now into one file, without what the other side has. */
export async function packChat(input: unknown): Promise<Packed> {
  const { runId, have } = packSchema.parse(input);
  const path = chatWorktreePath(runId);
  if (!existsSync(path)) {
    throw new Error(
      'The folder of this chat was put away there. Bring the chat back from the archive first',
    );
  }
  const folder = await codeFolderOf(path);
  const dir = codeDir(runId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const store = await CodeStore.open(join(dir, 'store.git'), folder);
  try {
    const settings = new Set(chatSettingsFiles(runId));
    const keyRefusal = keyRefusalOf(folder.root);
    const { head, work, nested, local } = await snapshotOf(folder, store, [
      ...settings,
    ]);
    const ref = `refs/geniro/chats/${runId}/`;
    const start =
      (await askGit(['rev-parse', '--verify', '-q', `${ref}work`], {
        cwd: path,
      })) ??
      (await askGit(['rev-parse', '--verify', '-q', `${ref}head`], {
        cwd: path,
      }));
    if (head === null || start === null) {
      throw new Error('git there does not know what this chat started from');
    }
    const tip = work ?? head;
    const file = join(dir, PACK);
    const packed = await store.bundle(
      file,
      { tip, start },
      await store.knows(have),
      (path) =>
        settings.has(path)
          ? `The agent committed ${path}, which holds settings and keys you let go along with this chat alone. Nothing was brought. Ask it to take that file out of its commits, then bring the work again`
          : keyRefusal(path),
    );
    return {
      head,
      tip,
      start,
      bytes: packed.size > 0 ? (await stat(file)).size : 0,
      nested,
      local,
    };
  } finally {
    await rm(store.dir, { recursive: true, force: true });
  }
}

export async function readChatCode(input: unknown): Promise<string> {
  const { runId, offset } = readPieceSchema.parse(input);
  const path = join(codeDir(runId), PACK);
  const piece = await readPiece(path, offset);
  if (offset + piece.length >= (await stat(path)).size) {
    await rm(codeDir(runId), { recursive: true, force: true });
  }
  return piece.toString('base64');
}
