import { realpath } from 'node:fs/promises';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { isHostExecuteCall } from '../utils/host-execute';
import { hostMcpServerNamesOf } from '../utils/host-question';
import { asRecord } from '../utils/json-util';
import {
  formFolder,
  namedPathForms,
  namesAfter,
  namesForm,
} from '../utils/named-paths';
import { ItemSeqAllocator } from './item-seq.allocator';

/**
 * Which of a run's tool calls count as naming a path: every one, or only the
 * agent's own — not a code-mode script's `execute` call nor the calls the
 * script made (`parentCallId`), so a path a script merely wrote opens nothing.
 */
export type NamingCalls = 'all' | 'outside-scripts';

/**
 * How many seqs one query covers. better-sqlite3 runs a statement on the event
 * loop, and a long thread's tool calls run to tens of megabytes, so a first
 * read is cut into windows with a yield between them.
 */
const SCAN_WINDOW_SEQS = 2000;

/** Runs whose reading is remembered; the oldest is forgotten past this. */
const MAX_REMEMBERED_RUNS = 256;

/** The last segments one folder's tool calls put after it, read through a seq. */
interface FolderReading {
  /** Every tool call through this seq has been read for `names`. */
  through: number;
  /** The names the run's tool calls put right after `<folder>/`. */
  names: Set<string>;
}

/** What has been read of one run, so a later ask reads only newer rows. */
interface RunReading {
  /** By folder, the names the run's calls put in it (see `formFolder`). */
  folders: Map<string, FolderReading>;
  /** Every tool call through this seq has been checked for `literal`. */
  through: number;
  /** Forms no folder reading answers, checked as written, and whether named. */
  literal: Map<string, boolean>;
}

/**
 * Which of a set of folders this run's own tool calls name.
 *
 * The desktop app lists a repository's other working trees (the daemon runs no
 * git), and this narrows them to the ones the thread worked in. A repository's
 * worktrees belong to every thread and session that ever made one — two
 * teams on one repo each make their own — so the thread's transcript is
 * the one record that says which are its.
 *
 * Asked on every turn end, so each run's reading is remembered: per folder,
 * the names its calls put after it. A later ask reads only the tool calls
 * written since, and a folder whose parent a reading already covers reads
 * nothing older — its names are already there. Memory only — a restart reads
 * each run once more.
 */
@Injectable()
export class RunNamedPathsService {
  private readonly readings = new Map<string, RunReading>();

  /**
   * Per-run serialization: two asks for one run (the desktop window and a
   * paired phone at one turn end) read and write the same `RunReading` across
   * awaits, and interleaved they can record a named folder as not named.
   */
  private readonly chains = new Map<string, Promise<unknown>>();

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    private readonly runDao: RunDao,
    private readonly seqs: ItemSeqAllocator,
  ) {}

  named(
    runId: string,
    paths: readonly string[],
    calls: NamingCalls = 'all',
  ): Promise<{ named: string[] }> {
    const previous = this.chains.get(runId) ?? Promise.resolve();
    // A stored link never rejects (see `link`), so `previous` cannot either.
    const next = previous.then(() => this.read(runId, paths, calls));
    const link = next.catch(() => undefined);
    this.chains.set(runId, link);
    void link.then(() => {
      if (this.chains.get(runId) === link) {
        this.chains.delete(runId);
      }
    });
    return next;
  }

  private async read(
    runId: string,
    paths: readonly string[],
    calls: NamingCalls,
  ): Promise<{ named: string[] }> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    const folders = await runFolders(run.cwd);
    // The run's own folder, or one holding it, is named by every path the
    // thread touches inside its own folder — never evidence of working there.
    const candidates = [...new Set(paths)]
      .filter(
        (path) =>
          !folders.some(
            (folder) => folder === path || folder.startsWith(`${path}/`),
          ),
      )
      .map((path) => ({ path, forms: namedPathForms(path, folders) }));
    const reading = this.readingOf(runId, calls);
    const counts = countsAsNaming(runId, calls);
    // Clamped to what is fully written: a row's seq is reserved before it is
    // inserted, and a watermark past an unwritten one would never read it.
    const last = this.seqs.writtenThrough(
      runId,
      await this.itemDao.lastToolCallSeq(runId, em),
    );

    const forms = new Set(candidates.flatMap(({ forms }) => forms));
    const literal: string[] = [];
    const parents = new Set<string>();
    for (const form of forms) {
      const split = formFolder(form);
      if (split === null) {
        literal.push(form);
      } else {
        parents.add(split.folder);
      }
    }
    await this.readFolders(runId, [...parents], last, reading, counts, em);
    await this.readLiterals(runId, literal, last, reading, counts, em);

    return {
      named: candidates
        .filter(({ forms }) => forms.some((form) => namedBy(form, reading)))
        .map(({ path }) => path),
    };
  }

  /**
   * Bring each folder's reading up to `last`: a folder not read before reads
   * from the start, one read through an earlier seq from there. Folders read
   * through the same seq share each window's query.
   */
  private async readFolders(
    runId: string,
    folders: readonly string[],
    last: number,
    reading: RunReading,
    counts: (payload: string) => boolean,
    em: EntityManager,
  ): Promise<void> {
    const behind = new Map<number, [string, FolderReading][]>();
    for (const folder of folders) {
      const held = reading.folders.get(folder) ?? {
        through: 0,
        names: new Set<string>(),
      };
      reading.folders.set(folder, held);
      if (held.through < last) {
        behind.set(held.through, [
          ...(behind.get(held.through) ?? []),
          [folder, held],
        ]);
      }
    }
    for (const [after, group] of behind) {
      await this.scanFolders(runId, group, after, last, counts, em);
    }
  }

  /** Add to each folder's names what the calls in `(after, through]` put after it. */
  private async scanFolders(
    runId: string,
    group: readonly [string, FolderReading][],
    after: number,
    through: number,
    counts: (payload: string) => boolean,
    em: EntityManager,
  ): Promise<void> {
    for (let from = after; from < through; from += SCAN_WINDOW_SEQS) {
      const rows = await this.itemDao.toolCallsContainingAny(
        runId,
        from,
        Math.min(from + SCAN_WINDOW_SEQS, through),
        group.map(([folder]) => `${folder}/`),
        em,
      );
      for (const { payload } of rows.filter((row) => counts(row.payload))) {
        for (const [folder, held] of group) {
          for (const name of namesAfter(payload, folder)) {
            held.names.add(name);
          }
        }
      }
      await yieldToEventLoop();
    }
    for (const [, held] of group) {
      held.through = through;
    }
  }

  /** Check the forms no folder reading answers, from the start or from where they were last checked. */
  private async readLiterals(
    runId: string,
    forms: readonly string[],
    last: number,
    reading: RunReading,
    counts: (payload: string) => boolean,
    em: EntityManager,
  ): Promise<void> {
    const unseen = forms.filter((form) => !reading.literal.has(form));
    const open = forms.filter((form) => reading.literal.get(form) === false);
    const found = new Set<string>();
    await this.scanLiterals(
      runId,
      unseen,
      0,
      reading.through,
      found,
      counts,
      em,
    );
    const checked = [...unseen, ...open];
    await this.scanLiterals(
      runId,
      checked,
      reading.through,
      last,
      found,
      counts,
      em,
    );
    reading.through = Math.max(reading.through, last);
    for (const form of checked) {
      reading.literal.set(form, found.has(form));
    }
  }

  /** Mark in `found` each form a tool call in `(after, through]` names. */
  private async scanLiterals(
    runId: string,
    forms: readonly string[],
    after: number,
    through: number,
    found: Set<string>,
    counts: (payload: string) => boolean,
    em: EntityManager,
  ): Promise<void> {
    for (let from = after; from < through; from += SCAN_WINDOW_SEQS) {
      const pending = forms.filter((form) => !found.has(form));
      if (pending.length === 0) {
        return;
      }
      const rows = await this.itemDao.toolCallsContainingAny(
        runId,
        from,
        Math.min(from + SCAN_WINDOW_SEQS, through),
        pending,
        em,
      );
      for (const { payload } of rows.filter((row) => counts(row.payload))) {
        for (const form of pending) {
          if (!found.has(form) && namesForm(payload, form)) {
            found.add(form);
          }
        }
      }
      await yieldToEventLoop();
    }
  }

  private readingOf(runId: string, calls: NamingCalls): RunReading {
    const key = calls === 'all' ? runId : `${runId}::${calls}`;
    const held = this.readings.get(key);
    if (held !== undefined) {
      // To the back: what is forgotten past the cap is the run least recently
      // asked about, not the first one ever asked.
      this.readings.delete(key);
      this.readings.set(key, held);
      return held;
    }
    if (this.readings.size >= MAX_REMEMBERED_RUNS) {
      const oldest = this.readings.keys().next().value;
      if (oldest !== undefined) {
        this.readings.delete(oldest);
      }
    }
    const fresh: RunReading = {
      folders: new Map(),
      through: 0,
      literal: new Map(),
    };
    this.readings.set(key, fresh);
    return fresh;
  }
}

/** Which tool-call rows of the run count as naming a path, by their stored payload. */
function countsAsNaming(
  runId: string,
  calls: NamingCalls,
): (payload: string) => boolean {
  if (calls === 'all') {
    return () => true;
  }
  const serverNames = hostMcpServerNamesOf(runId);
  return (payload) => {
    let row: Record<string, unknown> | null;
    try {
      row = asRecord(JSON.parse(payload));
    } catch {
      return true;
    }
    return (
      row?.parentCallId === undefined &&
      !(
        typeof row?.name === 'string' &&
        serverNames.some((server) =>
          isHostExecuteCall(server, row.name as string),
        )
      )
    );
  };
}

/** Whether the run names `form`, by its folder's reading or, for a form none answers, as written. */
function namedBy(form: string, reading: RunReading): boolean {
  const split = formFolder(form);
  if (split === null) {
    return reading.literal.get(form) === true;
  }
  return reading.folders.get(split.folder)?.names.has(split.name) === true;
}

/**
 * The run's folder as stored and as resolved: git names worktrees by their
 * real path, while an agent's relative path is relative to the folder as given.
 */
async function runFolders(cwd: string | null): Promise<string[]> {
  if (cwd === null) {
    return [];
  }
  const resolved = await realpath(cwd).catch(() => cwd);
  return resolved === cwd ? [cwd] : [cwd, resolved];
}
