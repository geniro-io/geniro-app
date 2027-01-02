import { existsSync, realpathSync, statSync } from 'node:fs';
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { READ_CONFIG } from '../git-safe-config';
import { neverSentOf } from '../key-files';
import { askGit, OWN_NAME, runGit, splitZ } from './code-git';

/** The user's folder as git sees it. */
export interface CodeFolder {
  /** The checkout's top; the folder itself outside a repository. */
  root: string;
  /** Where in it the folder is; empty for its top. */
  inside: string;
  /** Null outside a repository. */
  repository: {
    /** Shared by every worktree of the repository. */
    commonDir: string;
    objects: string;
    index: string;
    head: string | null;
  } | null;
}

export async function codeFolderOf(folder: string): Promise<CodeFolder> {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) {
    throw new Error(`${folder} is not there any more`);
  }
  const ask = (...args: string[]) =>
    askGit(args, { cwd: folder, config: READ_CONFIG });
  const [root, commonDir, objects, index] = await Promise.all([
    ask('rev-parse', '--show-toplevel'),
    ask('rev-parse', '--path-format=absolute', '--git-common-dir'),
    ask('rev-parse', '--path-format=absolute', '--git-path', 'objects'),
    ask('rev-parse', '--path-format=absolute', '--git-path', 'index'),
  ]);
  if (
    root === null ||
    commonDir === null ||
    objects === null ||
    index === null
  ) {
    return { root: folder, inside: '', repository: null };
  }
  const [inside, head] = await Promise.all([
    ask('rev-parse', '--show-prefix'),
    ask('rev-parse', '--verify', '--quiet', 'HEAD^{commit}'),
  ]);
  return {
    root,
    inside: (inside ?? '').replace(/\/+$/u, ''),
    repository: { commonDir, objects, index, head },
  };
}

/** Tells the very folder and repository from others that come to stand at the same path. */
export function checkoutIdOf({ root, inside, repository }: CodeFolder): string {
  return [
    ...[root, ...(repository === null ? [] : [repository.commonDir])].map(
      (path) => statSync(path, { bigint: true }).ino,
    ),
    ...(inside === '' ? [] : [inside]),
  ].join(':');
}

/** Whether the folder a chat was started in is still the same one in that checkout, not a link to another. */
export function leadsInto({ root, inside }: CodeFolder, folder: string) {
  return realpathSync(folder) === join(realpathSync(root), inside);
}

/** The project's own folder, whichever of its worktrees was named: one answer about its files serves them all. */
export function projectRootOf({ root, repository }: CodeFolder): string {
  return repository !== null && basename(repository.commonDir) === '.git'
    ? dirname(repository.commonDir)
    : root;
}

/** Why commits that hold a path go to no other computer, or null where they may. */
export function keyRefusalOf(root: string): (path: string) => string | null {
  const isNeverSent = neverSentOf(root);
  return (path) =>
    isNeverSent(path)
      ? `${path} is a file with a sign-in or a key, and the commits here hold it. Geniro does not send such files to another computer. Take it out of git’s history first`
      : null;
}

/**
 * A bare repository of Geniro's own beside the user's. It reads the user's
 * objects and every new one is written here, so nothing in the user's
 * repository changes and nothing its config names is run.
 */
export class CodeStore {
  private constructor(readonly dir: string) {}

  static async open(
    dir: string,
    { repository }: CodeFolder,
  ): Promise<CodeStore> {
    const store = new CodeStore(dir);
    if (!existsSync(join(dir, 'HEAD'))) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await runGit(['init', '-q', '--bare', '--template=', dir], { cwd: dir });
      await store.git(['config', 'gc.auto', '0']);
    }
    await mkdir(join(dir, 'objects', 'info'), { recursive: true });
    if (repository !== null) {
      await writeFile(
        join(dir, 'objects', 'info', 'alternates'),
        `${repository.objects}\n`,
      );
      const shallow = join(repository.commonDir, 'shallow');
      if (existsSync(shallow)) {
        await copyFile(shallow, join(dir, 'shallow'));
      }
    }
    return store;
  }

  git(
    args: readonly string[],
    {
      input,
      env,
      answers,
    }: {
      input?: string;
      env?: Readonly<Record<string, string>>;
      answers?: readonly number[];
    } = {},
  ): Promise<string> {
    return runGit(args, {
      cwd: this.dir,
      env: { GIT_DIR: this.dir, ...OWN_NAME, ...env },
      ...(input === undefined ? {} : { input }),
      ...(answers === undefined ? {} : { answers }),
    });
  }

  async ask(...args: string[]): Promise<string | null> {
    const said = await this.git(args).catch(() => '');
    return said.trim() === '' ? null : said.trim();
  }

  treeOf(commit: string): Promise<string> {
    return this.git(['rev-parse', '--verify', `${commit}^{tree}`]).then(
      (said) => said.trim(),
    );
  }

  async commit(
    tree: string,
    parent: string | null,
    message: string,
    env?: Readonly<Record<string, string>>,
  ): Promise<string> {
    const made = await this.git(
      [
        'commit-tree',
        ...(parent === null ? [] : ['-p', parent]),
        '-m',
        message,
        tree,
      ],
      env === undefined ? {} : { env },
    );
    return made.trim();
  }

  /** Those of the commits this repository or the user's has. */
  async knows(commits: readonly string[]): Promise<string[]> {
    if (commits.length === 0) {
      return [];
    }
    const said = await this.git(['cat-file', '--batch-check=%(objecttype)'], {
      input: `${commits.join('\n')}\n`,
    });
    const types = said.split('\n');
    return commits.filter((_commit, at) => types[at] === 'commit');
  }

  /**
   * One file with everything `refs` (a name each, under refs/geniro/) need
   * beside `have`, and the commits it holds; none when the other side has it
   * all. A bundle takes whole commits along, so none is made where `refusal`
   * has words for a path they hold.
   */
  async bundle(
    file: string,
    refs: Readonly<Record<string, string>>,
    have: readonly string[],
    refusal: (path: string) => string | null,
  ): Promise<ReadonlySet<string>> {
    const names: string[] = [];
    for (const [name, commit] of Object.entries(refs)) {
      names.push(`refs/geniro/${name}`);
      await this.git(['update-ref', `refs/geniro/${name}`, commit]);
    }
    const input = [...names, ...have.map((commit) => `^${commit}`), ''].join(
      '\n',
    );
    const missing = await this.git(['rev-list', '--stdin'], { input });
    const packed = new Set(missing.split('\n').filter((line) => line !== ''));
    if (packed.size === 0) {
      return packed;
    }
    for (const path of new Set(splitZ(await this.pathsIn(missing)))) {
      const why = refusal(path);
      if (why !== null) {
        throw new Error(why);
      }
    }
    await this.git(['bundle', 'create', '-q', file, '--stdin'], { input });
    return packed;
  }

  /** Every path the commits put a file at. An object is one however many names it has, so objects are not asked. */
  private pathsIn(commits: string): Promise<string> {
    return this.git(
      [
        'diff-tree',
        '--stdin',
        '--root',
        '-r',
        '-c',
        '--no-commit-id',
        '--no-renames',
        '--diff-filter=d',
        '--name-only',
        '-z',
      ],
      { input: commits },
    );
  }
}

/** Puts what a bundle brought under `refs/geniro/<place>/` of the repository in `cwd`. */
export function takeBundle(
  cwd: string,
  file: string,
  place: string,
  env: Readonly<Record<string, string>> = {},
): Promise<string> {
  return runGit(
    [
      'fetch',
      '--quiet',
      '--no-tags',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      '--no-recurse-submodules',
      file,
      `+refs/geniro/*:refs/geniro/${place}/*`,
    ],
    { cwd, config: ['-c', 'protocol.file.allow=always'], env },
  );
}
