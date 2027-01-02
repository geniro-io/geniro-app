import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';

import type { OwnEntry, OwnRoot } from '../../agents/adapters/own-files';
import { isSensitivePath } from '../../agents/utils/sensitive-path';

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_FILES = 2_000;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
/** Links can make a tree far larger than what it may send. */
const MAX_VISITS = 20_000;
/** Folders of other programs' keys a link may not lead into. */
const SECRET_FOLDERS = new Set(['.aws', 'Keychains']);

/** Login and token files by names `isSensitivePath` does not hold. */
const SECRET_NAME =
  /^(id_.*|auth.*\.json|\.claude\.json|\.?token|tokens?\.json|.*\.token|oauth\.json|secrets\.json)$/i;
/** Kept by tools, and made anew by them. */
const TOOL_FOLDERS = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  'cache',
  'caches',
]);
/** Nothing the user wrote, and nothing to tell them of. */
const JUNK_NAMES = new Set(['.DS_Store']);

export type LeftWhy = 'secret' | 'tool' | 'big' | 'cap' | 'link' | 'unreadable';

export interface OwnFile {
  /** `<root id>/<path below the root>`, as it stands on the wire. */
  key: string;
  /** The path as the user knows it. */
  shown: string;
  entry: OwnEntry;
  data: Buffer;
  exec: boolean;
  mark: string;
}

export interface OwnTree {
  files: OwnFile[];
  /** What stays on this Mac, by why, as the user knows it. */
  left: Map<LeftWhy, string[]>;
  /** Is it here without being sent: nothing of it may be taken for deleted. */
  holds(key: string): boolean;
}

export function fileMark(data: Buffer, exec: boolean): string {
  return createHash('sha256')
    .update(data)
    .update(exec ? 'x' : '')
    .digest('hex')
    .slice(0, 32);
}

/** Never travels in either direction, whatever folder it is in. */
export function neverTravels(
  path: string,
  folder = false,
): 'secret' | 'tool' | null {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';
  if (
    isSensitivePath(path.split('/').join(sep)) ||
    (!folder && SECRET_NAME.test(name))
  ) {
    return 'secret';
  }
  return segments.some((segment) => TOOL_FOLDERS.has(segment)) ? 'tool' : null;
}

/** The user's own files under `roots`, links followed by what they hold, within `home`. */
export async function collectOwn(
  roots: readonly OwnRoot[],
  home: string,
): Promise<OwnTree> {
  const collector = new Collector(home, await realOf(home));
  const walked = new Set<string>();
  for (const root of roots) {
    const within = [collector.homeFolder, await realOf(root.dir)];
    for (const entry of root.entries) {
      // A folder two CLIs share is walked, and named, once.
      if (!walked.has(`${root.id}/${entry.path}`)) {
        walked.add(`${root.id}/${entry.path}`);
        await collector.visit({ root, entry, within }, entry.path, new Set());
      }
    }
  }
  return collector.tree();
}

interface Place {
  root: OwnRoot;
  entry: OwnEntry;
  /** Folders a link may lead into. */
  within: readonly string[];
}

class Collector {
  private readonly files: OwnFile[] = [];
  private readonly left = new Map<LeftWhy, string[]>();
  private readonly held: string[] = [];
  private total = 0;
  private visits = 0;

  constructor(
    private readonly home: string,
    readonly homeFolder: string,
  ) {}

  tree(): OwnTree {
    return {
      files: this.files,
      left: this.left,
      holds: (key) =>
        this.held.some((path) => key === path || key.startsWith(`${path}/`)),
    };
  }

  async visit(
    place: Place,
    path: string,
    above: ReadonlySet<string>,
  ): Promise<void> {
    const { root, entry, within } = place;
    const key = `${root.id}/${path}`;
    if (JUNK_NAMES.has(basename(path))) {
      return;
    }
    const full = join(root.dir, path);
    const leave = (why: LeftWhy): void => {
      this.left.set(why, [...(this.left.get(why) ?? []), this.shown(full)]);
      this.held.push(key);
    };
    if (++this.visits > MAX_VISITS) {
      leave('cap');
      return;
    }
    try {
      let info: Stats = await lstat(full);
      let real = full;
      if (info.isSymbolicLink()) {
        real = await realpath(full);
        // A folder that holds the CLI's own one would bring all of it along.
        if (
          !within.some((folder) => isWithin(folder, real)) ||
          isWithin(real, within[1]!)
        ) {
          leave('link');
          return;
        }
        if (
          neverTravels(real) === 'secret' ||
          real.split(sep).some((segment) => SECRET_FOLDERS.has(segment))
        ) {
          leave('secret');
          return;
        }
        info = await stat(real);
      }
      const never = neverTravels(path, info.isDirectory());
      if (never !== null) {
        leave(never);
        return;
      }
      if (info.isDirectory()) {
        if (entry.kind !== 'tree') {
          return;
        }
        const folder = await realpath(full);
        if (above.has(folder)) {
          leave('link');
          return;
        }
        const inside = new Set([...above, folder]);
        for (const name of (await readdir(full)).toSorted()) {
          if (path !== entry.path || !entry.vendor?.includes(name)) {
            await this.visit(place, `${path}/${name}`, inside);
          }
        }
        return;
      }
      if (!info.isFile() || (entry.kind === 'tree' && path === entry.path)) {
        return;
      }
      if (info.size > MAX_FILE_BYTES) {
        leave('big');
        return;
      }
      if (
        this.files.length >= MAX_FILES ||
        this.total + info.size > MAX_TOTAL_BYTES
      ) {
        leave('cap');
        return;
      }
      const data = await readFile(real);
      const exec = (info.mode & 0o111) !== 0;
      this.total += data.length;
      this.files.push({
        key,
        shown: this.shown(full),
        entry,
        data,
        exec,
        mark: fileMark(data, exec),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        leave('unreadable');
      }
    }
  }

  private shown(path: string): string {
    return isWithin(this.home, path) ? `~/${relative(this.home, path)}` : path;
  }
}

export function isWithin(folder: string, path: string): boolean {
  return path === folder || path.startsWith(`${folder}${sep}`);
}

async function realOf(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}
