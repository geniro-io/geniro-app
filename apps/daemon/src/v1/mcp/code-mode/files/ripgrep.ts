import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

import type { ProcessRegistry } from '../../../agents/services/process-registry';
import { runManagedCommand } from '../../../agents/utils/managed-command';
import type { FileListing } from './walk-files';

/**
 * What ripgrep is told so it lists exactly what `walkFiles` walks: hidden
 * files in, a repository's `.git` out, `.gitignore` files only (no global
 * excludes, `.git/info/exclude`, `.ignore` or `.rgignore`), and no config
 * file of the user's to change any of that.
 */
const RIPGREP_FLAGS = [
  '--no-config',
  '--hidden',
  '--glob',
  '!.git',
  '--no-ignore-global',
  '--no-ignore-exclude',
  '--no-ignore-dot',
  '--no-messages',
];

const RIPGREP_TIMEOUT_MS = 20_000;
const RIPGREP_MAX_OUTPUT_CHARS = 8 * 1024 * 1024;

export interface RipgrepRun {
  processes: ProcessRegistry;
  signal: AbortSignal;
}

export interface RipgrepMatch {
  file: string;
  line: number;
  text: string;
}

const located = new Map<string, Promise<string | null>>();

/** `rg` on the daemon's PATH, looked up once per PATH; null when there is none. */
export function findRipgrep(
  path: string = process.env.PATH ?? '',
): Promise<string | null> {
  let found = located.get(path);
  if (found === undefined) {
    found = locate(path);
    located.set(path, found);
  }
  return found;
}

async function locate(path: string): Promise<string | null> {
  for (const dir of path.split(delimiter)) {
    if (dir === '') {
      continue;
    }
    const candidate = join(dir, 'rg');
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) {
        return candidate;
      }
    } catch {
      continue;
    }
  }
  return null;
}

/** `rg --files` under `base`; null when ripgrep failed, so the caller walks instead. */
export async function ripgrepFiles(
  rg: string,
  base: string,
  maxFiles: number,
  run: RipgrepRun,
): Promise<FileListing | null> {
  const output = await ripgrep(rg, base, ['--files', '--null', '.'], run);
  if (output === null) {
    return null;
  }
  const listed = output.text
    .split('\0')
    .filter((path) => path !== '')
    .map(withoutDotSlash);
  const kept = output.cut ? listed.slice(0, -1) : listed;
  kept.sort();
  return {
    files: kept.slice(0, maxFiles),
    truncated: output.cut || kept.length > maxFiles,
  };
}

/**
 * Lines matching `pattern` under `base`, in path order; null when ripgrep
 * failed or refused the pattern. Takes no `--glob` of the caller's: ripgrep
 * lets an included glob override `.gitignore`, so the caller filters instead.
 */
export async function ripgrepSearch(
  rg: string,
  base: string,
  query: {
    pattern: string;
    ignoreCase: boolean;
    maxFileBytes: number;
  },
  run: RipgrepRun,
): Promise<{ matches: RipgrepMatch[]; cut: boolean } | null> {
  const output = await ripgrep(
    rg,
    base,
    [
      '--null',
      '--line-number',
      '--no-heading',
      '--with-filename',
      '--color',
      'never',
      '--sort',
      'path',
      '--max-filesize',
      String(query.maxFileBytes),
      ...(query.ignoreCase ? ['--ignore-case'] : []),
      '--regexp',
      query.pattern,
      '.',
    ],
    run,
  );
  if (output === null) {
    return null;
  }
  const lines = output.text.split('\n').filter((line) => line !== '');
  const kept = output.cut ? lines.slice(0, -1) : lines;
  const matches: RipgrepMatch[] = [];
  for (const line of kept) {
    const nul = line.indexOf('\0');
    const colon = line.indexOf(':', nul + 1);
    if (nul === -1 || colon === -1) {
      continue;
    }
    matches.push({
      file: withoutDotSlash(line.slice(0, nul)),
      line: Number(line.slice(nul + 1, colon)),
      text: line.slice(colon + 1).replace(/\r$/, ''),
    });
  }
  return { matches, cut: output.cut };
}

async function ripgrep(
  rg: string,
  base: string,
  args: string[],
  run: RipgrepRun,
): Promise<{ text: string; cut: boolean } | null> {
  const result = await runManagedCommand({
    label: 'code-mode:rg',
    command: rg,
    args: [...RIPGREP_FLAGS, ...args],
    cwd: base,
    timeoutMs: RIPGREP_TIMEOUT_MS,
    processes: run.processes,
    maxOutputChars: RIPGREP_MAX_OUTPUT_CHARS,
    signal: run.signal,
  });
  // 1 is "found nothing"; 2, a timeout or a kill leave the answer to the walk.
  if (
    result.spawnError !== undefined ||
    result.timedOut ||
    (result.code !== 0 && result.code !== 1)
  ) {
    return null;
  }
  return {
    text: result.stdout,
    cut: result.stdout.length >= RIPGREP_MAX_OUTPUT_CHARS,
  };
}

function withoutDotSlash(path: string): string {
  return path.startsWith('./') ? path.slice(2) : path;
}
