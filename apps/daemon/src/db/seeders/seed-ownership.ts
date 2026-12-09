import type { RunDao } from '../../v1/agents/dao/run.dao';
import { UUID_FIXTURE_RUN_IDS } from './stand-scenarios.seeder';
import { FIXTURE_ID_PREFIX } from './ui-fixtures.seeder';

/** Whether a seed writes the run with this id. */
export function isSeededRunId(id: string): boolean {
  return id.startsWith(FIXTURE_ID_PREFIX) || UUID_FIXTURE_RUN_IDS.includes(id);
}

/**
 * Run `seed`, then stamp the runs it wrote as `profileId`'s: each run that
 * appeared while it ran, and each fixture run, which a seed deletes and
 * writes again under the same id. A run already unstamped here that is no
 * fixture — one copied in — stays unstamped.
 */
export async function seedAsOwnRuns(
  runs: Pick<RunDao, 'unstampedIds' | 'stampUnstamped'>,
  profileId: string,
  seed: () => Promise<void>,
): Promise<void> {
  const before = new Set(await runs.unstampedIds());
  await seed();
  const written = (await runs.unstampedIds()).filter(
    (id) => !before.has(id) || isSeededRunId(id),
  );
  await runs.stampUnstamped(profileId, written);
}
