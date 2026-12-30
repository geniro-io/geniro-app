import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * Handles put aside for the entries agents save on another machine of the
 * user's, so the number said in a chat there stays the entry's own. Kept for
 * good: a number once promised is never handed out here.
 */
@Entity({ tableName: 'memory_handle_blocks' })
export class MemoryHandleBlock extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  /** The Geniro of that machine. */
  @Property({ type: 'string' })
  @Index()
  geniroId!: string;

  @Property({ type: 'integer' })
  first!: number;

  @Property({ type: 'integer' })
  last!: number;
}
