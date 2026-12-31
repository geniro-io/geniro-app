import { randomUUID } from 'node:crypto';

import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerSource, TriggerState } from '../triggers.types';

/** One conversation at a source and the chat it opened. */
@Entity({ tableName: 'trigger_threads' })
@Unique({ properties: ['source', 'placeId', 'rootId'] })
export class TriggerThread extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  source!: TriggerSource;

  /** The trigger that opened it, and the only one it lives by. */
  @Property({ type: 'string' })
  triggerId!: string;

  /** The place it is held in: a channel, or `direct`. */
  @Property({ type: 'string' })
  place!: string;

  @Property({ type: 'string' })
  placeId!: string;

  @Property({ type: 'string' })
  rootId!: string;

  @Property({ type: 'string', nullable: true, index: true })
  runId: string | null = null;

  /** The folder its chat was started in: a reply never runs in another one. */
  @Property({ type: 'text', nullable: true })
  cwd: string | null = null;

  /** What the source was last told the chat does. */
  @Property({ type: 'string', default: 'idle' })
  state: TriggerState = 'idle';

  /** The message with the agent's list of steps, edited as they move; null while there is none. */
  @Property({ type: 'string', nullable: true })
  progressMessageId: string | null = null;

  /** `repliedSeq` when that message was written: it belongs to the turn after it. */
  @Property({ type: 'integer', default: -1 })
  progressFrom: number = -1;

  /** Who pressed Stop, said in the thread already; null once the chat was written to again. */
  @Property({ type: 'string', nullable: true })
  stoppedBy: string | null = null;

  /** The message up to which the agent was given the rest of the thread. */
  @Property({ type: 'string', nullable: true })
  readTo: string | null = null;

  /**
   * Whether the turn that ended at `repliedSeq` was asked for here alone. A
   * turn nobody wrote for, such as a finished command's, goes by the one before it.
   */
  @Property({ type: 'boolean', default: true })
  askedHere: boolean = true;

  /** The turn end last dealt with, told here or not. */
  @Property({ type: 'integer', default: -1 })
  repliedSeq: number = -1;

  /** The end of the last turn the user had a word in from Geniro: no name of a step written up to there is shown here. */
  @Property({ type: 'integer', default: -1 })
  privateSeq: number = -1;
}
