import { execFile } from 'node:child_process';
import { readlink } from 'node:fs/promises';
import { join } from 'node:path';

/** Where a process runs, as the operating system tells it, never from its command line. */
export interface ProcessPlace {
  /** Its working directory. */
  folder: string | null;
  /** The TCP ports it listens on, ascending. */
  ports: number[];
  /** The file it was started from, as the kernel has it mapped: a title a process gives itself changes what `ps` prints, never this. */
  executable: string | null;
}

/** On macOS by its path: an app started from Finder has no `/usr/sbin` on its PATH. */
const LSOF = process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof';
const LSOF_TIMEOUT_MS = 2_000;

/** Whatever `lsof` printed: it exits 1 when any pid has nothing to list. */
function runLsof(pids: readonly number[], select: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      LSOF,
      ['-nP', '-w', '-a', '-p', pids.join(','), ...select, '-Fpfn'],
      {
        timeout: LSOF_TIMEOUT_MS,
        // Under the C locale a folder's non-ASCII letters come out as `\xd0`.
        env: { ...process.env, LC_ALL: 'en_US.UTF-8' },
      },
      (_error, stdout) => resolve(stdout),
    );
  });
}

/** `lsof -Fpfn` by row: each `n` line belongs to the `p` and `f` lines above it. */
function namesByPid(out: string): { pid: number; fd: string; name: string }[] {
  const names: { pid: number; fd: string; name: string }[] = [];
  let pid: number | null = null;
  let fd = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('f')) {
      fd = line.slice(1);
    } else if (line.startsWith('n') && pid !== null) {
      names.push({ pid, fd, name: line.slice(1) });
    }
  }
  return names;
}

export function parsePlaces(
  files: string,
  listeners: string,
): Map<number, ProcessPlace> {
  const places = new Map<number, ProcessPlace>();
  const placeOf = (pid: number): ProcessPlace => {
    const place = places.get(pid) ?? {
      folder: null,
      ports: [],
      executable: null,
    };
    places.set(pid, place);
    return place;
  };
  for (const { pid, fd, name } of namesByPid(files)) {
    if (!name.startsWith('/')) {
      continue;
    }
    const place = placeOf(pid);
    if (fd === 'cwd') {
      place.folder = name;
    } else {
      // The program is mapped first, before the libraries it loads.
      place.executable ??= name;
    }
  }
  for (const { pid, name } of namesByPid(listeners)) {
    const port = Number(/:(\d+)$/.exec(name)?.[1]);
    const { ports } = placeOf(pid);
    if (Number.isInteger(port) && !ports.includes(port)) {
      ports.push(port);
      ports.sort((a, b) => a - b);
    }
  }
  return places;
}

/** What `lsof -d cwd,txt` says, from `/proc`: a Linux server may have no `lsof`. */
export async function procFiles(
  pids: readonly number[],
  procDir = '/proc',
): Promise<string> {
  const read = (pid: number, name: string): Promise<string | null> =>
    readlink(join(procDir, String(pid), name)).catch(() => null);
  const lines = await Promise.all(
    pids.map(async (pid) => {
      const [folder, executable] = await Promise.all([
        read(pid, 'cwd'),
        read(pid, 'exe'),
      ]);
      return [
        `p${pid}`,
        ...(folder === null ? [] : ['fcwd', `n${folder}`]),
        ...(executable === null
          ? []
          : ['ftxt', `n${executable.replace(/ \(deleted\)$/, '')}`]),
      ].join('\n');
    }),
  );
  return lines.join('\n');
}

/** Empty for a process it could not read: a place only helps to recognise one. */
export async function readProcessPlaces(
  pids: readonly number[],
): Promise<Map<number, ProcessPlace>> {
  if (pids.length === 0) {
    return new Map();
  }
  const [files, listeners] = await Promise.all([
    process.platform === 'linux'
      ? procFiles(pids)
      : runLsof(pids, ['-d', 'cwd,txt']),
    runLsof(pids, ['-iTCP', '-sTCP:LISTEN']),
  ]);
  return parsePlaces(files, listeners);
}
