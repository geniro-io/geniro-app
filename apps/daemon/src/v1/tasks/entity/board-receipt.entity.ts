import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A change of a card a chat on another machine asked for, written before the
 * change is made: asked again because its answer was lost, it is not made twice.
 */
@Entity({ tableName: 'board_receipts' })
export class BoardReceipt extends TimestampsEntity {
  /** The id it is asked under. */
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Index({ name: 'board_receipts_run_idx' })
  @Property({ type: 'string' })
  runId!: string;

  /** The card's fields as they stood before the change, as JSON; null once the change is made. */
  @Property({ type: 'text', nullable: true })
  before: string | null = null;
}
