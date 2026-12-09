import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { ProfileIdentity } from '../../runs/entity/profile-identity.entity';

@Injectable()
export class ProfileIdentityDao extends BaseDao<ProfileIdentity> {
  constructor(em: EntityManager) {
    super(em, ProfileIdentity);
  }

  /** The profile's identity row, or null before its first boot. */
  async current(txEm?: EntityManager): Promise<ProfileIdentity | null> {
    return await (txEm ?? this.em).findOne(
      ProfileIdentity,
      {},
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** A new identity for `profileDir`, in place of any the database held. */
  async replace(profileDir: string, txEm?: EntityManager): Promise<string> {
    const em = txEm ?? this.em;
    await em.nativeDelete(ProfileIdentity, {});
    const created = em.create(
      ProfileIdentity,
      { profileDir },
      { partial: true },
    );
    await em.flush();
    return created.id;
  }
}
