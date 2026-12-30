import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CHANGE_TEXTS_MAX,
  type GitChange,
  type GitChanges,
} from '../../shared/contracts';
import { shellQuote } from '../../shared/shell-quote';
import {
  type ListedFile,
  readChangesSince,
  readChangeTexts,
} from '../git-changes';

export function makeRepoDir(): string {
  return mkdtempSync(join(tmpdir(), 'geniro-changes-'));
}

export function removeRepoDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function runGit(dir: string, args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
}

/** A repo on `main` with one commit, and that commit's sha. */
export function initGitRepo(dir: string): string {
  execFileSync('git', ['init', '-b', 'main', '-q', dir], { cwd: tmpdir() });
  runGit(dir, ['config', 'user.email', 'test@example.com']);
  runGit(dir, ['config', 'user.name', 'Test']);
  writeFileSync(join(dir, 'README.md'), 'hello\n');
  runGit(dir, ['add', '.']);
  runGit(dir, ['commit', '-q', '-m', 'init']);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

/** A bare repository standing in for GitHub, wired up as `origin`. */
export function addBareOrigin(dir: string): string {
  const remote = mkdtempSync(join(tmpdir(), 'geniro-origin-'));
  execFileSync('git', ['init', '--bare', '-q', remote], { cwd: tmpdir() });
  runGit(dir, ['remote', 'add', 'origin', remote]);
  return remote;
}

export function commitFileIn(
  dir: string,
  name: string,
  text: string,
  message: string,
): string {
  writeFileSync(join(dir, name), text);
  runGit(dir, ['add', '.']);
  runGit(dir, ['commit', '-q', '-m', message]);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

export interface GitShim {
  /** Every `git` call so far, as its arguments joined by spaces, in the order the calls began. */
  calls: () => string[];
  /** The most `git diff` calls (not `--no-index`) that were running at once. */
  peakDiffs: () => number;
}

/**
 * Runs `body` with a shell script as the first `git` on PATH. The script reaches
 * the git behind it as `realGit`, under the PATH without the script: that git may
 * be a wrapper that looks up the next `git` on PATH, as Geniro's kill guard does.
 */
export async function withFakeGit<T>(
  script: (bin: string, realGit: string) => string[],
  body: (bin: string) => Promise<T>,
): Promise<T> {
  const bin = mkdtempSync(join(tmpdir(), 'geniro-git-shim-'));
  const realGit = execFileSync('sh', ['-c', 'command -v git'], {
    encoding: 'utf8',
  }).trim();
  const path = process.env.PATH ?? '';
  writeFileSync(
    join(bin, 'git'),
    [
      '#!/bin/sh',
      `PATH=${shellQuote(path)}`,
      ...script(bin, shellQuote(realGit)),
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  process.env.PATH = `${bin}:${path}`;
  try {
    return await body(bin);
  } finally {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  }
}

/**
 * Runs `body` with a `git` ahead of the real one on PATH that logs each call,
 * and holds a tracked `git diff` for `holdDiffSeconds` so that overlapping
 * reads overlap measurably.
 */
export async function withGitShim<T>(
  body: (shim: GitShim) => Promise<T>,
  holdDiffSeconds = 0,
): Promise<T> {
  return withFakeGit(
    (bin, realGit) => [
      `dir="${bin}"`,
      'echo "$*" >> "$dir/calls.log"',
      'tracked=',
      'for arg in "$@"; do',
      '  case "$arg" in diff) tracked=1;; --no-index) tracked=;; esac',
      'done',
      'if [ -n "$tracked" ]; then',
      '  : > "$dir/live.$$"',
      '  ls "$dir" | grep -c "^live[.]" >> "$dir/peak.log"',
      `  sleep ${holdDiffSeconds}`,
      `  ${realGit} "$@"`,
      '  status=$?',
      '  rm -f "$dir/live.$$"',
      '  exit $status',
      'fi',
      `exec ${realGit} "$@"`,
    ],
    (bin) => {
      const read = (name: string): string[] => {
        try {
          return readFileSync(join(bin, name), 'utf8')
            .split('\n')
            .filter(Boolean);
        } catch {
          return [];
        }
      };
      return body({
        calls: () => read('calls.log'),
        peakDiffs: () => Math.max(0, ...read('peak.log').map(Number)),
      });
    },
  );
}

/** A folder's changes with every file's text, as the review screen has them once each was drawn. */
export async function readWithTexts(
  ...args: Parameters<typeof readChangesSince>
): Promise<Omit<GitChanges, 'changes'> & { changes: TextedChange[] }> {
  const read = await readChangesSince(...args);
  const changes: TextedChange[] = [];
  for (let at = 0; at < read.changes.length; at += CHANGE_TEXTS_MAX) {
    let files = read.changes.slice(at, at + CHANGE_TEXTS_MAX);
    while (files.length > 0) {
      const texts = await readChangeTexts(
        args[0],
        read.baseSha!,
        files.map(listedFile),
      );
      const later = files.filter(
        (_, index) => texts[index]!.unread === 'later',
      );
      changes.push(
        ...files.flatMap((file, index) => {
          const { diff, unread } = texts[index]!;
          if (diff === undefined && unread !== 'later') {
            throw new Error(`no text of ${file.path}: ${unread}`);
          }
          return diff === undefined ? [] : [{ ...file, diff }];
        }),
      );
      files = later;
    }
  }
  return { ...read, changes };
}

type TextedChange = GitChange & { diff: string | null };

/** A listed change as its text is asked for. */
export const listedFile = (change: GitChange): ListedFile => ({
  path: change.path,
  oldPath: change.oldPath,
  status: change.status,
  hash: change.hash!,
});
