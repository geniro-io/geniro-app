import { z } from 'zod';

import type {
  ChangeText,
  ChangeTextRequest,
  DaemonHandle,
  GitChange,
  ThreadChangesRequest,
  ThreadFolderChanges,
} from '../shared/contracts';
import {
  readChangesSince,
  readChangeTexts,
  readLinkedWorktrees,
  readThreadFolders,
} from './git-changes';

const FETCH_TIMEOUT_MS = 30_000;

/** TWIN: the daemon's `MAX_NAMED_PATHS_PER_ASK` (`dto/chat.dto.ts`); more go in turns. */
const CANDIDATES_PER_ASK = 64;

/** Threads whose lists are remembered; the one least recently read is forgotten past this. */
const MAX_LISTED_THREADS = 16;

/**
 * Lists of one thread remembered, whole ones and partial ones apart: the window and a
 * paired phone each hold one of their own, and keep a whole one while git fails.
 */
const LISTS_PER_THREAD = 3;

const FOLDERS_UNREAD = 'geniro could not find this chat’s folders.';

/** TWIN PARSER: the fields of `RunDto` read here (`apps/daemon/src/v1/agents/chat.types.ts`). */
const runSchema = z.object({
  id: z.string(),
  cwd: z.string().nullable(),
  startSha: z.string().nullish(),
  createdAt: z.string(),
  location: z.string().nullish(),
});

const namedSchema = z.object({ named: z.array(z.string()) });

interface ListedFolder {
  base: string;
  files: ReadonlyMap<string, GitChange>;
}

interface ThreadList {
  /** Git answered about every folder. */
  whole: boolean;
  folders: ReadonlyMap<string, ListedFolder>;
}

const fileKey = (file: Pick<GitChange, 'path' | 'status' | 'hash'>): string =>
  [file.status, file.path, file.hash ?? ''].join('\0');

/**
 * The changes of one thread, read for the desktop window and a paired phone. Both
 * name only the thread: its folder and start come from the daemon, its other
 * folders from git and its own transcript, and a text is read only for a file one
 * of its lists held, from that list's base, while the thread still has the folder.
 */
export class ThreadChangesReader {
  private readonly lists = new Map<string, ThreadList[]>();

  constructor(
    private readonly daemon: () => DaemonHandle | null,
    /** The folder whose direct children are geniro's task worktrees, resolved. */
    private readonly tasksRoot: () => Promise<string>,
    private readonly fetchFrom: typeof fetch = fetch,
  ) {}

  async changes({
    runId,
    pullRequests,
  }: ThreadChangesRequest): Promise<ThreadFolderChanges[]> {
    const run = await this.run(runId);
    const { cwd, startSha } = run;
    if (cwd === null || startSha === undefined || startSha === null) {
      return [];
    }
    const paths = [
      cwd,
      ...(await this.workFolders(run.id, cwd, run.createdAt)),
    ];
    const folders = await readThreadFolders(cwd, paths);
    if (folders === null) {
      throw new Error(FOLDERS_UNREAD);
    }
    const read = await Promise.all(
      paths.map(async (folder, at) => ({
        folder,
        result: await readChangesSince(
          folder,
          startSha,
          at > 0,
          pullRequests,
          folders,
        ),
      })),
    );
    this.remember(runId, read);
    return read;
  }

  async texts({
    runId,
    folder,
    files,
  }: ChangeTextRequest): Promise<ChangeText[]> {
    const listed = this.listOf(runId, folder, files);
    const known = files.flatMap((file) => {
      const change = listed?.files.get(fileKey(file));
      return change === undefined ? [] : [{ ...change, hash: file.hash }];
    });
    const texts = new Map<string, ChangeText>();
    if (
      listed !== undefined &&
      known.length > 0 &&
      (await this.holds(runId, folder))
    ) {
      const read = await readChangeTexts(folder, listed.base, known);
      // The thread may have been deleted, or have left the folder, while git read.
      if (await this.holds(runId, folder)) {
        read.forEach((text, at) => texts.set(fileKey(known[at]!), text));
      }
    }
    return files.map(
      (file) =>
        texts.get(fileKey(file)) ?? {
          path: file.path,
          status: file.status,
          unread: 'changed',
        },
    );
  }

  /** Whether `folder` is one of the thread's own now; throws once the thread is gone. */
  async holds(runId: string, folder: string): Promise<boolean> {
    const { cwd, createdAt } = await this.run(runId);
    return (
      cwd === folder ||
      (cwd !== null &&
        (await this.workFolders(runId, cwd, createdAt, folder)).length > 0)
    );
  }

  /** The newest of the thread's lists that holds every one of `files`, else the newest. */
  private listOf(
    runId: string,
    folder: string,
    files: ChangeTextRequest['files'],
  ): ListedFolder | undefined {
    const lists = (this.lists.get(runId) ?? []).flatMap(
      (list) => list.folders.get(folder) ?? [],
    );
    return (
      lists.find((list) =>
        files.every((file) => list.files.has(fileKey(file))),
      ) ?? lists[0]
    );
  }

  private remember(runId: string, read: readonly ThreadFolderChanges[]): void {
    const list: ThreadList = {
      whole: read.every(({ result }) => result.failed !== true),
      folders: new Map(
        read.flatMap(({ folder, result }): [string, ListedFolder][] =>
          result.baseSha === null
            ? []
            : [
                [
                  folder,
                  {
                    base: result.baseSha,
                    files: new Map(
                      result.changes.map((change) => [fileKey(change), change]),
                    ),
                  },
                ],
              ],
        ),
      ),
    };
    const older = this.lists.get(runId) ?? [];
    const alike = older.filter(({ whole }) => whole === list.whole);
    const dropped = new Set(alike.slice(LISTS_PER_THREAD - 1));
    this.lists.delete(runId);
    this.lists.set(runId, [list, ...older.filter((one) => !dropped.has(one))]);
    for (const oldest of this.lists.keys()) {
      if (this.lists.size <= MAX_LISTED_THREADS) {
        break;
      }
      this.lists.delete(oldest);
    }
  }

  private async run(runId: string): Promise<z.infer<typeof runSchema>> {
    const query = new URLSearchParams({ scope: 'all', runId });
    const [chats, teamRuns] = await Promise.all([
      this.ask(`/v1/chats?${query.toString()}&includeSystem=true`),
      this.ask(`/v1/teams/runs?${query.toString()}`),
    ]);
    const run = [chats, teamRuns]
      .flatMap((listed) => z.array(runSchema).parse(listed))
      .find(({ id }) => id === runId);
    if (run === undefined) {
      this.lists.delete(runId);
      throw new Error('This chat no longer exists.');
    }
    // Its folder is that machine's: the same path here is another folder.
    if (run.location !== null && run.location !== undefined) {
      throw new Error('The files of this chat are on another machine.');
    }
    return run;
  }

  /** The worktrees made since the thread started that its own tool calls name, or `only` that one of them. */
  private async workFolders(
    runId: string,
    cwd: string,
    startedAt: string,
    only?: string,
  ): Promise<string[]> {
    const listed = await readLinkedWorktrees(cwd, {
      createdAfterMs: Date.parse(startedAt),
      tasksRoot: await this.tasksRoot(),
    });
    if (listed === null) {
      throw new Error(FOLDERS_UNREAD);
    }
    const candidates =
      only === undefined ? listed : listed.filter((path) => path === only);
    const named = new Set<string>();
    for (let at = 0; at < candidates.length; at += CANDIDATES_PER_ASK) {
      const answer = namedSchema.parse(
        await this.ask(`/v1/chats/${encodeURIComponent(runId)}/named-paths`, {
          paths: candidates.slice(at, at + CANDIDATES_PER_ASK),
        }),
      );
      for (const path of answer.named) {
        named.add(path);
      }
    }
    return candidates.filter((path) => named.has(path));
  }

  private async ask(path: string, body?: unknown): Promise<unknown> {
    const daemon = this.daemon();
    if (daemon === null) {
      throw new Error('geniro’s background service is not running.');
    }
    const answer = await this.fetchFrom(
      `http://${daemon.host}:${daemon.port}${path}`,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          authorization: `Bearer ${daemon.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!answer.ok) {
      throw new Error(`geniro’s background service answered ${answer.status}.`);
    }
    return answer.json();
  }
}
