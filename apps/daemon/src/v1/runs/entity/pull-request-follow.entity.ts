import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type {
  PullRequestFixChoice,
  PullRequestFollowPhase,
  PullRequestNeedsUser,
  PullRequestProblem,
  PullRequestWait,
} from '../../agents/chat.types';

/**
 * One pull request geniro follows for the threads that opened it, whichever of
 * them receives its news now (`runId`). It keeps which commit and checks the
 * agent was told about and how often, never a title or a state. Times are
 * ISO-8601 strings, compared with the host's own.
 */
@Entity({ tableName: 'pull_request_follows' })
@Index({ properties: ['runId'] })
@Index({ properties: ['phase', 'nextReadAt'] })
export class PullRequestFollow extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  runId!: string;

  /** `pullRequestOutcomeKey`: with the host for a GitLab one, case-folded. */
  @Unique()
  @Property({ type: 'string' })
  prKey!: string;

  @Property({ type: 'text' })
  url!: string;

  /** The GitHub account chosen for its project when it was opened; null: `gh`'s own active one. */
  @Property({ type: 'string', nullable: true })
  account: string | null = null;

  /** When the agent opened it. */
  @Property({ type: 'string' })
  openedAt!: string;

  @Property({ type: 'string', nullable: true })
  headSha: string | null = null;

  @Property({ type: 'string', nullable: true })
  headSeenAt: string | null = null;

  /** The state two readings must agree on, and when it was first read. */
  @Property({ type: 'text', nullable: true })
  settledKey: string | null = null;

  @Property({ type: 'string', nullable: true })
  settledAt: string | null = null;

  /** Every check of the commit with its state, hashed, and when it last changed. */
  @Property({ type: 'text', nullable: true })
  checksKey: string | null = null;

  @Property({ type: 'string', nullable: true })
  checksAt: string | null = null;

  @Property({ type: 'string', nullable: true })
  nextReadAt: string | null = null;

  @Property({ type: 'string' })
  phase: PullRequestFollowPhase = 'watching';

  @Property({ type: 'string', nullable: true })
  waitsFor: PullRequestWait | null = null;

  @Property({ type: 'string', nullable: true })
  needsUser: PullRequestNeedsUser | null = null;

  @Property({ type: 'string', nullable: true })
  problem: PullRequestProblem | null = null;

  /** Names the news on its way, so a restart can tell whether its row was written. */
  @Property({ type: 'string', nullable: true })
  delivery: string | null = null;

  @Property({ type: 'integer' })
  tries: number = 0;

  @Property({ type: 'text', nullable: true })
  toldKey: string | null = null;

  /** JSON: the names of the checks the agent was last told had failed. */
  @Property({ type: 'text', nullable: true })
  toldNames: string | null = null;

  @Property({ type: 'string', nullable: true })
  toldSha: string | null = null;

  @Property({ type: 'string', nullable: true })
  toldAt: string | null = null;

  /** The commit whose passed checks the agent was told of. */
  @Property({ type: 'string', nullable: true })
  greenSha: string | null = null;

  /** How many of its checks had passed by the first message: once more have, it is told again. Null where none was skipped, and after the second. */
  @Property({ type: 'integer', nullable: true })
  greenPassed: number | null = null;

  /** The user pressed Send to agent or Try again, and it was not sent yet. */
  @Property({ type: 'boolean' })
  sendNow: boolean = false;

  /** When a person last acted in a thread that opened it. */
  @Property({ type: 'string', nullable: true })
  personAt: string | null = null;

  @Property({ type: 'string', nullable: true })
  fix: PullRequestFixChoice | null = null;

  @Property({ type: 'string', nullable: true })
  fixAt: string | null = null;

  @Property({ type: 'integer' })
  startFailures: number = 0;

  /** The `user_flag` row geniro raised for it, while that flag stands. */
  @Property({ type: 'integer', nullable: true })
  flagSeq: number | null = null;

  @Property({ type: 'text', nullable: true })
  flagKey: string | null = null;

  /** The news whose flag the user dismissed. */
  @Property({ type: 'text', nullable: true })
  dismissedKey: string | null = null;

  /** The news the user was called about after a week away. */
  @Property({ type: 'text', nullable: true })
  unattendedKey: string | null = null;
}
