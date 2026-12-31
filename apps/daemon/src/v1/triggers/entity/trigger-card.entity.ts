import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** One request of an agent's shown at the source, until it is answered or closed. */
@Entity({ tableName: 'trigger_cards' })
@Unique({ properties: ['runId', 'requestId'] })
export class TriggerCard extends TimestampsEntity {
  /** What its buttons carry. */
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  threadId!: string;

  @Property({ type: 'string' })
  runId!: string;

  @Property({ type: 'string' })
  requestId!: string;

  /** Null until the source said it has it: the card is then written again, under the same id. */
  @Property({ type: 'string', nullable: true })
  messageId: string | null = null;

  /** When the source says it was written: words older than that are no answer to it. */
  @Property({ type: DateTimeType, nullable: true })
  writtenAt: Date | null = null;

  /** What was asked, in short: it stays above the outcome once the request is closed. */
  @Property({ type: 'text', default: '' })
  about: string = '';

  /** False for a request only Geniro's own screens answer. */
  @Property({ type: 'boolean' })
  answerable!: boolean;

  @Property({ type: 'boolean', default: true })
  open: boolean = true;

  /** Whether it was answered at the source; an answer given in Geniro is the user's own there. */
  @Property({ type: 'boolean', default: false })
  answeredHere: boolean = false;
}
