import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** What a chat's agent said of its card while the Mac that keeps the board was away. */
@Entity({ tableName: 'kept_reports' })
export class KeptReport extends TimestampsEntity {
  /** The `once` it is asked under. */
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Index({ name: 'kept_reports_run_idx' })
  @Property({ type: 'string' })
  runId!: string;

  /** The ask as it goes there, as JSON. */
  @Property({ type: 'text' })
  ask!: string;
}
