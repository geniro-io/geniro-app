import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { ProfileIdentity } from '../../runs/entity/profile-identity.entity';
import { Run } from '../../runs/entity/run.entity';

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

  /** Those of `runIds` stamped as `profileId`'s. */
  async runIdsOf(
    profileId: string,
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<string[]> {
    if (runIds.length === 0) {
      return [];
    }
    const rows = await (txEm ?? this.em).find(
      Run,
      { id: { $in: [...runIds] }, profileId },
      { fields: ['id'], disableIdentityMap: true },
    );
    const owned = new Set(rows.map((row) => row.id));
    return runIds.filter((id) => owned.has(id));
  }

  /** Ids of the runs carrying no profile stamp. */
  async unstampedRunIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await (txEm ?? this.em).find(
      Run,
      { profileId: null },
      { fields: ['id'], disableIdentityMap: true },
    );
    return rows.map((row) => row.id);
  }

  /**
   * Stamp every unstamped run but `except` as `profileId`'s. A bare
   * `nativeUpdate`, so no run's `updatedAt` moves.
   */
  async stampUnstampedRuns(
    profileId: string,
    except: readonly string[],
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em).nativeUpdate(
      Run,
      except.length === 0
        ? { profileId: null }
        : { profileId: null, id: { $nin: [...except] } },
      { profileId },
    );
  }
}
