import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type { RowsReturned, RowThere } from '../../machines/utils/given-rows';
import { MemoryDao } from '../dao/memory.dao';
import { MemoryReviewFindingDao } from '../dao/memory-review-finding.dao';
import { Memory } from '../entity/memory.entity';
import { MemoryHandleBlock } from '../entity/memory-handle-block.entity';
import { markForgotten } from '../utils/memory-forget-stamp';
import { memoryTextHash } from '../utils/memory-pairs';
import { markPaths, stampSource } from '../utils/memory-row-stamp';
import {
  type MarkedMemories,
  markedMemory,
  saysAsMarked,
  type TravellingMark,
  type TravellingMemory,
} from '../utils/memory-travel';
import { MemoryService } from './memory.service';
import { MemoryEventBus } from './memory-events.bus';
import { MemoryMarksService } from './memory-marks.service';

/** Handles put aside for a machine at once. */
export const HANDLES_PUT_ASIDE = 100;
/** Where a machine's handles begin: far enough that the ones given here stay in a row for long. */
const HANDLES_APART = 1_000;

const QUOTE_CHARS = 300;

/** The places whose entries are on a machine. */
export interface MemoryPlaces {
  projectIds: ReadonlySet<string>;
  teamSlugs: ReadonlySet<string>;
}

/** What chats on a machine did to the entries they were given, said by that machine. */
export interface MemoryReturned {
  rows: readonly RowThere<TravellingMemory>[];
  marks: readonly TravellingMark[];
  used: readonly { id: string; at: string }[];
}

/**
 * This Mac's side of the entries its chats on other machines work with. What
 * comes back stands as an agent's write, whatever the machine says of it, and
 * an entry changed on both sides keeps this Mac's text, with the other beside
 * it for the user to choose.
 */
@Injectable()
export class MemoryReturns {
  constructor(
    private readonly em: EntityManager,
    private readonly memories: MemoryDao,
    private readonly findings: MemoryReviewFindingDao,
    private readonly marks: MemoryMarksService,
    private readonly memory: MemoryService,
    private readonly events: MemoryEventBus,
  ) {}

  /** The entries a machine is to hold, each with its mark. */
  async sharedWith(places: MemoryPlaces): Promise<MarkedMemories> {
    const rows = await this.memories.getAll(
      { status: { $in: ['active', 'pending'] } },
      undefined,
      this.em.fork(),
    );
    return new Map(
      rows
        .filter((row) => isIn(row, places))
        .map((row) => [row.id, markedMemory(row)]),
    );
  }

  /** `where` is the machine's name, for the words the user reads. */
  take(
    { rows, marks, used }: MemoryReturned,
    places: MemoryPlaces,
    where: string,
  ): Promise<RowsReturned> {
    return this.memory.inOrder(async () => {
      const taken = new Set<string>();
      const refused = new Set<string>();
      for (const { id, base, row } of rows) {
        if (row === null) {
          continue;
        }
        if (row.id !== id || !(await this.mayTake(row, places))) {
          refused.add(id);
        } else if (await this.takeOne(row, base, where)) {
          taken.add(id);
        }
      }
      await this.takeMarks(marks, places);
      await this.takeUses(used, places);
      return { taken, refused };
    });
  }

  /** The handles a machine takes next: the ones put aside past `upTo`, else new ones. */
  putAside(
    geniroId: string,
    upTo: number,
  ): Promise<{ first: number; last: number }> {
    return this.memory.inOrder(async () => {
      const em = this.em.fork();
      const blocks = await em.find(
        MemoryHandleBlock,
        {},
        { orderBy: { last: 'desc' } },
      );
      for (const { first, last } of blocks.filter(
        (block) => block.geniroId === geniroId && block.first > upTo,
      )) {
        const taken = await em.count(
          Memory,
          { handle: { $gte: first, $lte: last } },
          { filters: false },
        );
        if (taken === 0) {
          return { first, last };
        }
      }
      const highest = Math.max(
        await this.memories.highestHandle(blocks, em),
        blocks[0]?.last ?? 0,
      );
      const block = new MemoryHandleBlock();
      block.geniroId = geniroId;
      block.first = (Math.floor(highest / HANDLES_APART) + 1) * HANDLES_APART;
      block.last = block.first + HANDLES_PUT_ASIDE - 1;
      em.persist(block);
      await em.flush();
      return { first: block.first, last: block.last };
    });
  }

  /** By the settings and the entry of this Mac as they are now, whatever they were when the chat there wrote. */
  private async mayTake(
    row: TravellingMemory,
    places: MemoryPlaces,
  ): Promise<boolean> {
    if (!this.memory.settings.enabled || !isIn(row, places)) {
      return false;
    }
    if (
      row.status !== 'forgotten' &&
      this.memory.refusalOfAgent(row) !== null
    ) {
      return false;
    }
    const mine = await this.memories.getById(row.id, this.em.fork());
    return mine === null || isIn(mine, places);
  }

  /** Whether this Mac has just that text afterwards. */
  private async takeOne(
    row: TravellingMemory,
    base: string | null,
    where: string,
  ): Promise<boolean> {
    const em = this.em.fork();
    const mine = await this.memories.getById(row.id, em);
    if (mine === null) {
      if (row.status !== 'forgotten') {
        await this.add(row, base === null ? row.id : null, base !== null, em);
      }
      return base === null;
    }
    const now = markedMemory(mine).row;
    if (sameText(now, row)) {
      return true;
    }
    const untouched =
      base === null
        ? mine.sourceRunId === row.sourceRunId && mine.approvedAt === null
        : saysAsMarked(now, base);
    if (row.status === 'forgotten') {
      if (untouched && !this.reviewed) {
        await this.forget(mine, row, em);
      }
      return false;
    }
    if (untouched && !this.reviewed && mine.status === 'active') {
      await this.rewrite(mine, row, em);
      return true;
    }
    await this.setBeside(mine, row, where, em);
    return false;
  }

  /** Agents' writes wait for the user. */
  private get reviewed(): boolean {
    return this.memory.settings.agentWrites === 'pending';
  }

  /** `asked`: the user has this entry gone, so they decide about it whatever agents may do. */
  private async add(
    row: TravellingMemory,
    id: string | null,
    asked: boolean,
    em: EntityManager,
  ): Promise<Memory> {
    const entry = new Memory();
    if (id !== null) {
      entry.id = id;
    }
    entry.handle = (await this.isPutAside(row.handle, em))
      ? row.handle
      : await this.memories.nextHandle(em);
    entry.projectId = row.projectId;
    entry.teamSlug = row.teamSlug;
    entry.status = asked || this.reviewed ? 'pending' : 'active';
    entry.rev = id === null ? 1 : row.rev;
    entry.lastUsedAt = null;
    write(entry, row);
    em.persist(entry);
    await em.flush();
    this.memory.announce(entry, 'created');
    return entry;
  }

  private async rewrite(
    mine: Memory,
    row: TravellingMemory,
    em: EntityManager,
  ): Promise<void> {
    mine.rev = Math.max(mine.rev + 1, row.rev);
    write(mine, row);
    await em.flush();
    this.memory.announce(mine, 'updated');
  }

  private async forget(
    mine: Memory,
    row: TravellingMemory,
    em: EntityManager,
  ): Promise<void> {
    mine.statusBeforeForget = mine.status;
    mine.status = 'forgotten';
    mine.forgetReason = row.forgetReason;
    markForgotten(mine, new Date());
    mine.rev = Math.max(mine.rev + 1, row.rev);
    await em.flush();
    this.memory.announce(mine, 'forgotten');
  }

  /** Both texts stay: the user chooses in the Conflicts of the clean-up. */
  private async setBeside(
    mine: Memory,
    row: TravellingMemory,
    where: string,
    em: EntityManager,
  ): Promise<void> {
    const [there] = await this.memories.getAll(
      {
        title: row.title.trim(),
        body: row.body.trim(),
        projectId: row.projectId,
        teamSlug: row.teamSlug,
        status: { $in: ['active', 'pending'] },
      },
      undefined,
      em,
    );
    if (there !== undefined) {
      return;
    }
    const other = await this.add(row, null, mine.status === 'forgotten', em);
    if (row.sourceAgentKind === null || mine.status === 'forgotten') {
      return;
    }
    const [a, b] = mine.id < other.id ? [mine, other] : [other, mine];
    await this.findings.record(
      [
        {
          memoryAId: a.id,
          memoryBId: b.id,
          hashA: memoryTextHash(a.title, a.body),
          hashB: memoryTextHash(b.title, b.body),
          outcome: 'contradicts',
          quoteA: apartFrom(a.body, b.body),
          quoteB: apartFrom(b.body, a.body),
          reason: `Changed on this Mac and by a chat on ${where} at the same time. m${mine.handle} is the text of this Mac, m${other.handle} the one from ${where}.`,
          agentKind: row.sourceAgentKind,
          model: row.sourceModel,
        },
      ],
      new Date(),
      em,
    );
    this.events.publish({
      memoryId: null,
      change: 'findings',
      status: 'active',
      projectId: null,
      teamSlug: null,
    });
  }

  private async takeMarks(
    marks: readonly TravellingMark[],
    places: MemoryPlaces,
  ): Promise<void> {
    const em = this.em.fork();
    const known = new Set(
      (
        await this.memories.getByIds(
          marks.map(({ memoryId }) => memoryId),
          em,
        )
      )
        .filter((row) => isIn(row, places))
        .map(({ id }) => id),
    );
    const wanted = marks.filter(({ memoryId }) => known.has(memoryId));
    for (const { id: _id, at, ...mark } of wanted) {
      await this.marks.record(
        { ...mark, source: 'agent', evidenceSeq: null },
        new Date(at),
        em,
      );
    }
    if (wanted.length > 0) {
      await this.memory.settleMarks(
        [...new Set(wanted.map(({ memoryId }) => memoryId))],
        em,
      );
    }
  }

  private async takeUses(
    used: MemoryReturned['used'],
    places: MemoryPlaces,
  ): Promise<void> {
    const now = Date.now();
    const at = new Map(
      used.map((use) => [use.id, new Date(Math.min(Date.parse(use.at), now))]),
    );
    const rows = await this.memories.getByIds([...at.keys()], this.em.fork());
    for (const { id, lastUsedAt } of rows.filter((row) => isIn(row, places))) {
      const use = at.get(id);
      if (use !== undefined && (lastUsedAt === null || use > lastUsedAt)) {
        await this.memories.touch([id], use);
      }
    }
  }

  private async isPutAside(
    handle: number,
    em: EntityManager,
  ): Promise<boolean> {
    const block = await em.findOne(MemoryHandleBlock, {
      first: { $lte: handle },
      last: { $gte: handle },
    });
    return (
      block !== null &&
      (await em.count(Memory, { handle }, { filters: false })) === 0
    );
  }
}

function isIn(
  { projectId, teamSlug }: Pick<Memory, 'projectId' | 'teamSlug'>,
  { projectIds, teamSlugs }: MemoryPlaces,
): boolean {
  return (
    (projectId === null || projectIds.has(projectId)) &&
    (teamSlug === null || teamSlugs.has(teamSlug))
  );
}

function write(entry: Memory, row: TravellingMemory): void {
  entry.title = row.title.trim();
  entry.body = row.body.trim();
  entry.type = row.type;
  entry.statesRule = row.statesRule;
  markPaths(entry);
  stampSource(entry, {
    kind: 'agent',
    runId: row.sourceRunId ?? '',
    agentKind: row.sourceAgentKind,
    model: row.sourceModel,
  });
  entry.sourceRunId = row.sourceRunId;
}

/** The first line of a text that the other lacks, as the user is shown where they differ. */
function apartFrom(body: string, other: string): string {
  const lines = body.split('\n').filter((line) => line.trim() !== '');
  const known = new Set(other.split('\n'));
  return (lines.find((line) => !known.has(line)) ?? lines[0] ?? '').slice(
    0,
    QUOTE_CHARS,
  );
}

function sameText(mine: TravellingMemory, theirs: TravellingMemory): boolean {
  return (
    mine.title === theirs.title.trim() &&
    mine.body === theirs.body.trim() &&
    mine.type === theirs.type &&
    (mine.status === 'forgotten') === (theirs.status === 'forgotten')
  );
}
