import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import ignore, { type Ignore } from 'ignore';

import { worktreeRootOf } from '../../../agents/utils/read-roots';
import { ScriptCapabilityError } from '../script-capability';

/** Files under one folder, relative to it with `/` separators, sorted. */
export interface FileListing {
  files: string[];
  /** Set when there were more than the listing keeps. */
  truncated: boolean;
}

interface IgnoreFile {
  base: string;
  rules: Ignore;
}

/** Never listed: a repository's own store, whether a folder or a linked worktree's pointer file. */
export const SKIPPED_NAME = '.git';

export function posixPath(path: string): string {
  return sep === '/' ? path : path.split(sep).join('/');
}

/**
 * Every file under `base` that git would not ignore, hidden ones included —
 * the set `rg --files` lists with the flags `ripgrep.ts` passes: inside a
 * repository each `.gitignore` from its root down applies, outside one none
 * does; symlinks are not followed or listed.
 */
export async function walkFiles(
  base: string,
  maxFiles: number,
  signal: AbortSignal,
): Promise<FileListing> {
  const repositoryRoot = await worktreeRootOf(base);
  const inherited =
    repositoryRoot === null
      ? null
      : await ignoreFilesDown(repositoryRoot, base);
  const files: string[] = [];
  const stack: { dir: string; rules: IgnoreFile[] | null }[] = [
    { dir: base, rules: inherited },
  ];
  while (stack.length > 0) {
    if (signal.aborted) {
      throw new ScriptCapabilityError('the script was stopped');
    }
    const { dir, rules } = stack.pop() as (typeof stack)[number];
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    for (const entry of entries) {
      if (entry.name === SKIPPED_NAME || entry.isSymbolicLink()) {
        continue;
      }
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (rules === null || !isIgnored(rules, path, true)) {
          stack.push({
            dir: path,
            rules:
              rules === null ? null : [...rules, ...(await ignoreFileOf(path))],
          });
        }
      } else if (
        entry.isFile() &&
        (rules === null || !isIgnored(rules, path, false))
      ) {
        if (files.length === maxFiles) {
          return { files: files.sort(), truncated: true };
        }
        files.push(posixPath(relative(base, path)));
      }
    }
  }
  return { files: files.sort(), truncated: false };
}

/** The `.gitignore` files of `from` and every folder down to `to`, outermost first. */
async function ignoreFilesDown(
  from: string,
  to: string,
): Promise<IgnoreFile[]> {
  const chain: string[] = [];
  for (let dir = to; ; dir = dirname(dir)) {
    chain.unshift(dir);
    if (dir === from || dirname(dir) === dir) {
      break;
    }
  }
  const found = await Promise.all(chain.map(ignoreFileOf));
  return found.flat();
}

async function ignoreFileOf(dir: string): Promise<IgnoreFile[]> {
  const text = await readFile(join(dir, '.gitignore'), 'utf8').catch(
    () => null,
  );
  return text === null ? [] : [{ base: dir, rules: ignore().add(text) }];
}

/** The deepest `.gitignore` with a rule for the path decides, as git reads them. */
function isIgnored(
  rules: readonly IgnoreFile[],
  path: string,
  dir: boolean,
): boolean {
  for (let at = rules.length - 1; at >= 0; at -= 1) {
    const file = rules[at] as IgnoreFile;
    const test = file.rules.test(
      `${posixPath(relative(file.base, path))}${dir ? '/' : ''}`,
    );
    if (test.ignored) {
      return true;
    }
    if (test.unignored) {
      return false;
    }
  }
  return false;
}
