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

  @Property({ type: 'string', index: true })
  triggerId!: string;

  @Property({ type: 'string' })
  placeId!: string;

  @Property({ type: 'string' })
  rootId!: string;

  @Property({ type: 'string', nullable: true, index: true })
  runId: string | null = null;

  /** The message that says how the start went, rewritten as it goes. */
  @Property({ type: 'string', nullable: true })
  statusMessageId: string | null = null;

  /**
   * Whether the chat was last written to from here. What the user goes on with
   * in Geniro is never sent to the source, where others may read it.
   */
  @Property({ type: 'boolean', default: false })
  following: boolean = false;

  /** The turn end last told here. */
  @Property({ type: 'integer', default: -1 })
  repliedSeq: number = -1;
}
