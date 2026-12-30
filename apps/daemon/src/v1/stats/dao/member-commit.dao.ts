import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { MemberCommit } from '../entity/member-commit.entity';
import type { StatsPeriod } from '../utils/stats-period';
import type { ActivityDatabase } from './usage-activity.dao';

interface MemberCommitDatabase extends Pick<
  ActivityDatabase,
  'usage_activity'
> {
  member_commits: {
    id: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    run_id: string;
    team_slug: string;
    member_id: string;
    sha: string;
    committed_at: number;
  };
}

export interface MemberCommitRow {
  runId: string;
  teamSlug: string;
  memberId: string;
  sha: string;
  committedAt: Date;
}

/** Commits by team member, one row per run and commit. */
@Injectable()
export class MemberCommitDao extends BaseDao<MemberCommit> {
  constructor(em: EntityManager) {
    super(em, MemberCommit);
  }

  /** Records the commits not recorded yet; a commit posted again is left as it was. */
  async record(
    rows: readonly MemberCommitRow[],
    txEm?: EntityManager,
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    const now = Date.now();
    await (txEm ?? this.em.fork())
      .getKysely<MemberCommitDatabase>({ convertValues: false })
      .insertInto('member_commits')
      .values(
        rows.map((row) => ({
          id: randomUUID(),
          created_at: now,
          updated_at: now,
          deleted_at: null,
          run_id: row.runId,
          team_slug: row.teamSlug,
          member_id: row.memberId,
          sha: row.sha,
          committed_at: row.committedAt.getTime(),
        })),
      )
      .onConflict((conflict) => conflict.columns(['run_id', 'sha']).doNothing())
      .execute();
  }

  /** When the first commit counted was made, by any team; null while none is. */
  async earliestAt(txEm?: EntityManager): Promise<Date | null> {
    const row = await (txEm ?? this.em.fork())
      .getKysely<MemberCommitDatabase>({ convertValues: false })
      .selectFrom('member_commits')
      .select((eb) => eb.fn.min<number | null>('committed_at').as('earliest'))
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    const earliest = row?.earliest ?? null;
    return earliest === null ? null : new Date(Number(earliest));
  }

  /** How many distinct commits each member of a team made in a period, over every run of it, or of the team based on it named: two runs in one folder list the same commit. */
  async countsBySlug(
    teamSlug: string,
    txEm?: EntityManager,
    child: string | null = null,
    period: Partial<StatsPeriod> = {},
  ): Promise<Map<string, number>> {
    let query = (txEm ?? this.em.fork())
      .getKysely<MemberCommitDatabase>({ convertValues: false })
      .selectFrom('member_commits')
      .select((eb) => [
        'member_id',
        eb.fn.count<number>('sha').distinct().as('commits'),
      ])
      .where('team_slug', '=', teamSlug)
      .where('deleted_at', 'is', null)
      .groupBy('member_id');
    if (child !== null) {
      query = query.where('run_id', 'in', (eb) =>
        eb
          .selectFrom('usage_activity')
          .select('usage_activity.run_id')
          .where('usage_activity.kind', '=', 'thread')
          .where('usage_activity.team_slug', '=', teamSlug)
          .where('usage_activity.team_child', '=', child),
      );
    }
    if (period.from !== undefined) {
      query = query.where('committed_at', '>=', period.from.getTime());
    }
    if (period.to !== undefined) {
      query = query.where('committed_at', '<', period.to.getTime());
    }
    const rows = await query.execute();
    return new Map(rows.map((row) => [row.member_id, Number(row.commits)]));
  }
}
