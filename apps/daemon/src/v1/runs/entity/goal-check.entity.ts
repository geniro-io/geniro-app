import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type {
  CodeStampNote,
  GoalCheckActivity,
  GoalCheckApprover,
  GoalCheckAttempt,
  GoalCheckKind,
  GoalCheckProof,
  GoalCheckResult,
} from '../../agents/chat.types';

/**
 * What proves one goal: a command with its last result and the code it ran on,
 * or what the user was shown to decide it by. Apart from `run_goals` because it
 * holds output: it goes with the run.
 */
@Entity({ tableName: 'goal_checks' })
@Index({ properties: ['runId'] })
export class GoalCheck extends TimestampsEntity {
  /** `run_goals.id`. */
  @PrimaryKey({ type: 'string' })
  goalId!: string;

  @Property({ type: 'string' })
  runId!: string;

  /** Null on a row older than the kinds, which is a command. */
  @Property({ type: 'string', nullable: true })
  kind: GoalCheckKind | null = null;

  /** Empty on a check the user decides. */
  @Property({ type: 'text' })
  command!: string;

  /** The real path of the folder the command runs in. */
  @Property({ type: 'text' })
  folder!: string;

  @Property({ type: 'integer' })
  timeoutMinutes!: number;

  @Property({ type: 'string' })
  setBy!: 'user' | 'agent';

  @Property({ type: 'string', nullable: true })
  setByMember: string | null = null;

  /** `checkApprovalKey` of the command allowed to run; any other text or folder is not. */
  @Property({ type: 'string', nullable: true })
  approvedKey: string | null = null;

  /** Whose word that is: the `user`'s holds in every mode, the turn's own `rules` are asked again at every start. */
  @Property({ type: 'string', nullable: true })
  approvedBy: GoalCheckApprover | null = null;

  @Property({ type: 'string' })
  activity!: GoalCheckActivity;

  /** The one run that is out: a result of any other is not this check's. */
  @Property({ type: 'string', nullable: true })
  attempt: string | null = null;

  /** The permission card the command stands on. */
  @Property({ type: 'string', nullable: true })
  cardRequestId: string | null = null;

  /** The evidence of an agent's `complete` not answered with a result yet. */
  @Property({ type: 'text', nullable: true })
  pendingEvidence: string | null = null;

  /** `GoalAsker`, as JSON: who sent it. */
  @Property({ type: 'text', nullable: true })
  askedBy: string | null = null;

  @Property({ type: 'string' })
  result!: GoalCheckResult;

  @Property({ type: 'string', nullable: true })
  lastAttempt: GoalCheckAttempt | null = null;

  @Property({ type: 'integer', nullable: true })
  exitCode: number | null = null;

  @Property({ type: DateTimeType, nullable: true })
  startedAt: Date | null = null;

  @Property({ type: DateTimeType, nullable: true })
  finishedAt: Date | null = null;

  /** Up to five file names, as JSON. */
  @Property({ type: 'text', nullable: true })
  touched: string | null = null;

  @Property({ type: 'text', nullable: true })
  output: string | null = null;

  /** `CodeStamp`, as JSON. */
  @Property({ type: 'text', nullable: true })
  stamp: string | null = null;

  @Property({ type: 'string', nullable: true })
  stampNote: CodeStampNote | null = null;

  /** `GoalShown`, as JSON: what the agent put before the user, and `stamp` the code it was of. */
  @Property({ type: 'text', nullable: true })
  shown: string | null = null;

  @Property({ type: 'string' })
  proof!: GoalCheckProof;

  @Property({ type: 'boolean' })
  neverStale!: boolean;
}
