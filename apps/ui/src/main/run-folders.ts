import type { DaemonHandle } from '../shared/contracts';

const FETCH_TIMEOUT_MS = 10_000;
const PAGE = 1000;

interface ListedRun {
  id: string;
  createdAt: string;
  cwd: string | null;
}

function listedRun(value: unknown): ListedRun | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { id, createdAt, cwd } = value as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    typeof createdAt !== 'string' ||
    (cwd !== null && typeof cwd !== 'string')
  ) {
    return null;
  }
  return { id, createdAt, cwd };
}

async function everyRunOf(
  handle: DaemonHandle,
  path: string,
  query: Record<string, string>,
  fetchRuns: typeof fetch,
  timeoutMs: number,
): Promise<ListedRun[] | null> {
  const runs: ListedRun[] = [];
  let cursor: ListedRun | undefined;
  for (;;) {
    const params = new URLSearchParams({
      ...query,
      scope: 'all',
      limit: String(PAGE),
      ...(cursor
        ? { beforeCreatedAt: cursor.createdAt, beforeId: cursor.id }
        : {}),
    });
    const res = await fetchRuns(
      `http://${handle.host}:${handle.port}${path}?${params.toString()}`,
      {
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!res.ok) {
      return null;
    }
    const body: unknown = await res.json();
    if (!Array.isArray(body)) {
      return null;
    }
    const page = body.map(listedRun);
    if (page.some((run) => run === null)) {
      return null;
    }
    const read = page as ListedRun[];
    runs.push(...read);
    if (read.length < PAGE) {
      return runs;
    }
    cursor = read[read.length - 1];
  }
}

/**
 * The working folder of every thread and team run the daemon holds, archived
 * and system ones included — or null when it could not answer in full, which
 * a caller deciding whether a folder is free reads as "in use".
 *
 * TWIN PARSER: `RunDto` (`cwd`, `createdAt`, `id`) and the paging of
 * `ListChatsQueryDto` in `apps/daemon/src/v1/agents/dto/chat.dto.ts`.
 */
export async function readRunFolders(
  handle: DaemonHandle,
  fetchRuns: typeof fetch = fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
  narrowed: { cwd?: string } = {},
): Promise<string[] | null> {
  try {
    const [chats, teamRuns] = await Promise.all([
      everyRunOf(
        handle,
        '/v1/chats',
        { ...narrowed, includeSystem: 'true' },
        fetchRuns,
        timeoutMs,
      ),
      everyRunOf(handle, '/v1/teams/runs', narrowed, fetchRuns, timeoutMs),
    ]);
    if (chats === null || teamRuns === null) {
      return null;
    }
    return [...chats, ...teamRuns]
      .map((run) => run.cwd)
      .filter((cwd): cwd is string => cwd !== null);
  } catch {
    return null;
  }
}

/**
 * The folder of every live project the daemon holds, or null when it could
 * not answer in full.
 *
 * TWIN PARSER: `ProjectDto.folder` of `GET /v1/projects` in
 * `apps/daemon/src/v1/projects/`.
 */
export async function readProjectFolders(
  handle: DaemonHandle,
  fetchProjects: typeof fetch = fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<string[] | null> {
  try {
    const res = await fetchProjects(
      `http://${handle.host}:${handle.port}/v1/projects`,
      {
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!res.ok) {
      return null;
    }
    const body: unknown = await res.json();
    if (!Array.isArray(body)) {
      return null;
    }
    const folders = body.map((project: unknown) =>
      typeof project === 'object' &&
      project !== null &&
      typeof (project as Record<string, unknown>).folder === 'string'
        ? ((project as Record<string, unknown>).folder as string)
        : null,
    );
    return folders.some((folder) => folder === null)
      ? null
      : (folders as string[]);
  } catch {
    return null;
  }
}

/** Every folder a thread, a team run or a live project uses, or null when either listing could not answer in full. */
export async function readFoldersInUse(
  handle: DaemonHandle,
  fetchFrom: typeof fetch = fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<string[] | null> {
  const [runs, projects] = await Promise.all([
    readRunFolders(handle, fetchFrom, timeoutMs),
    readProjectFolders(handle, fetchFrom, timeoutMs),
  ]);
  return runs === null || projects === null ? null : [...runs, ...projects];
}

/**
 * Whether a live project, a thread or a team run stands on exactly `folder`,
 * or null when the daemon could not say.
 */
export async function isFolderInUse(
  handle: DaemonHandle,
  folder: string,
  fetchFrom: typeof fetch = fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<boolean | null> {
  const projects = await readProjectFolders(handle, fetchFrom, timeoutMs);
  if (projects?.includes(folder)) {
    return true;
  }
  const runs = await readRunFolders(handle, fetchFrom, timeoutMs, {
    cwd: folder,
  });
  return runs === null || projects === null ? null : runs.includes(folder);
}
