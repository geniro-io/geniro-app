import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A change of a card a chat on another machine asked for, written before the
 * change is made: asked again because its answer was lost, it is not made twice
 * and is answered as it was.
 */
@Entity({ tableName: 'board_receipts' })
export class BoardReceipt extends TimestampsEntity {
  /** The id it is asked under. */
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Index({ name: 'board_receipts_run_idx' })
  @Property({ type: 'string' })
  runId!: string;

  /** The card it changes, whatever its conversation works since; null when the call named none there is. */
  @Property({ type: 'string', nullable: true })
  taskId: string | null = null;

  /** That card's fields as they stood before the change, as JSON. */
  @Property({ type: 'text' })
  before!: string;

  /** What was answered, a refusal included (`TaskBoardToolAnswer`, as JSON); null while it is being made. */
  @Property({ type: 'text', nullable: true })
  answer: string | null = null;
}
