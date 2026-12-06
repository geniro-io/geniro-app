import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { ConflictException, InternalException } from '@packages/common';

import type { Run } from '../../runs/entity/run.entity';
import { ProfileIdentityDao } from '../dao/profile-identity.dao';

type Stamped = Pick<Run, 'id' | 'profileId'>;

/**
 * Which runs are this profile's own. A run another profile started — its row
 * copied into this database — is read-only here: the boot never reconciles,
 * continues or wakes it, and no turn of it starts, so its CLI sessions are
 * never resumed in folders this profile does not own.
 */
@Injectable()
export class ProfileIdentityService {
  private own: Promise<string> | null = null;
  private known: string | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: ProfileIdentityDao,
  ) {}

  /** This profile's id, created on the first call against a new database. */
  ownId(): Promise<string> {
    this.own ??= this.dao.ensure(this.em.fork()).then(
      (id) => {
        this.known = id;
        return id;
      },
      (err: unknown) => {
        this.own = null;
        throw err;
      },
    );
    return this.own;
  }

  async owns(run: Stamped): Promise<boolean> {
    return run.profileId === (await this.ownId());
  }

  /** The runs of `runs` this profile started, in their order. */
  async ownedOf<T extends Stamped>(runs: readonly T[]): Promise<T[]> {
    const own = await this.ownId();
    return runs.filter((run) => run.profileId === own);
  }

  /** Those of `runIds` this profile started, in their order. */
  async ownedIdsOf(runIds: readonly string[]): Promise<string[]> {
    return await this.dao.runIdsOf(await this.ownId(), runIds, this.em.fork());
  }

  /**
   * Refuse a turn of a run this profile did not start. Synchronous, so a
   * message reaches its run in the tick it was sent, ahead of a wake already
   * scheduled for it; the boot reads the id before the daemon listens.
   */
  assertOwns(run: Stamped): void {
    if (this.known === null) {
      throw new InternalException(
        'PROFILE_IDENTITY_UNREAD',
        'the profile identity was read before the boot resolved it',
      );
    }
    if (run.profileId !== this.known) {
      throw new ConflictException(
        'RUN_FROM_ANOTHER_PROFILE',
        'this thread was copied from another Geniro profile — it is read-only here, and no agent runs in it',
      );
    }
  }
}
