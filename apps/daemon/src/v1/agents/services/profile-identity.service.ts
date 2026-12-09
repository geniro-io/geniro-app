import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { ConflictException, InternalException } from '@packages/common';

import { environment } from '../../../environments';
import type { Run } from '../../runs/entity/run.entity';
import { ProfileIdentityDao } from '../dao/profile-identity.dao';
import { RunDao } from '../dao/run.dao';

type Stamped = Pick<Run, 'id' | 'profileId'>;

/** The data folder as one path, so a folder reached through a link is the same one. */
function canonicalProfileDir(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return resolve(dir);
  }
}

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
    private readonly runs: RunDao,
  ) {}

  /** This profile's id, created on the first call against a new database. */
  ownId(): Promise<string> {
    this.own ??= this.resolveId().then(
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

  /**
   * The id this database names, or a new one. A real profile stamps every
   * unstamped run it finds as its own on every boot — its history from before
   * identities, and threads an older build wrote here since — and keeps its
   * id when its folder moves. A stand never takes a run it did not stamp as
   * its own: rows it finds unstamped stay foreign, and a database created
   * under another folder — a clone of another profile, identity and all —
   * gets an id of its own, so every run in it is foreign.
   */
  private async resolveId(): Promise<string> {
    const stand = environment.standMode;
    const here = canonicalProfileDir(environment.userDataDir);
    return await this.em.fork().transactional(async (tx) => {
      const current = await this.dao.current(tx);
      const id =
        current !== null && !(stand && current.profileDir !== here)
          ? current.id
          : await this.dao.replace(here, tx);
      if (!stand) {
        await this.runs.stampUnstamped(id, undefined, tx);
      }
      return id;
    });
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
    return await this.runs.idsStampedBy(
      await this.ownId(),
      runIds,
      this.em.fork(),
    );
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
