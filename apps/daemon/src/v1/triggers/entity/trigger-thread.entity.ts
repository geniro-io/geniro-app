import { randomUUID } from 'node:crypto';

import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerSource } from '../triggers.types';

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

  /** The message that says how the start went, rewritten as it goes. */
  @Property({ type: 'string', nullable: true })
  statusMessageId: string | null = null;

  /**
   * Whether the turn that ended at `repliedSeq` was asked for here alone. A
   * turn nobody wrote for, such as a finished command's, goes by the one before it.
   */
  @Property({ type: 'boolean', default: true })
  askedHere: boolean = true;

  /** The turn end last dealt with, told here or not. */
  @Property({ type: 'integer', default: -1 })
  repliedSeq: number = -1;
}
