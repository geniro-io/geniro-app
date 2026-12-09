import type { EntityManager } from '@mikro-orm/sqlite';

import type { ProfileIdentityDao } from '../dao/profile-identity.dao';
import type { RunDao } from '../dao/run.dao';
import { ProfileIdentityService } from '../services/profile-identity.service';

/**
 * The real ownership rules over a profile whose identity is `profileId`, with
 * no identity table. `runs` answers `ownedIdsOf`; without it that read finds
 * no run stamped this profile's.
 */
export function profileOwning(
  profileId: string,
  runs?: Pick<RunDao, 'idsStampedBy'>,
): ProfileIdentityService {
  const em = {
    fork: () => ({
      transactional: async <T>(work: (tx: unknown) => Promise<T>) =>
        await work({}),
    }),
  } as unknown as EntityManager;
  return new ProfileIdentityService(
    em,
    {
      current: async () => ({ id: profileId, profileDir: null }),
    } as unknown as ProfileIdentityDao,
    {
      idsStampedBy: async (owner: string, runIds: readonly string[]) =>
        runs ? await runs.idsStampedBy(owner, runIds) : [],
      stampUnstamped: async () => undefined,
    } as unknown as RunDao,
  );
}
