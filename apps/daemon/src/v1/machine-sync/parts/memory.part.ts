import type { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  counted,
  inLots,
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
  waiting,
} from '../../machines/adapters/synced-part';
import {
  answerRows,
  GivenRows,
  idSchema,
  isChanged,
  markOf,
  rowGivenSchema,
  rowGoneSchema,
  rowThereSchema,
} from '../../machines/utils/given-rows';
import { Memory } from '../../memory/entity/memory.entity';
import { MemoryHandleBlock } from '../../memory/entity/memory-handle-block.entity';
import { MemoryMark } from '../../memory/entity/memory-mark.entity';
import { MemoryConfigSchema } from '../../memory/memory.types';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryEventBus } from '../../memory/services/memory-events.bus';
import {
  HANDLES_PUT_ASIDE,
  MemoryReturns,
} from '../../memory/services/memory-returns.service';
import {
  arrived,
  markedMemory,
  TravellingMarkSchema,
  type TravellingMemory,
  TravellingMemorySchema,
} from '../../memory/utils/memory-travel';
import {
  HANDLES_THROUGH,
  handlesOf,
  type HomeStore,
  MEMORY_SETTINGS,
} from '../services/home-store';
import { HomeStores } from '../services/home-stores.service';
import { SettledReturns } from '../services/settled-returns.service';

const SETTINGS_MARK = 'memory-settings-mark';
const USED_THROUGH = 'memory-used-through';

const thereSchema = z.object({
  rows: z.array(rowThereSchema(TravellingMemorySchema)),
  marks: z.array(TravellingMarkSchema),
  used: z.array(z.object({ id: idSchema, at: z.iso.datetime() })),
  handlesLeft: z.number().int(),
  handlesUpTo: z.number().int(),
  settings: z.string().nullable().describe('The mark of the settings there'),
});
type There = z.infer<typeof thereSchema>;

const givenSchema = z.object({
  settings: z
    .object({
      mark: z.string(),
      memory: MemoryConfigSchema,
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable(),
  handles: z
    .object({ first: z.number().int(), last: z.number().int() })
    .nullable(),
  rows: z.array(rowGivenSchema(TravellingMemorySchema)),
  gone: z.array(rowGoneSchema),
  marks: z
    .array(z.object({ id: z.string(), at: z.iso.datetime() }))
    .describe('Marks the Mac has by now, each as it was told then'),
  usedThrough: z.iso.datetime().nullable(),
});
type Given = z.infer<typeof givenSchema>;

/** What the machine keeps of a Mac's memory, row by row. */
const entries = new GivenRows<TravellingMemory>('memory', {
  markNow: async (id, em) => {
    const row = await em.findOne(Memory, { id }, { refresh: true });
    return row === null ? null : markedMemory(row).mark;
  },
  put: async (row, em) => {
    const entry = arrived(row);
    await em.nativeDelete(Memory, { id: row.id });
    em.clear();
    await em.insert(Memory, entry);
    return markedMemory(entry).mark;
  },
  remove: async (id, em) => {
    await em.nativeDelete(MemoryMark, { memoryId: id });
    await em.nativeDelete(Memory, { id });
  },
});

/** The memory every agent shares, of the whole Mac and of the projects and teams at work on the machine. */
@Injectable()
export class MemoryPart extends SyncedPart<There, Given> {
  readonly id = 'memory';
  readonly title = 'Memory and knowledge';
  readonly thereSchema = thereSchema;
  readonly givenSchema = givenSchema;

  constructor(
    private readonly homes: HomeStores,
    private readonly memory: MemoryService,
    private readonly returns: MemoryReturns,
    private readonly events: MemoryEventBus,
    private readonly settled: SettledReturns,
  ) {
    super();
  }

  async read(home: string): Promise<There> {
    const store = await this.homes.open(home);
    return store.memory.inOrder(async () => {
      const em = store.fork();
      const rows = await em.find(Memory, {}, { filters: false });
      const through = await store.fact(USED_THROUGH);
      const blocks = await em.find(MemoryHandleBlock, {});
      return {
        rows: await entries.look(
          new Map(rows.map((row) => [row.id, markedMemory(row)])),
          em,
        ),
        marks: (await em.find(MemoryMark, { source: 'agent' })).map((mark) => ({
          id: mark.id,
          memoryId: mark.memoryId,
          threadId: mark.threadId,
          runId: mark.runId,
          memberId: mark.memberId,
          verdict: mark.verdict,
          reason: mark.reason,
          agentKind: mark.agentKind,
          model: mark.model,
          at: mark.updatedAt.toISOString(),
        })),
        used: rows.flatMap(({ id, lastUsedAt }) =>
          lastUsedAt !== null &&
          (through === null || lastUsedAt.toISOString() > through)
            ? [{ id, at: lastUsedAt.toISOString() }]
            : [],
        ),
        handlesLeft: (await handlesOf(em)).free.length,
        handlesUpTo: Math.max(0, ...blocks.map(({ last }) => last)),
        settings: await store.fact(SETTINGS_MARK),
      };
    });
  }

  override async unreturned(home: string): Promise<string[]> {
    const { rows, marks } = await this.read(home);
    const changed = rows.filter(isChanged).length;
    return [
      ...(changed === 0 ? [] : [counted(changed, 'note')]),
      ...(marks.length === 0 ? [] : [counted(marks.length, 'note rating')]),
    ];
  }

  async take(home: string, given: Given): Promise<void> {
    const store = await this.homes.open(home);
    await store.memory.inOrder(() =>
      store.fork().transactional(async (em) => {
        if (given.handles !== null) {
          await this.takeHandles(given.handles, em);
        }
        const { through } = await handlesOf(em);
        await store.setFact(HANDLES_THROUGH, String(through), em);
        await entries.take(given.rows, given.gone, em);
        for (const { id, at } of given.marks) {
          await em.nativeDelete(MemoryMark, { id, updatedAt: new Date(at) });
        }
        if (given.usedThrough !== null) {
          await store.setFact(USED_THROUGH, given.usedThrough, em);
        }
        if (given.settings !== null) {
          await this.takeSettings(store, given.settings, em);
        }
      }),
    );
    if (given.settings !== null) {
      store.memory.setConfig(given.settings.memory);
    }
  }

  async answer(
    there: There,
    machine: SyncedMachine,
  ): Promise<SyncAnswer<Given>> {
    const places = {
      projectIds: new Set(machine.projects.map(({ id }) => id)),
      teamSlugs: new Set(machine.teams),
    };
    const { enabled } = this.memory.settings;
    const [marks, used] = enabled ? [there.marks, there.used] : [[], []];
    const returned = await this.settled.settle(
      { geniroId: machine.geniroId, kind: this.id },
      there.rows.filter(isChanged),
      (rows) =>
        this.returns.take(
          { rows, marks, used },
          {
            projectIds: new Set(machine.known.projectIds),
            teamSlugs: new Set(machine.known.teams),
          },
          machine.name,
        ),
    );
    const shared = await this.returns.sharedWith(places);
    const { rows, gone } = answerRows(there.rows, shared, returned);
    const settings = {
      memory: this.memory.settings,
      projects: machine.projects.map(({ id, name }) => ({ id, name })),
    };
    const mark = markOf(settings);
    const nothing: Given = {
      settings: null,
      handles: null,
      rows: [],
      gone: [],
      marks: [],
      usedThrough: null,
    };
    const first: Given = {
      ...nothing,
      settings: there.settings === mark ? null : { mark, ...settings },
      handles:
        there.handlesLeft * 2 < HANDLES_PUT_ASIDE
          ? await this.returns.putAside(machine.geniroId, there.handlesUpTo)
          : null,
      gone,
      marks: marks.map(({ id, at }) => ({ id, at })),
      usedThrough:
        used
          .map(({ at }) => at)
          .toSorted()
          .at(-1) ?? null,
    };
    const lots = inLots(rows).map((lot, at) => ({
      ...(at === 0 ? first : nothing),
      rows: lot,
    }));
    return {
      gives: lots.filter((given) => markOf(given) !== markOf(nothing)),
      holds: shared.size === 0 ? null : counted(shared.size, 'note'),
      stayed: [
        ...waiting(returned.refused.size, 'note', machine.name, enabled),
        ...waiting(
          there.marks.length - marks.length,
          'note rating',
          machine.name,
          enabled,
        ),
      ],
    };
  }

  onChanged(listener: () => void): () => void {
    const listening = this.events.allChanges().subscribe(listener);
    const stop = this.memory.onConfigured(listener);
    return () => {
      listening.unsubscribe();
      stop();
    };
  }

  private async takeHandles(
    { first, last }: { first: number; last: number },
    em: EntityManager,
  ): Promise<void> {
    if ((await em.count(MemoryHandleBlock, { first })) === 0) {
      const block = new MemoryHandleBlock();
      block.geniroId = '';
      block.first = first;
      block.last = last;
      em.persist(block);
      await em.flush();
    }
  }

  private async takeSettings(
    store: HomeStore,
    { mark, memory, projects }: NonNullable<Given['settings']>,
    em: EntityManager,
  ): Promise<void> {
    await store.setProjects(projects, em);
    await store.setFact(MEMORY_SETTINGS, JSON.stringify(memory), em);
    await store.setFact(SETTINGS_MARK, mark, em);
  }
}
