import { join } from 'node:path';

import { SeedManager } from '@mikro-orm/seeder';
import { MikroORM } from '@mikro-orm/sqlite';

import { environment } from '../environments';
import { consumeStopCause } from '../utils/stop-cause';
import { ProfileIdentityDao } from '../v1/agents/dao/profile-identity.dao';
import { RunDao } from '../v1/agents/dao/run.dao';
import { ProfileIdentityService } from '../v1/agents/services/profile-identity.service';
import config from './mikro-orm.config';
import { DatabaseSeeder } from './seeders/database.seeder';
import { seedAsOwnRuns } from './seeders/seed-ownership';

/**
 * Run the seeders — an ENTRY POINT of its own, launched the way `main.ts` is.
 *
 * The sibling repo uses `mikro-orm seeder:run` and this deliberately does not:
 * that CLI runs under host Node, while the daemon and its tests run under
 * Electron's Node (the shell spawns the daemon with `ELECTRON_RUN_AS_NODE`).
 * Sharing an entry point's launch shape with `dev` and `test:unit` keeps the
 * seed on the runtime the database is opened under everywhere else.
 *
 * It also does the three things a seeder cannot do for itself: SYNC THE SCHEMA
 * first, so a throwaway directory with no database is a valid target rather
 * than an error; drop the previous daemon's stop note, so a boot after a
 * planned restart cannot continue the fixtures' running chat with a real CLI;
 * and print where the rows went — the whole hazard here is writing to a
 * profile nobody meant, so the destination is stated out loud on the way out
 * as well as guarded on the way in.
 */
async function seed(): Promise<void> {
  const orm = await MikroORM.init({
    ...config,
    // Registered HERE and not in the shared config, because `@mikro-orm/seeder`
    // is a devDependency and that config is what `main.ts` imports — a
    // packaged daemon has no such package to resolve. See the note in
    // `mikro-orm.config.ts`.
    extensions: [SeedManager],
    seeder: {
      path: join(__dirname, 'seeders'),
      pathTs: join(__dirname, 'seeders'),
      defaultSeeder: 'DatabaseSeeder',
      // Named the way this daemon names files — kebab-case with a kind suffix
      // — rather than the CLI's `FooSeeder.ts` default, so `seeder:create`
      // cannot be the one command that produces an outlier.
      fileName: (className: string) =>
        `${className
          .replace(/Seeder$/, '')
          .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
          .toLowerCase()}.seeder`,
    },
  });
  try {
    // A fresh userData has no tables. The daemon does this at every launch for
    // the same reason (`main.ts`), and additively — nothing here is
    // destructive, so seeding twice adds rows rather than replacing them.
    await orm.schema.update({ safe: true });
    // The fixtures are this profile's own runs, stamped as the daemon stamps
    // the runs it starts; a run already unstamped here (copied in) is not.
    const runs = new RunDao(orm.em.fork());
    const profileId = await new ProfileIdentityService(
      orm.em,
      new ProfileIdentityDao(orm.em.fork()),
      runs,
    ).ownId();
    await seedAsOwnRuns(runs, profileId, async () => {
      await orm.seeder.seed(DatabaseSeeder);
    });
    consumeStopCause(environment.userDataDir);

    console.log(`seeded ${orm.config.get('dbName')}`);
  } finally {
    await orm.close(true);
  }
}

seed().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
