import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A card an agent on another machine raised about what this Mac keeps, as this
 * Mac checked it. The machine shows it; what is written is this row, once.
 */
@Entity({ tableName: 'home_cards' })
export class HomeCard extends TimestampsEntity {
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Index({ name: 'home_cards_run_idx' })
  @Property({ type: 'string' })
  runId!: string;

  /** `HomeCardChannel`. */
  @Property({ type: 'string' })
  channel!: string;

  /** The digest of what its row is to show. */
  @Property({ type: 'string' })
  shown!: string;

  /** All its write needs, as JSON. */
  @Property({ type: 'text' })
  card!: string;
}
