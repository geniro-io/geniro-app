import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A chat asked of another machine whose answer did not come yet. Written before
 * the ask leaves and deleted once the copy is written or the machine refused,
 * so an answer lost with this Mac's own process still finds its chat. A card's
 * stays once its chat was found: the card does not know of it until its next start.
 */
@Entity({ tableName: 'machine_starts' })
export class MachineStartRecord extends TimestampsEntity {
  /** The chat's own id, the same on both machines. */
  @PrimaryKey({ type: 'string' })
  id!: string;

  @Property({ type: 'string' })
  machineId!: string;

  /** The card it was started for. */
  @Property({ type: 'string', nullable: true })
  taskId: string | null = null;

  /** Who was to work it, so a card given to another agent since is started anew. */
  @Property({ type: 'string' })
  worker!: string;

  @Property({ type: 'boolean' })
  found: boolean = false;

  /** This Mac's own columns of the copy, as JSON (`MacColumns`). */
  @Property({ type: 'text' })
  mac!: string;

  /** Where its code came from, as JSON (`CodeSource`). */
  @Property({ type: 'text' })
  source!: string;

  /** Members the user of this Mac let work without a question, as JSON. */
  @Property({ type: 'text', nullable: true })
  unattended: string | null = null;
}
