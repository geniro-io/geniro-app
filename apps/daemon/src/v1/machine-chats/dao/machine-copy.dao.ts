import type { EntityClass } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { MACHINE_LOCATION_PREFIX } from '../../machines/machines.types';
import { AgentFlag } from '../../runs/entity/agent-flag.entity';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Goal } from '../../runs/entity/goal.entity';
import { GoalCheck } from '../../runs/entity/goal-check.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { ReviewComment } from '../../runs/entity/review-comment.entity';
import { Run } from '../../runs/entity/run.entity';
import { SessionContextReading } from '../../runs/entity/session-context-reading.entity';
import { UiSurface } from '../../runs/entity/ui-surface.entity';
import { WallTurn } from '../../runs/entity/wall-turn.entity';
import { MemberCommit } from '../../stats/entity/member-commit.entity';
import { ToolCallEvent } from '../../stats/entity/tool-call-event.entity';
import { UsageActivity } from '../../stats/entity/usage-activity.entity';
import { UsageEvent } from '../../stats/entity/usage-event.entity';

/** A row as SQLite holds it, by column name. */
export type RawRow = Record<string, string | number | null>;

type RawDatabase = Record<string, RawRow>;

/** Everything of a chat besides its row and its transcript that a list, a page or a figure reads. */
const SIDE_TABLES: readonly EntityClass<object>[] = [
  NodeState,
  CallContext,
  WallTurn,
  Goal,
  GoalCheck,
  ReviewComment,
  UiSurface,
  SessionContextReading,
  UsageEvent,
  UsageActivity,
  ToolCallEvent,
  MemberCommit,
  AgentFlag,
];

/** Rows of one statement: SQLite takes a bounded number of values. */
const INSERT_ROWS = 50;

/**
 * Reads and writes the rows of one chat as they stand in the database, for the
 * copy of a chat another Geniro runs. No entity hook or event sees them: every
 * column, the promoted ones too, was worked out where the chat runs.
 */
@Injectable()
export class MachineCopyDao {
  constructor(private readonly em: EntityManager) {}

  fork(): EntityManager {
    return this.em.fork();
  }

  runRow(runId: string, em = this.fork()): Promise<RawRow | undefined> {
    return this.db(em)
      .selectFrom('runs')
      .selectAll()
      .where('id', '=', runId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
  }

  /** What a card of the chat asks, as its row stands here. */
  async cardOf(
    runId: string,
    requestId: string,
  ): Promise<{ toolName?: unknown; input?: unknown } | null> {
    const row = await this.db(this.fork())
      .selectFrom('items')
      .select('payload')
      .where('run_id', '=', runId)
      .where('kind', '=', 'approval_request')
      .where('payload_id', '=', requestId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    return row === undefined
      ? null
      : (JSON.parse(String(row.payload)) as { toolName?: unknown });
  }

  /** Every chat kept here as a copy, with the machine it runs on. */
  async machineRuns(): Promise<{ id: string; machineId: string }[]> {
    const rows = await this.db(this.fork())
      .selectFrom('runs')
      .select(['id', 'location'])
      .where('location', 'like', `${MACHINE_LOCATION_PREFIX}%`)
      .where('deleted_at', 'is', null)
      .execute();
    return rows.map(({ id, location }) => ({
      id: String(id),
      machineId: String(location).slice(MACHINE_LOCATION_PREFIX.length),
    }));
  }

  /** The chats the user has in this Geniro's own window, those last active first: none another Geniro started, none of the app's own. */
  async ownChats(limit: number): Promise<string[]> {
    const rows = await this.db(this.fork())
      .selectFrom('runs')
      .select('id')
      .where('deleted_at', 'is', null)
      .where('archived_at', 'is', null)
      .where('home', 'is', null)
      .where('location', 'is', null)
      .where('edits_team_slug', 'is', null)
      .where('edits_project_id', 'is', null)
      .where('analysis_source_run_id', 'is', null)
      .where('analysis_team_slug', 'is', null)
      .where('analysis_purpose', 'is', null)
      .where('command_center', 'is', null)
      .orderBy('updated_at', 'desc')
      .limit(limit)
      .execute();
    return rows.map(({ id }) => String(id));
  }

  /** The chat's rows after `afterSeq`, none past `through`, oldest first. */
  itemsAfter(
    runId: string,
    afterSeq: number,
    through: number,
    limit: number,
    em = this.fork(),
  ): Promise<RawRow[]> {
    return this.db(em)
      .selectFrom('items')
      .selectAll()
      .where('run_id', '=', runId)
      .where('seq', '>', afterSeq)
      .where('seq', '<=', through)
      .orderBy('seq')
      .limit(limit)
      .execute();
  }

  async itemsAt(
    runId: string,
    seqs: readonly number[],
    em = this.fork(),
  ): Promise<RawRow[]> {
    return seqs.length === 0
      ? []
      : this.db(em)
          .selectFrom('items')
          .selectAll()
          .where('run_id', '=', runId)
          .where('seq', 'in', [...seqs])
          .execute();
  }

  /** The user's messages up to `through`: the one kind of row that is written over after it was read. */
  userMessages(
    runId: string,
    through: number,
    em = this.fork(),
  ): Promise<RawRow[]> {
    return this.db(em)
      .selectFrom('items')
      .select(['seq', 'payload'])
      .where('run_id', '=', runId)
      .where('kind', '=', 'message')
      .where('role', '=', 'user')
      .where('seq', '<=', through)
      .orderBy('seq')
      .execute();
  }

  async sideTables(
    runId: string,
    em = this.fork(),
  ): Promise<{ name: string; rows: RawRow[] }[]> {
    const tables: { name: string; rows: RawRow[] }[] = [];
    for (const entity of SIDE_TABLES) {
      const { name, keys } = this.tableOf(entity);
      let query = this.db(em)
        .selectFrom(name)
        .selectAll()
        .where('run_id', '=', runId);
      for (const key of keys) {
        query = query.orderBy(key);
      }
      tables.push({ name, rows: await query.execute() });
    }
    return tables;
  }

  /** Adds transcript rows; one that is here already is left as it stands. */
  async addItems(rows: readonly RawRow[], em: EntityManager): Promise<void> {
    await this.insert(Item, rows, em);
  }

  async rewriteItems(
    runId: string,
    rows: readonly RawRow[],
    em: EntityManager,
  ): Promise<void> {
    for (const row of rows) {
      await this.db(em)
        .updateTable('items')
        .set({ payload: row.payload ?? '', updated_at: row.updated_at ?? 0 })
        .where('run_id', '=', runId)
        .where('seq', '=', row.seq ?? -1)
        .execute();
    }
  }

  /** Puts a table's rows of this chat in place of the ones here. */
  async replaceSideTable(
    runId: string,
    name: string,
    rows: readonly RawRow[],
    em: EntityManager,
  ): Promise<void> {
    const entity = SIDE_TABLES.find(
      (candidate) => this.tableOf(candidate).name === name,
    );
    if (entity === undefined) {
      return;
    }
    await this.db(em).deleteFrom(name).where('run_id', '=', runId).execute();
    await this.insert(
      entity,
      rows.filter((row) => row.run_id === runId),
      em,
    );
  }

  /** Writes these columns alone; false when the chat is not here. */
  async updateRun(
    runId: string,
    row: RawRow,
    em: EntityManager,
  ): Promise<boolean> {
    const { id: _id, ...changes } = this.known(Run, row);
    const updated = await this.db(em)
      .updateTable('runs')
      .set(changes)
      .where('id', '=', runId)
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n;
  }

  async insertRun(row: RawRow, em: EntityManager): Promise<void> {
    await this.db(em).insertInto('runs').values(this.known(Run, row)).execute();
  }

  private async insert(
    entity: EntityClass<object>,
    rows: readonly RawRow[],
    em: EntityManager,
  ): Promise<void> {
    const { name } = this.tableOf(entity);
    for (let from = 0; from < rows.length; from += INSERT_ROWS) {
      await this.db(em)
        .insertInto(name)
        .values(
          rows
            .slice(from, from + INSERT_ROWS)
            .map((row) => this.known(entity, row)),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }
  }

  /** The columns this build has: another build's may differ within one format. */
  private known(entity: EntityClass<object>, row: RawRow): RawRow {
    return Object.fromEntries(
      this.tableOf(entity).columns.flatMap((column) =>
        row[column] === undefined ? [] : [[column, row[column]]],
      ),
    );
  }

  private tableOf(entity: EntityClass<object>): {
    name: string;
    columns: string[];
    keys: string[];
  } {
    const meta = this.em.getMetadata(entity);
    const columnsOf = (props: readonly { fieldNames?: string[] }[]) =>
      props.flatMap(({ fieldNames }) => fieldNames ?? []);
    return {
      name: meta.tableName,
      columns: columnsOf(meta.props),
      keys: columnsOf(meta.getPrimaryProps()),
    };
  }

  private db(em: EntityManager) {
    return em.getKysely<RawDatabase>({ convertValues: false });
  }
}
