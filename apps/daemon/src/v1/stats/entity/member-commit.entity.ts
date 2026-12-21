import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A commit a team member made, posted by the desktop app once it read the
 * commit's marking in a thread's folder (`POST /v1/stats/member-commits`).
 * Kept beside the ledger and never torn down with its run, so a team's
 * statistics keep counting the commits of a deleted thread.
 */
@Entity({ tableName: 'member_commits' })
@Unique({ properties: ['runId', 'sha'] })
@Index({ properties: ['teamSlug'] })
export class MemberCommit extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  runId!: string;

  @Property({ type: 'string' })
  teamSlug!: string;

  @Property({ type: 'string' })
  memberId!: string;

  @Property({ type: 'string' })
  sha!: string;

  @Property({ type: DateTimeType })
  committedAt!: Date;
}
