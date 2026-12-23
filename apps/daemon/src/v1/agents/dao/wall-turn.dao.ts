import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';
import { sql } from 'kysely';

import { WallTurn } from '../../runs/entity/wall-turn.entity';
import { positive } from '../utils/positive-figure';

/**
 * `wall_turns` as SQLite stores it — the shape its typed Kysely builder is
 * handed. Each column is typed off the entity property it stores, so a renamed
 * or retyped field fails the build; dates are the stored epoch milliseconds,
 * since value conversion is off.
 */
interface WallTurnDatabase {
  wall_turns: {
    run_id: WallTurn['runId'];
    seq: WallTurn['seq'];
    member_id: WallTurn['memberId'];
    ms: WallTurn['ms'];
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
  };
}

/** Run ids per {@link WallTurnDao.chatSums} query. */
const CHAT_SUM_BATCH = 500;

/** Turns per {@link WallTurnDao.record} insert. */
const RECORD_BATCH = 500;

/** One measured turn to record — the fold's answer for one member or chat. */
export interface WallTurnRecord {
  seq: number;
  memberId: string | null;
  ms: number;
}

/**
 * The ledger of turns measured by the wall clock (`WallTurn`). Insert-only:
 * a turn is recorded once, by its `(runId, seq)` key, and never updated.
 */
@Injectable()
export class WallTurnDao extends BaseDao<WallTurn> {
  constructor(em: EntityManager) {
    super(em, WallTurn);
  }

  /**
   * Record these turns, ignoring every one already recorded
   * (`INSERT … ON CONFLICT DO NOTHING`, one statement per
   * {@link RECORD_BATCH} turns). Each turn is its own row under its own key,
   * so any number of concurrent catch-ups land it exactly once, and a crash
   * at any point leaves only whole turns recorded — the next catch-up adds
   * the rest. A non-positive figure is not a measurement and is not written.
   *
   * A turn is written only while its own transcript row is there, in the same
   * statement: a thread deleted while a catch-up was folding its rows leaves
   * nothing behind, since the teardown destroys the transcript first.
   */
  async record(
    runId: string,
    turns: readonly WallTurnRecord[],
    txEm?: EntityManager,
  ): Promise<void> {
    const measured = turns.filter((turn) => positive(turn.ms));
    const db = (txEm ?? this.em.fork()).getKysely<WallTurnDatabase>({
      convertValues: false,
    });
    const now = Date.now();
    for (let at = 0; at < measured.length; at += RECORD_BATCH) {
      const batch = JSON.stringify(
        measured
          .slice(at, at + RECORD_BATCH)
          .map(({ seq, memberId, ms }) => [seq, memberId, Math.round(ms)]),
      );
      await sql`
        insert into wall_turns
          (run_id, seq, member_id, ms, created_at, updated_at, deleted_at)
        select ${runId}, turn.value ->> 0, turn.value ->> 1, turn.value ->> 2,
          ${now}, ${now}, null
        from json_each(${batch}) as turn
        where exists (
          select 1 from items
          where items.run_id = ${runId} and items.seq = turn.value ->> 0
        )
        on conflict (run_id, seq) do nothing
      `.execute(db);
    }
  }

  /** Every recorded turn of these runs, keyed `${runId}\u0000${seq}`. */
  async turnsOfRuns(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, number>> {
    const db = (txEm ?? this.em.fork()).getKysely<WallTurnDatabase>({
      convertValues: false,
    });
    const out = new Map<string, number>();
    for (let at = 0; at < runIds.length; at += CHAT_SUM_BATCH) {
      const rows = await db
        .selectFrom('wall_turns')
        .select(['run_id', 'seq', 'ms'])
        .where('run_id', 'in', runIds.slice(at, at + CHAT_SUM_BATCH))
        .where('deleted_at', 'is', null)
        .execute();
      for (const row of rows) {
        out.set(wallTurnKey(row.run_id, row.seq), Number(row.ms));
      }
    }
    return out;
  }

  /**
   * The run's whole recorded wall time — every member's and a chat's alike —
   * only the turns that ended at or before `throughSeq` when it is given.
   */
  async runSum(
    runId: string,
    txEm?: EntityManager,
    throughSeq?: number,
  ): Promise<number> {
    let query = (txEm ?? this.em.fork())
      .getKysely<WallTurnDatabase>({ convertValues: false })
      .selectFrom('wall_turns')
      .select((eb) => eb.fn.sum<number>('ms').as('ms'))
      .where('run_id', '=', runId)
      .where('deleted_at', 'is', null);
    if (throughSeq !== undefined) {
      query = query.where('seq', '<=', throughSeq);
    }
    const row = await query.executeTakeFirst();
    return Number(row?.ms ?? 0);
  }

  /**
   * Each team member's recorded wall time in this run, by member id — only
   * the turns that ended at or before `throughSeq` when it is given.
   */
  async nodeSums(
    runId: string,
    txEm?: EntityManager,
    throughSeq?: number,
  ): Promise<Map<string, number>> {
    let query = (txEm ?? this.em.fork())
      .getKysely<WallTurnDatabase>({ convertValues: false })
      .selectFrom('wall_turns')
      .select((eb) => ['member_id', eb.fn.sum<number>('ms').as('ms')])
      .where('run_id', '=', runId)
      .where('member_id', 'is not', null)
      .where('deleted_at', 'is', null);
    if (throughSeq !== undefined) {
      query = query.where('seq', '<=', throughSeq);
    }
    const rows = await query.groupBy('member_id').execute();
    const out = new Map<string, number>();
    for (const row of rows) {
      if (row.member_id !== null) {
        out.set(row.member_id, Number(row.ms));
      }
    }
    return out;
  }

  /**
   * Each recorded team-member turn of this run, by the seq of the
   * `turn_complete` that ended it — what a call's own worked time is summed
   * from, since the ledger keys a turn by its row and that row names its call.
   */
  async nodeTurnsBySeq(
    runId: string,
    txEm?: EntityManager,
  ): Promise<Map<number, number>> {
    const rows = await (txEm ?? this.em.fork())
      .getKysely<WallTurnDatabase>({ convertValues: false })
      .selectFrom('wall_turns')
      .select(['seq', 'ms'])
      .where('run_id', '=', runId)
      .where('member_id', 'is not', null)
      .where('deleted_at', 'is', null)
      .execute();
    return new Map(rows.map((row) => [Number(row.seq), Number(row.ms)]));
  }

  /**
   * Each of these runs' 1:1-chat wall time (the rows with no member), by run id
   * — one query, for a listing of many.
   */
  async chatSums(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const db = (txEm ?? this.em.fork()).getKysely<WallTurnDatabase>({
      convertValues: false,
    });
    // Batched so a long listing stays far inside SQLite's bound-variable cap.
    for (let at = 0; at < runIds.length; at += CHAT_SUM_BATCH) {
      const rows = await db
        .selectFrom('wall_turns')
        .select((eb) => ['run_id', eb.fn.sum<number>('ms').as('ms')])
        .where('run_id', 'in', runIds.slice(at, at + CHAT_SUM_BATCH))
        .where('member_id', 'is', null)
        .where('deleted_at', 'is', null)
        .groupBy('run_id')
        .execute();
      for (const row of rows) {
        out.set(row.run_id, Number(row.ms));
      }
    }
    return out;
  }
}

/** The key {@link WallTurnDao.turnsOfRuns} files a turn under. */
export function wallTurnKey(runId: string, seq: number): string {
  return `${runId}\u0000${seq}`;
}
