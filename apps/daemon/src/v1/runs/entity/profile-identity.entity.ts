import { randomUUID } from 'node:crypto';

import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * The one row naming the profile whose database this is, written on the
 * first boot of a profile (`ProfileIdentityService`).
 *
 * In the database rather than a file beside it, so a run row copied into
 * another profile's database carries a stamp ({@link Run.profileId}) that
 * profile does not own.
 */
@Entity({ tableName: 'profile_identity' })
export class ProfileIdentity extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  /**
   * The data folder the id was created under, canonical. A stand whose folder
   * differs is running a database cloned from another profile, identity and
   * all, and takes an id of its own; null on a row written before it was kept.
   */
  @Property({ type: 'text', nullable: true })
  profileDir: string | null = null;
}
