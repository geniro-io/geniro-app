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

  /**
   * This profile's id, created on the first call against a database that has
   * none. The call that creates it stamps every run already there as this
   * profile's, in the same transaction: those rows predate the identity, so
   * they are this profile's own history.
   */
  async ensure(txEm?: EntityManager): Promise<string> {
    return await (txEm ?? this.em).transactional(async (tx) => {
      const existing = await tx.findOne(
        ProfileIdentity,
        {},
        { orderBy: { createdAt: 'asc' } },
      );
      if (existing !== null) {
        return existing.id;
      }
      const created = tx.create(ProfileIdentity, {}, { partial: true });
      await tx.flush();
      await this.stampUnstampedRuns(created.id, [], tx);
      return created.id;
    });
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
