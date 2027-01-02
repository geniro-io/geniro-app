import { execFile } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { session } from 'electron';

import type {
  AppStorageEntry,
  AppStorageUsage,
  StorageWorktree,
} from '../shared/contracts';
import { SPEECH_MODEL_DIR_NAME } from '../shared/dictation';
import { SEARCH_MODEL_DIR_NAME } from '../shared/search-model';
import { PARTITION_DIR_PREFIX } from './browser/browser-sessions';
import { BROWSER_TABS_DIR_NAME } from './browser/browser-tab-store';
import {
  readFireRegistry,
  readRegistry,
  WORKTREES_DIR_NAME,
} from './worktree-service';

const execFileAsync = promisify(execFile);

const PARTITIONS_DIR_NAME = 'Partitions';

export const BROWSER_DATA_LABEL = 'Browser data';

/** A full walk of a dozen checkouts with their `node_modules` takes seconds. */
const DU_TIMEOUT_MS = 120_000;

/** Chromium's caches under the profile: rebuilt on demand, never user data. */
export const BROWSER_CACHE_DIRS: readonly string[] = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GraphiteDawnCache',
  'GPUPersistentCache',
];

/** The two of them a running app can empty: `clearCache` and `clearCodeCaches`. */
export const CLEARABLE_BROWSER_CACHE_DIRS: readonly string[] = [
  'Cache',
  'Code Cache',
];

/**
 * Allocated size of each path under `root`, through `du`, so hard links are
 * counted once across every path and symlinks are not followed. A path `du`
 * gave no size for is left out rather than failing the scan.
 */
export async function measureWithDu(
  root: string,
  paths: readonly string[],
): Promise<Map<string, number>> {
  return (await runDu(root, paths)).sizes;
}

/** What `du` answered, and its complaints: it prints a size for a path it could read only in part. */
async function runDu(
  root: string,
  paths: readonly string[],
  signal?: AbortSignal,
): Promise<{ sizes: Map<string, number>; complaints: string[] }> {
  const sizes = new Map<string, number>();
  if (paths.length === 0) {
    return { sizes, complaints: [] };
  }
  const { stdout, stderr } = await execFileAsync(
    '/usr/bin/du',
    ['-sk', '--', ...paths],
    {
      cwd: root,
      env: { ...process.env, LC_ALL: 'C' },
      timeout: DU_TIMEOUT_MS,
      signal,
      maxBuffer: 4 * 1024 * 1024,
    },
  ).catch((error: unknown) => {
    const answered = error as { stdout?: string; stderr?: string };
    return { stdout: answered.stdout ?? '', stderr: answered.stderr ?? '' };
  });
  const asked = new Set(paths);
  for (const line of stdout.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab <= 0) {
      continue;
    }
    const kilobytes = Number(line.slice(0, tab));
    const path = line.slice(tab + 1);
    if (asked.has(path) && Number.isFinite(kilobytes)) {
      sizes.set(path, kilobytes * 1024);
    }
  }
  return { sizes, complaints: stderr.split('\n') };
}

/** Whether a complaint of `du` is about `path` or something in it. */
function isAbout(complaint: string, path: string): boolean {
  const at = complaint.indexOf(path);
  return (
    at > 0 &&
    /[ ']/.test(complaint.charAt(at - 1)) &&
    /[/:']/.test(complaint.charAt(at + path.length))
  );
}

/**
 * The desktop app's share of the data folder: the names the daemon did not
 * claim (`unclaimed`), each sized but the task worktrees, which are only
 * listed: a dozen checkouts hold over a million files, and nothing else on the
 * page needs to wait for them ({@link countWorktrees}).
 */
export async function readAppStorage(
  root: string,
  unclaimed: readonly string[],
  isFinished: (taskIds: string[]) => Promise<ReadonlySet<string> | null>,
): Promise<AppStorageUsage> {
  const present = new Set(readdirSafe(root));
  const names = unclaimed.filter((name) => present.has(name));
  const worktreeNames = names.includes(WORKTREES_DIR_NAME)
    ? readdirSafe(join(root, WORKTREES_DIR_NAME)).filter(
        (name) => name !== '.DS_Store',
      )
    : [];
  const partitionNames = names.includes(PARTITIONS_DIR_NAME)
    ? readdirSafe(join(root, PARTITIONS_DIR_NAME)).filter(
        (name) => name !== '.DS_Store',
      )
    : [];
  const partitionPath = (name: string): string =>
    `${PARTITIONS_DIR_NAME}/${name}`;
  const sizes = await measureWithDu(root, [
    ...names.filter(
      (name) =>
        name !== WORKTREES_DIR_NAME &&
        (name !== PARTITIONS_DIR_NAME || partitionNames.length === 0),
    ),
    ...partitionNames.map(partitionPath),
  ]);

  const registry = new Map(
    readRegistry().map((row) => [resolve(row.path), row]),
  );
  const taskIds = [...registry.values()].map((row) => row.taskId);
  const finished =
    taskIds.length === 0 ? new Set<string>() : await isFinished(taskIds);
  const fires = new Map(
    readFireRegistry().map((row) => [resolve(row.path), row]),
  );
  const worktrees: StorageWorktree[] = worktreeNames.map((name) => {
    const path = join(root, WORKTREES_DIR_NAME, name);
    const record = registry.get(resolve(path));
    const fire = fires.get(resolve(path));
    return {
      name,
      bytes: null,
      kind: kindOf(path),
      taskId: record?.taskId ?? null,
      fireId: fire?.fireId ?? null,
      branch: headBranchOf(path) ?? record?.branch ?? fire?.branch ?? null,
      cardFinished:
        record === undefined || finished === null
          ? null
          : finished.has(record.taskId),
    };
  });

  const browserCache: AppStorageEntry[] = [];
  const appData: AppStorageEntry[] = [];
  let searchModel: AppStorageEntry | null = null;
  let speechModel: AppStorageEntry | null = null;
  for (const name of names) {
    if (
      name === WORKTREES_DIR_NAME ||
      name === BROWSER_TABS_DIR_NAME ||
      (name === PARTITIONS_DIR_NAME && partitionNames.length > 0)
    ) {
      continue;
    }
    const entry = { name, bytes: sizes.get(name) ?? 0 };
    if (name === SEARCH_MODEL_DIR_NAME) {
      searchModel = entry;
      continue;
    }
    if (name === SPEECH_MODEL_DIR_NAME) {
      speechModel = entry;
      continue;
    }
    (BROWSER_CACHE_DIRS.includes(name) ? browserCache : appData).push(entry);
  }
  appData.push(
    ...browserAndPartitionEntries(partitionNames, partitionPath, sizes),
  );
  return { worktrees, browserCache, appData, searchModel, speechModel };
}

let countUnderWay: AbortController | null = null;

/**
 * The bytes each named entry of the worktrees directory takes. All of them go
 * to one `du`, so a file hard-linked into two worktrees is counted once. A new
 * count stops the one before it: each removed worktree asks for another. One
 * `du` could read only in part is left out, its size being short; a file that
 * went away while it counted takes no space and is no reason to.
 */
export async function countWorktrees(
  root: string,
  names: readonly string[],
): Promise<Record<string, number>> {
  countUnderWay?.abort();
  countUnderWay = new AbortController();
  const { sizes, complaints } = await runDu(
    join(root, WORKTREES_DIR_NAME),
    names,
    countUnderWay.signal,
  );
  const unread = complaints.filter(
    (complaint) => !complaint.endsWith('No such file or directory'),
  );
  return Object.fromEntries(
    [...sizes].filter(
      ([name]) => !unread.some((complaint) => isAbout(complaint, name)),
    ),
  );
}

/**
 * The chats' browser jars (cookies, logins) and open tabs are the user's data, not a cache,
 * so they are one `Browser data` entry in the app data, apart from any other
 * partition Electron keeps.
 */
function browserAndPartitionEntries(
  partitionNames: readonly string[],
  partitionPath: (name: string) => string,
  sizes: ReadonlyMap<string, number>,
): AppStorageEntry[] {
  const total = (names: readonly string[]): number =>
    names.reduce((sum, name) => sum + (sizes.get(partitionPath(name)) ?? 0), 0);
  const isBrowserJar = (name: string): boolean =>
    name.startsWith(PARTITION_DIR_PREFIX);
  const browser = partitionNames.filter(isBrowserJar);
  const others = partitionNames.filter((name) => !isBrowserJar(name));
  const entries: AppStorageEntry[] = [];
  if (others.length > 0) {
    entries.push({ name: PARTITIONS_DIR_NAME, bytes: total(others) });
  }
  const tabs = sizes.get(BROWSER_TABS_DIR_NAME);
  if (browser.length > 0 || tabs !== undefined) {
    entries.push({
      name: BROWSER_DATA_LABEL,
      bytes: total(browser) + (tabs ?? 0),
    });
  }
  return entries;
}

function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

function kindOf(path: string): StorageWorktree['kind'] {
  try {
    const info = lstatSync(path);
    if (!info.isDirectory()) {
      return 'file';
    }
    return lstatSync(join(path, '.git')).isFile() ? 'worktree' : 'folder';
  } catch {
    return 'folder';
  }
}

/** The branch a linked worktree's HEAD names, read from its own files. */
function headBranchOf(path: string): string | null {
  try {
    const pointer = readFileSync(join(path, '.git'), 'utf8').trim();
    if (!pointer.startsWith('gitdir: ')) {
      return null;
    }
    const head = readFileSync(
      join(pointer.slice('gitdir: '.length), 'HEAD'),
      'utf8',
    ).trim();
    return head.startsWith('ref: refs/heads/')
      ? head.slice('ref: refs/heads/'.length)
      : null;
  } catch {
    return null;
  }
}

/**
 * Empty the window's HTTP cache and compiled-script cache — the two a running
 * app can drop; Chromium refills them as pages load. The GPU caches are in use
 * while a window is open and are left alone.
 */
export async function clearBrowserCache(
  root: string,
): Promise<{ freedBytes: number }> {
  const sum = async (): Promise<number> =>
    [
      ...(await measureWithDu(root, CLEARABLE_BROWSER_CACHE_DIRS)).values(),
    ].reduce((total, bytes) => total + bytes, 0);
  const before = await sum();
  await session.defaultSession.clearCache();
  await session.defaultSession.clearCodeCaches({});
  return { freedBytes: Math.max(0, before - (await sum())) };
}
