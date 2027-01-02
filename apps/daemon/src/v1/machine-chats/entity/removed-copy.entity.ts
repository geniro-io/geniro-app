import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';

/** A chat of a machine whose copy the user removed from this Mac alone: it is there still, and is not brought here again. */
@Entity({ tableName: 'removed_copies' })
export class RemovedCopy {
  /** The chat's own id, the same on both machines. */
  @PrimaryKey({ type: 'string' })
  id!: string;

  @Property({ type: 'string' })
  machineId!: string;
}
