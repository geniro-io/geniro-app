import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { MemberCommit } from '../entity/member-commit.entity';

interface MemberCommitDatabase {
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

  /** How many distinct commits each member of a team made, over every run of it: two runs in one folder list the same commit. */
  async countsBySlug(
    teamSlug: string,
    txEm?: EntityManager,
  ): Promise<Map<string, number>> {
    const rows = await (txEm ?? this.em.fork())
      .getKysely<MemberCommitDatabase>({ convertValues: false })
      .selectFrom('member_commits')
      .select((eb) => [
        'member_id',
        eb.fn.count<number>('sha').distinct().as('commits'),
      ])
      .where('team_slug', '=', teamSlug)
      .where('deleted_at', 'is', null)
      .groupBy('member_id')
      .execute();
    return new Map(rows.map((row) => [row.member_id, Number(row.commits)]));
  }
}
