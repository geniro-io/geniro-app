import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { UserItemAction } from '../../agents/chat.types';
import type { UserItemAuthor } from '../command-center.types';

/**
 * One thing the user has to do that no thread asks for. It outlives the manager
 * chat and the thread it names, so neither a New chat nor a delete removes it.
 */
@Entity({ tableName: 'user_items' })
export class UserItem extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', nullable: true })
  action: UserItemAction | null = null;

  @Property({ type: 'text' })
  text!: string;

  @Property({ type: 'string', nullable: true, index: true })
  runId: string | null = null;

  @Property({ type: 'string', nullable: true })
  projectId: string | null = null;

  @Property({ type: 'string', nullable: true })
  prUrl: string | null = null;

  @Property({ type: 'string' })
  createdBy!: UserItemAuthor;

  @Property({ type: DateTimeType, nullable: true, index: true })
  doneAt: Date | null = null;

  /** Who ticked it off; null while it is open. */
  @Property({ type: 'string', nullable: true })
  doneBy: UserItemAuthor | null = null;
}
