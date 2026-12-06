import type { EntityManager } from '@mikro-orm/sqlite';

import type { ProfileIdentityDao } from '../dao/profile-identity.dao';
import { ProfileIdentityService } from '../services/profile-identity.service';

/** The real ownership rules over a profile whose identity is `profileId`, with no database. */
export function profileOwning(profileId: string): ProfileIdentityService {
  const em = {
    fork: () => ({
      transactional: async <T>(work: (tx: unknown) => Promise<T>) =>
        await work({}),
    }),
  } as unknown as EntityManager;
  return new ProfileIdentityService(em, {
    current: async () => ({ id: profileId, profileDir: null }),
  } as unknown as ProfileIdentityDao);
}
