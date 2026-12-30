import { createHash } from 'node:crypto';

import type { EntityManager } from '@mikro-orm/sqlite';
import { z } from 'zod';

import { GivenRow } from '../given-row';

/** One row as it stands on the machine, beside what the Mac last gave of it. */
export const rowThereSchema = <Row extends z.ZodType>(row: Row) =>
  z.object({
    id: z.string().max(200),
    base: z
      .string()
      .max(100)
      .nullable()
      .describe('The mark the Mac gave it with; null for a row made there'),
    now: z
      .string()
      .max(100)
      .nullable()
      .describe('The mark of what stands there; null when it is gone'),
    row: row.nullable().describe('Said only when it was changed there'),
  });
export interface RowThere<Row> {
  id: string;
  base: string | null;
  now: string | null;
  row: Row | null;
}

/** The id of something of the user's, as the Mac made it: not every one is a UUID, and one names a folder. */
export const idSchema = z.string().regex(/^[\w-]{1,200}$/);

export const rowGivenSchema = <Row extends z.ZodType>(row: Row) =>
  z.object({
    id: z.string().max(200),
    mark: z.string().max(100),
    over: z
      .string()
      .max(100)
      .nullable()
      .describe('What the Mac saw standing there: only that is written over'),
    taken: z
      .boolean()
      .describe(
        'The Mac has just what it saw there, so what came since is new',
      ),
    row,
  });
export interface RowGiven<Row> {
  id: string;
  mark: string;
  over: string | null;
  taken: boolean;
  row: Row;
}

export const rowGoneSchema = z.object({
  id: z.string().max(200),
  over: z.string().max(100).nullable(),
});
export type RowGone = z.infer<typeof rowGoneSchema>;

/** A row of the Mac's with its mark. */
export interface MarkedRow<Row> {
  mark: string;
  row: Row;
}

/** What became of the rows changed on the machine, by id. */
export interface RowsReturned {
  /** The Mac now has them as they stood there. */
  taken: ReadonlySet<string>;
  /** Not to be had on the Mac now, and left where they are. */
  refused: ReadonlySet<string>;
}

/** Whether the Mac has not heard of how the row stands there: written, changed or deleted since it was given. */
export function isChanged({ base, now, row }: RowThere<unknown>): boolean {
  return row !== null || (now === null && base !== null);
}

/** A short name for a value, alike for equal values. */
export function markOf(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex')
    .slice(0, 16);
}

/** What the machine lacks of `wanted`, and what it holds that is not wanted there any more. */
export function answerRows<Row>(
  there: readonly RowThere<Row>[],
  wanted: ReadonlyMap<string, MarkedRow<Row>>,
  { taken, refused }: RowsReturned,
): { rows: RowGiven<Row>[]; gone: RowGone[] } {
  const known = new Map(there.map((row) => [row.id, row]));
  return {
    rows: [...wanted].flatMap(([id, { mark, row }]) => {
      const now = known.get(id);
      const stands =
        now !== undefined && now.base === mark && now.row === null && now.now;
      return stands || refused.has(id)
        ? []
        : [{ id, mark, row, over: now?.now ?? null, taken: taken.has(id) }];
    }),
    gone: there
      .filter(({ id }) => !wanted.has(id) && !refused.has(id))
      .map(({ id, now }) => ({ id, over: now })),
  };
}

/** How one kind of row is kept on the machine. */
export interface RowKeeper<Row> {
  /** The mark of what stands there now, or null. */
  markNow(id: string, em: EntityManager): Promise<string | null>;
  /** Puts the row there as the Mac has it, and answers its mark. */
  put(row: Row, em: EntityManager): Promise<string>;
  remove(id: string, em: EntityManager): Promise<void>;
}

/**
 * The machine's side: which rows were changed since the Mac gave them, and
 * taking new ones without writing over a change the Mac has not seen.
 */
export class GivenRows<Row> {
  constructor(
    private readonly kind: string,
    private readonly keeper: RowKeeper<Row>,
  ) {}

  async look(
    current: ReadonlyMap<string, MarkedRow<Row>>,
    em: EntityManager,
  ): Promise<RowThere<Row>[]> {
    const given = new Map(
      (await em.find(GivenRow, { kind: this.kind })).map((row) => [
        row.rowId,
        row,
      ]),
    );
    return [...new Set([...given.keys(), ...current.keys()])].map((id) => {
      const base = given.get(id);
      const now = current.get(id);
      return {
        id,
        base: base?.mark ?? null,
        now: now?.mark ?? null,
        row: now === undefined || now.mark === base?.laid ? null : now.row,
      };
    });
  }

  /** In one transaction of the caller's, alone among the writes of that store. */
  async take(
    rows: readonly RowGiven<Row>[],
    gone: readonly RowGone[],
    em: EntityManager,
  ): Promise<void> {
    for (const { id, over } of gone) {
      const now = await this.keeper.markNow(id, em);
      if (now === over) {
        await this.keeper.remove(id, em);
        await em.nativeDelete(GivenRow, { kind: this.kind, rowId: id });
      }
    }
    for (const { id, mark, over, taken, row } of rows) {
      const now = await this.keeper.markNow(id, em);
      if (now === over) {
        await this.note(id, mark, await this.keeper.put(row, em), em);
      } else if (taken && over !== null) {
        await this.note(id, mark, over, em);
      }
    }
  }

  private async note(
    rowId: string,
    mark: string,
    laid: string,
    em: EntityManager,
  ): Promise<void> {
    await em.upsert(GivenRow, { kind: this.kind, rowId, mark, laid });
  }
}
