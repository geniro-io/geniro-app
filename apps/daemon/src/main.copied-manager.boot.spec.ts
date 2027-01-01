import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BOOT_TIMEOUT_MS,
  bootDaemon,
  seedProfile,
} from './__tests__/boot-daemon';
import {
  cleanUpAfterEach,
  dirs,
  DRAIN_SETTLE_MS,
  itemsOf,
  OTHER_PROFILE,
  pause,
  WAIT_MS,
  waitFor,
  withDb,
} from './__tests__/copied-run-fixtures';

cleanUpAfterEach();

/** The waiting-question scenario's manager chat and the thread it relays. */
const MANAGER_CHAT = '5eed0000-0000-4000-8000-000000000012';
const WAITING_THREAD = 'seed-fixture-stand-waiting-thread';

/**
 * A profile whose command center has news at boot: a roster thread holding an
 * open question the boot relays, and a memory entry waiting for review. With
 * `copied`, its manager chat is stamped by another profile.
 */
async function managerNewsProfile(copied: boolean): Promise<string> {
  const userData = mkdtempSync(join(tmpdir(), 'geniro-copied-manager-'));
  dirs.push(userData);
  const work = join(userData, 'work');
  mkdirSync(work);
  await seedProfile(userData, ['waiting-question'], work);
  const now = Date.now();
  await withDb(userData, async (db) => {
    await db
      .insertInto('memories')
      .values({
        id: 'memory-waiting-for-review',
        handle: 9001,
        title: 'Waits for review',
        body: 'An entry an agent saved under review.',
        type: 'project',
        status: 'pending',
        rev: 1,
        source_actor: 'agent',
        created_at: now,
        updated_at: now,
      })
      .execute();
    if (copied) {
      await db
        .updateTable('runs')
        .set({ profile_id: OTHER_PROFILE })
        .where('id', '=', MANAGER_CHAT)
        .execute();
    }
  });
  return userData;
}

const managerRows = async (userData: string) =>
  (await itemsOf(userData, MANAGER_CHAT)).map(({ seq, kind }) => ({
    seq,
    kind,
  }));

describe('a command center manager chat copied from another profile', () => {
  it.each([
    ['a real profile', {}],
    ['a stand', { GENIRO_STAND: '1' }],
  ] as const)(
    'on %s, comes out of the boot with every row it had, relaying and announcing nothing',
    async (_where, env) => {
      const userData = await managerNewsProfile(true);
      const before = await managerRows(userData);

      await bootDaemon(userData, env);
      await pause(DRAIN_SETTLE_MS);

      expect(await managerRows(userData)).toEqual(before);
    },
    BOOT_TIMEOUT_MS + 60_000,
  );

  it(
    'is the profile’s own on a real profile otherwise: the boot relays the thread’s question and announces the waiting entry',
    async () => {
      const userData = await managerNewsProfile(false);
      const before = await managerRows(userData);

      await bootDaemon(userData);
      await waitFor(
        'the relay and the waiting entry in the manager chat',
        async () => {
          const rows = await itemsOf(userData, MANAGER_CHAT);
          return (
            rows.some(
              (row) =>
                row.kind === 'approval_request' &&
                row.payload.includes(WAITING_THREAD),
            ) && rows.some((row) => row.payload.includes('Waits for review'))
          );
        },
      );

      expect((await managerRows(userData)).length).toBeGreaterThan(
        before.length,
      );
    },
    BOOT_TIMEOUT_MS + WAIT_MS + 60_000,
  );
});
