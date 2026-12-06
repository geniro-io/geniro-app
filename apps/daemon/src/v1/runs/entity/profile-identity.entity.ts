import { randomUUID } from 'node:crypto';

import { Entity, PrimaryKey } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * The one row naming the profile whose database this is, written on the
 * first boot of a profile (`ProfileIdentityDao.ensure`).
 *
 * In the database rather than a file beside it, so a run row copied into
 * another profile's database carries a stamp ({@link Run.profileId}) that
 * profile does not own. A database copied whole carries the identity with it;
 * stands guard that case with `GENIRO_STAND`.
 */
@Entity({ tableName: 'profile_identity' })
export class ProfileIdentity extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();
}
