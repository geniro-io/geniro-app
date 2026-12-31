import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { Injectable, Logger } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import {
  type RunStatusEvent,
  type RunWire,
  RunWireSchema,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import {
  type BroughtCode,
  MACHINE_EXCHANGE_FORMAT,
} from '../../machines/machines.types';
import {
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { machineLocation } from '../../machines/utils/machine-location';
import {
  type CodeSource,
  type MachineState,
  readMachineState,
} from '../../machines/utils/machine-state';
import { isTerminalRunStatus, type RunStatus } from '../../runs/runs.types';
import { MachineCopyDao, type RawRow } from '../dao/machine-copy.dao';
import {
  type CopyFile,
  type CopyPage,
  CopyPageSchema,
  type CopyRequest,
} from '../machine-chats.types';
import { copiedPath } from '../utils/chat-files';
import { copiedRow } from '../utils/copied-run';
import { digestOf, messageDigests } from '../utils/digest';
import { CopiedCards } from './copied-cards.service';

/** Files of one chat kept on this Mac; the rest is read from the machine. */
export const MAX_COPIED_FILE_BYTES = 50 * 1024 * 1024;
/** Rows are copied at most this often while the agent works; what stands beside them, rarer. */
const ROWS_EVERY_MS = 2_000;
const TABLES_EVERY_MS = 30_000;
const MAX_RETRY_MS = 30_000;
const FILE_TIMEOUT_MS = 120_000;

/** Columns of this Mac that a new copy starts with. */
export type MacColumns = Partial<{
  project_id: string | null;
  project_source: string | null;
  task_id: string | null;
  task_identifier: string | null;
  workplace: string | null;
  schedule_id: string | null;
  schedule_fire_id: string | null;
  group_id: string | null;
  color: RawRow[string];
  notes: RawRow[string];
  seen_at: RawRow[string];
  last_read_root_seq: RawRow[string];
}>;

interface Following {
  running: Promise<void> | null;
  again: boolean;
  timer: NodeJS.Timeout | null;
  tablesAt: number;
  failures: number;
  /** How the chat ended there, until the whole copy holds it and it was told here. */
  untold: RunStatusEvent | null;
  /** The newest row the windows were told of, while the copy may hold later ones; null when it holds none. */
  untoldAfter: number | null;
}

/** This Mac's copies of the chats that run on the user's other machines. */
@Injectable()
export class MachineCopiesService {
  private readonly logger = new Logger(MachineCopiesService.name);
  private readonly following = new Map<string, Following>();
  private readonly heard = new Set<string>();

  constructor(
    private readonly rows: MachineCopyDao,
    private readonly items: ItemDao,
    private readonly seqs: ItemSeqAllocator,
    private readonly bus: AgentEventBus,
    private readonly chats: ChatService,
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly cards: CopiedCards,
  ) {}

  /** Every copy is known before the first request or event asks about one. */
  async load(): Promise<void> {
    for (const { id, machineId } of await this.rows.machineRuns()) {
      this.runs.add(id, machineId);
      const state = await this.stateOf(id);
      await this.cards.refresh(id, state?.gone === false && isAwaited(state));
    }
  }

  /** All a chat has there now, for a copy that begins. */
  whole(link: OpenLink, runId: string): Promise<CopyPage> {
    return this.ask(link, runId, { afterSeq: -1, messages: '', tables: {} });
  }

  /** Files a chat of a machine this Mac has no copy of yet. */
  async adopt(
    link: OpenLink,
    page: CopyPage,
    {
      mac,
      source,
      unattended = [],
    }: {
      mac: MacColumns;
      source: CodeSource | null;
      unattended?: readonly string[];
    },
  ): Promise<void> {
    const runId = String(page.run.id);
    this.runs.add(runId, link.id);
    try {
      const written = await this.write(link, runId, page, {
        own: { ...mac, location: machineLocation(link.id) },
        source,
        unattended: [...unattended],
      });
      if (!written) {
        throw new ConflictException(
          'RUN_OF_THIS_MAC',
          `this Mac has a chat of its own under the id ${runId}`,
        );
      }
    } catch (error) {
      this.runs.remove(runId);
      throw error;
    }
    if (!page.more) {
      await this.cards.refresh(runId, isAwaited(page));
    }
    await this.announce(runId);
    this.catchUpSoon(runId);
  }

  /** Copies what is new after a short while, once for however many events ask. */
  catchUpSoon(runId: string, afterMs = ROWS_EVERY_MS): void {
    const following = this.followingOf(runId);
    following.timer ??= setTimeout(() => {
      following.timer = null;
      void this.catchUp(runId);
    }, afterMs).unref();
  }

  /** Whether each row the machine writes is told to the windows as it is written, or only once the copy has it. */
  setHeard(machineId: string, isHeard: boolean): void {
    if (isHeard) {
      this.heard.add(machineId);
    } else {
      this.heard.delete(machineId);
    }
  }

  /** An ending is told once the copy holds its rows: a card and a schedule read them there. */
  async tellEnding(event: RunStatusEvent): Promise<void> {
    this.followingOf(event.runId).untold = event;
    await this.catchUp(event.runId, true);
  }

  /** Brings the copy to where the chat stands now. Never throws: what failed is asked again while the machine answers, and by its next connection. */
  async catchUp(runId: string, whole = false): Promise<void> {
    const following = this.followingOf(runId);
    if (whole) {
      following.tablesAt = 0;
    }
    if (following.running !== null) {
      following.again = true;
      return following.running;
    }
    following.running = this.follow(runId, following)
      .then(() => {
        following.failures = 0;
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `the copy of ${runId} is behind: ${error instanceof Error ? error.message : String(error)}`,
        );
        following.failures += 1;
        if (this.following.get(runId) === following) {
          this.catchUpSoon(
            runId,
            Math.min(
              ROWS_EVERY_MS * 2 ** (following.failures - 1),
              MAX_RETRY_MS,
            ),
          );
        }
      })
      .finally(() => {
        following.running = null;
      });
    return following.running;
  }

  /** Where the chat's code came from. */
  async sourceOf(runId: string): Promise<CodeSource | null> {
    const own = await this.rows.runRow(runId);
    return own === undefined ? null : (stateOf(own)?.source ?? null);
  }

  /** The machine the chat runs on, or the refusal that says why it cannot be asked. */
  async linkOf(runId: string): Promise<OpenLink> {
    const own = await this.rows.runRow(runId);
    const state = own === undefined ? null : stateOf(own);
    if (state === null) {
      throw new NotFoundException(
        'RUN_NOT_FOUND',
        `no chat ${runId} of another machine`,
      );
    }
    return this.links.require(state.machine.id, state.machine.name);
  }

  /** What this Mac itself holds of the chat; null where it keeps no copy. */
  async stateOf(runId: string): Promise<MachineState | null> {
    const own = await this.rows.runRow(runId);
    return own === undefined ? null : stateOf(own);
  }

  async setUnattended(
    runId: string,
    memberId: string,
    isUnattended: boolean,
  ): Promise<void> {
    await this.rewriteState(runId, (state) => {
      const { unattended } = state;
      return unattended.includes(memberId) === isUnattended
        ? null
        : {
            ...state,
            unattended: isUnattended
              ? [...unattended, memberId]
              : unattended.filter((id) => id !== memberId),
          };
    });
  }

  async setBrought(runId: string, brought: BroughtCode): Promise<void> {
    await this.rewriteState(runId, (state) => ({ ...state, brought }));
  }

  /** A page the agent has just shown is asked for before the next round of copying brings it. */
  async bringFiles(runId: string): Promise<void> {
    if (this.links.open(this.runs.machineOf(runId) ?? '') !== null) {
      await this.catchUp(runId, true);
    }
  }

  async holds(runId: string, path: string): Promise<boolean> {
    const target = copiedPath(runId, path);
    return (
      target !== null &&
      (await stat(target).then(
        (found) => found.isFile(),
        () => false,
      ))
    );
  }

  /** Forgets the copy's bookkeeping; its rows go the way any chat's do. */
  forget(runId: string): void {
    const following = this.following.get(runId);
    if (following !== undefined && following.timer !== null) {
      clearTimeout(following.timer);
    }
    this.following.delete(runId);
    this.cards.forget(runId);
    this.runs.remove(runId);
  }

  stop(): void {
    for (const { timer } of this.following.values()) {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
    this.following.clear();
  }

  private async follow(runId: string, following: Following): Promise<void> {
    let unfetched: Error | undefined;
    do {
      following.again = false;
      const machineId = this.runs.machineOf(runId);
      const link = machineId === null ? null : this.links.open(machineId);
      if (link === null) {
        return;
      }
      unfetched = await this.bringUp(link, runId, following);
    } while (following.again);
    // After the last round: a page asked before the ending was heard may lack its rows.
    if (following.untold !== null && this.following.get(runId) === following) {
      this.bus.publishRunStatus(following.untold);
      following.untold = null;
    }
    if (unfetched !== undefined) {
      throw unfetched;
    }
  }

  /** Answers the failure of a file: the rows are whole without it, so it holds no ending back. */
  private async bringUp(
    link: OpenLink,
    runId: string,
    following: Following,
  ): Promise<Error | undefined> {
    let asked: number[] | undefined;
    let unfetched: Error | undefined;
    for (;;) {
      const own = await this.rows.runRow(runId);
      if (own === undefined) {
        this.forget(runId);
        return;
      }
      const state = stateOf(own);
      const afterSeq = await this.items.maxSeq(runId, this.rows.fork());
      if (!this.heard.has(link.id)) {
        following.untoldAfter ??= afterSeq;
      }
      const mine = messageDigests(
        await this.rows.userMessages(runId, afterSeq),
      );
      const everything = Date.now() - following.tablesAt >= TABLES_EVERY_MS;
      let page: CopyPage;
      try {
        page = await this.ask(link, runId, {
          afterSeq,
          messages: digestOf(mine),
          rows: asked,
          tables: everything ? (state?.tables ?? {}) : null,
        });
      } catch (error) {
        if (error instanceof MachineRefusal && error.status === 404) {
          await this.markGone(runId, following);
          return;
        }
        throw error;
      }
      if (!(await this.write(link, runId, page))) {
        this.forget(runId);
        return;
      }
      const cardsChanged =
        !page.more && (await this.cards.refresh(runId, isAwaited(page)));
      if (!page.more && following.untoldAfter !== null) {
        const told = following.untoldAfter;
        following.untoldAfter = null;
        if (page.items.length > 0 || afterSeq > told) {
          this.bus.publishRowsMissed({ runId, afterSeq: told });
        }
        this.bus.publishThreadMessagesChanged(runId);
        this.bus.publishReviewCommentsChanged(runId);
      }
      const status = page.run.status as RunStatus;
      if (!isTerminalRunStatus(status)) {
        following.untold = null;
      } else if (following.untold?.status !== status && own.status !== status) {
        following.untold = { runId, status };
      }
      if (asked === undefined && page.messages !== null) {
        const known = new Map(mine.map(({ seq, digest }) => [seq, digest]));
        asked = page.messages
          .filter(({ seq, digest }) => known.get(seq) !== digest)
          .map(({ seq }) => seq)
          .slice(0, 2_000);
      } else {
        asked = undefined;
      }
      if (page.tables !== null) {
        following.tablesAt = Date.now();
      }
      if (page.files !== null) {
        unfetched = await this.copyFiles(link, runId, page.files).then(
          () => undefined,
          (error: unknown) =>
            error instanceof Error ? error : new Error(String(error)),
        );
      }
      if (
        !page.more &&
        (cardsChanged ||
          JSON.stringify(state?.wire) !== JSON.stringify(page.wire))
      ) {
        await this.announce(runId);
      }
      if (page.run.status !== 'running' && page.tables === null && !page.more) {
        following.tablesAt = 0;
        continue;
      }
      if (!page.more && (asked === undefined || asked.length === 0)) {
        return unfetched;
      }
    }
  }

  private async ask(
    link: OpenLink,
    runId: string,
    request: Omit<CopyRequest, 'format'>,
  ): Promise<CopyPage> {
    return CopyPageSchema.parse(
      await this.client.json(link, {
        method: 'POST',
        path: `/v1/machine-exchange/chats/${runId}/copy`,
        body: { format: MACHINE_EXCHANGE_FORMAT, ...request },
        guest: false,
      }),
    );
  }

  /**
   * One page, whole or not at all: a cut between two leaves a copy the next one
   * goes on from. False when the copy was deleted meanwhile: only `first`, a
   * chat just started, makes a row.
   */
  private async write(
    link: OpenLink,
    runId: string,
    page: CopyPage,
    first?: { own: RawRow; source: CodeSource | null; unattended: string[] },
  ): Promise<boolean> {
    const wire = RunWireSchema.safeParse(page.wire);
    const written = await this.rows.fork().transactional(async (em) => {
      // Read inside: the user may have pinned, regrouped or deleted it since the page was asked for.
      const here = await this.rows.runRow(runId, em);
      const now = here ?? first?.own;
      if (
        now === undefined ||
        !this.runs.follows(runId, link.id) ||
        // A chat that does not run there is never written over with one that does.
        (here !== undefined && here.location !== machineLocation(link.id))
      ) {
        return false;
      }
      await this.rows.addItems(ofRun(runId, page.items), em);
      await this.rows.rewriteItems(runId, page.rewritten, em);
      // The row says how the chat stands there, so it waits for the last of the rows.
      if (page.more && here !== undefined && first === undefined) {
        return true;
      }
      const before = stateOf(now);
      const tables = { ...before?.tables };
      for (const { name, digest, rows } of page.tables ?? []) {
        await this.rows.replaceSideTable(runId, name, rows, em);
        tables[name] = digest;
      }
      const state: MachineState = {
        machine: { id: link.id, name: link.name, geniroId: link.geniroId },
        wire: wire.success ? wire.data : (before?.wire ?? page.wire),
        heardAt: new Date().toISOString(),
        gone: false,
        source: first?.source ?? before?.source ?? null,
        brought: before?.brought ?? null,
        unattended: first?.unattended ?? before?.unattended ?? [],
        tables,
      };
      const row = {
        ...copiedRow(page.run, now),
        id: runId,
        remote_state: JSON.stringify(state),
      };
      if (!(await this.rows.updateRun(runId, row, em))) {
        await this.rows.insertRun(row, em);
      }
      return true;
    });
    this.seqs.forget(runId);
    return written;
  }

  /** The chat was deleted there, which stopped its agent. What was copied stays readable. */
  private async markGone(runId: string, following: Following): Promise<void> {
    await this.cards.refresh(runId, false);
    const before = await this.rewriteState(
      runId,
      (state) => (state.gone ? null : { ...state, gone: true }),
      (own): RawRow => (isOver(own) ? {} : { status: 'cancelled' }),
    );
    if (before !== null && !isOver(before)) {
      following.untold = null;
      this.bus.publishRunStatus({ runId, status: 'cancelled' });
    }
  }

  /**
   * Tells the windows when `change` answered a new state, written with the
   * columns `beside` it. Answers the row as it stood before, null when nothing
   * was written.
   */
  private async rewriteState(
    runId: string,
    change: (state: MachineState) => MachineState | null,
    beside: (own: RawRow) => RawRow = () => ({}),
  ): Promise<RawRow | null> {
    const before = await this.rows.fork().transactional(async (em) => {
      const own = await this.rows.runRow(runId, em);
      const state = own === undefined ? null : stateOf(own);
      const next = state === null ? null : change(state);
      if (own === undefined || next === null) {
        return null;
      }
      const row = { ...beside(own), remote_state: JSON.stringify(next) };
      return (await this.rows.updateRun(runId, row, em)) ? own : null;
    });
    if (before !== null) {
      await this.announce(runId);
    }
    return before;
  }

  private async copyFiles(
    link: OpenLink,
    runId: string,
    files: readonly CopyFile[],
  ): Promise<void> {
    let room = MAX_COPIED_FILE_BYTES;
    // The small ones first: one long video never keeps the page it stands on away.
    for (const { path, size, stamp } of files.toSorted(
      (a, b) => a.size - b.size,
    )) {
      if (!this.runs.follows(runId, link.id)) {
        return;
      }
      const target = copiedPath(runId, path);
      if (target === null || size > room) {
        continue;
      }
      room -= size;
      const at = Number(stamp.split('-')[1]) / 1_000;
      const here = await stat(target).catch(() => null);
      if (
        here?.size === size &&
        Math.round(here.mtimeMs) === Math.round(at * 1_000)
      ) {
        continue;
      }
      const answer = await this.client.send(link, {
        method: 'GET',
        path: `/v1/machine-exchange/chats/${runId}/file?path=${encodeURIComponent(path)}`,
        guest: false,
        timeoutMs: FILE_TIMEOUT_MS,
      });
      if (answer.statusCode !== 200) {
        answer.resume();
        continue;
      }
      await mkdir(dirname(target), { recursive: true });
      const part = `${target}.part`;
      try {
        await pipeline(answer, createWriteStream(part));
        await utimes(part, at, at);
        if (!this.runs.follows(runId, link.id)) {
          await rm(part, { force: true });
          return;
        }
        await rename(part, target);
      } catch (error) {
        await rm(part, { force: true });
        throw error;
      }
    }
  }

  private async announce(runId: string): Promise<void> {
    this.bus.publishRunsChanged(await this.chats.runWiresOf([runId]));
  }

  private followingOf(runId: string): Following {
    const following = this.following.get(runId) ?? {
      running: null,
      again: false,
      timer: null,
      tablesAt: 0,
      failures: 0,
      untold: null,
      untoldAfter: null,
    };
    this.following.set(runId, following);
    return following;
  }
}

function stateOf(row: RawRow): MachineState | null {
  return typeof row.remote_state === 'string'
    ? readMachineState(row.remote_state)
    : null;
}

function isAwaited({ wire }: { wire: object }): boolean {
  return ((wire as Partial<RunWire>).awaiting ?? null) !== null;
}

function isOver(row: RawRow): boolean {
  return isTerminalRunStatus(row.status as RunStatus);
}

function ofRun(runId: string, rows: readonly RawRow[]): RawRow[] {
  return rows.filter((row) => row.run_id === runId);
}
