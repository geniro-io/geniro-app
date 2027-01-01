import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * The threads a chat asked to start in one turn: put to the user on one card,
 * drawn as one block of rows and reported on together. Each request itself
 * stays in `command_center_thread_starts` or on its board card, whose columns
 * are cleared once it starts, so what the block needs later is kept here.
 */
@Entity({ tableName: 'command_center_start_groups' })
export class CommandCenterStartGroup extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  managerRunId!: string;

  /** The id of the row that opened the turn; null for a start outside one. */
  @Property({ type: 'string', nullable: true })
  turnKey: string | null = null;

  /** `StartGroupWork[]` as JSON. */
  @Property({ type: 'text' })
  works!: string;

  @Property({ type: 'boolean', default: false })
  askedByUser: boolean = false;

  @Property({ type: 'string', nullable: true })
  cardId: string | null = null;

  @Property({ type: DateTimeType, nullable: true })
  answeredAt: Date | null = null;

  /** The seq of the row opening the turn that was told what the user answered. */
  @Property({ type: 'integer', nullable: true })
  answerToldSeq: number | null = null;

  /** The seq of the row opening the turn that was given the reports. */
  @Property({ type: 'integer', nullable: true })
  toldSeq: number | null = null;

  /** The turn for the reports could not be opened: they wait for the next one. */
  @Property({ type: 'boolean', default: false })
  wakeDropped: boolean = false;
}
