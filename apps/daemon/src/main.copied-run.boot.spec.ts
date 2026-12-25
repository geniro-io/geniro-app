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
  cancelResetWakes,
  cleanUpAfterEach,
  continuedRows,
  COPIED_TEAM_RUN,
  copiedRow,
  copiedRunProfile,
  dirs,
  DRAIN_SETTLE_MS,
  foldersStarted,
  itemsOf,
  OWN_CHAT,
  pause,
  WAIT_MS,
  waitFor,
  withDb,
} from './__tests__/copied-run-fixtures';

/**
 * Boots the REAL daemon on a profile holding a team run copied from another
 * profile, after a stop the daemon continues by itself (`self-update`): the
 * copied run must come out of the boot exactly as it went in, with no CLI
 * started for it, while the profile's own running chat beside it is continued
 * — the proof the continuation ran at all.
 */

cleanUpAfterEach();

describe('a run copied in from another profile', () => {
  it(
    'boots untouched and starts no CLI, while the profile’s own running chat is continued',
    async () => {
      const profile = await copiedRunProfile();
      const before = await copiedRow(profile.userData);
      const itemsBefore = await itemsOf(profile.userData, COPIED_TEAM_RUN);

      await bootDaemon(profile.userData, {
        GENIRO_CLI_PATHS: profile.cliPaths,
      });
      const { userData } = profile;
      await waitFor(
        'continuation of the own chat',
        async () => (await continuedRows(userData)).length > 0,
      );
      await pause(DRAIN_SETTLE_MS);

      expect(await copiedRow(userData)).toEqual(before);
      expect(await itemsOf(userData, COPIED_TEAM_RUN)).toEqual(itemsBefore);
      expect(foldersStarted(profile.marker)).not.toContain(
        profile.copiedFolder,
      );
    },
    BOOT_TIMEOUT_MS + WAIT_MS + 60_000,
  );
});

describe('a stand daemon (GENIRO_STAND=1)', () => {
  it(
    'continues nothing by itself after a self-update: its own running chat is closed as interrupted',
    async () => {
      const profile = await copiedRunProfile();
      const before = await copiedRow(profile.userData);

      await bootDaemon(profile.userData, {
        GENIRO_CLI_PATHS: profile.cliPaths,
        GENIRO_STAND: '1',
      });
      const { userData } = profile;
      await pause(DRAIN_SETTLE_MS);

      const interrupted = (await itemsOf(userData, OWN_CHAT)).filter((row) =>
        row.payload.includes('"interrupted":true'),
      );
      expect(interrupted).toHaveLength(1);
      expect(interrupted[0]?.payload).not.toContain('"continues":true');
      expect(await continuedRows(userData)).toEqual([]);
      expect(foldersStarted(profile.marker)).toEqual([]);
      expect(await copiedRow(userData)).toEqual(before);
    },
    BOOT_TIMEOUT_MS + 60_000,
  );
});

describe('a stand daemon’s own runs', () => {
  it(
    'arms no usage-limit wake its own team run holds',
    async () => {
      const userData = mkdtempSync(join(tmpdir(), 'geniro-stand-wake-'));
      dirs.push(userData);
      const work = join(userData, 'work');
      mkdirSync(work);
      await seedProfile(userData, [], work);
      const now = Date.now();
      await withDb(userData, (db) =>
        db
          .updateTable('runs')
          .set({
            status: 'completed',
            reset_wakes: JSON.stringify([
              {
                instant: now,
                continuesAt: now + 3_600_000,
                resetsAt: '6:10pm (UTC)',
                owners: [
                  {
                    owner: 'planner',
                    calls: [{ callId: 'call-3', callee: 'Reviewer' }],
                  },
                ],
              },
            ]),
          })
          .where('id', '=', COPIED_TEAM_RUN)
          .execute(),
      );
      const { info } = await bootDaemon(userData, { GENIRO_STAND: '1' });

      expect(await cancelResetWakes(info, COPIED_TEAM_RUN)).toEqual({
        cancelledCallIds: [],
      });
    },
    BOOT_TIMEOUT_MS + 60_000,
  );
});
