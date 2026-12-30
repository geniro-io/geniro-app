import { execFile } from 'node:child_process';

/** Where a process runs, as the operating system tells it, never from its command line. */
export interface ProcessPlace {
  /** Its working directory. */
  folder: string | null;
  /** The TCP ports it listens on, ascending. */
  ports: number[];
}

/** On macOS by its path: an app started from Finder has no `/usr/sbin` on its PATH. */
const LSOF = process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof';
const LSOF_TIMEOUT_MS = 2_000;

/** Whatever `lsof` printed: it exits 1 when any pid has nothing to list. */
function runLsof(pids: readonly number[], select: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      LSOF,
      ['-nP', '-w', '-a', '-p', pids.join(','), ...select, '-Fpn'],
      {
        timeout: LSOF_TIMEOUT_MS,
        // Under the C locale a folder's non-ASCII letters come out as `\xd0`.
        env: { ...process.env, LC_ALL: 'en_US.UTF-8' },
      },
      (_error, stdout) => resolve(stdout),
    );
  });
}

/** `lsof -Fpn` as pairs: each `n` line belongs to the `p` line above it. */
function namesByPid(out: string): [number, string][] {
  const names: [number, string][] = [];
  let pid: number | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('n') && pid !== null) {
      names.push([pid, line.slice(1)]);
    }
  }
  return names;
}

export function parsePlaces(
  folders: string,
  listeners: string,
): Map<number, ProcessPlace> {
  const places = new Map<number, ProcessPlace>();
  const placeOf = (pid: number): ProcessPlace => {
    const place = places.get(pid) ?? { folder: null, ports: [] };
    places.set(pid, place);
    return place;
  };
  for (const [pid, folder] of namesByPid(folders)) {
    if (folder.startsWith('/')) {
      placeOf(pid).folder = folder;
    }
  }
  for (const [pid, address] of namesByPid(listeners)) {
    const port = Number(/:(\d+)$/.exec(address)?.[1]);
    const { ports } = placeOf(pid);
    if (Number.isInteger(port) && !ports.includes(port)) {
      ports.push(port);
      ports.sort((a, b) => a - b);
    }
  }
  return places;
}

/** Empty for a process it could not read: a place only helps to recognise one. */
export async function readProcessPlaces(
  pids: readonly number[],
): Promise<Map<number, ProcessPlace>> {
  if (pids.length === 0) {
    return new Map();
  }
  const [folders, listeners] = await Promise.all([
    runLsof(pids, ['-d', 'cwd']),
    runLsof(pids, ['-iTCP', '-sTCP:LISTEN']),
  ]);
  return parsePlaces(folders, listeners);
}
