import { describe, expect, it } from 'vitest';

import { BOOT_TIMEOUT_MS, bootDaemon } from './__tests__/boot-daemon';
import {
  cleanUpAfterEach,
  COPIED_TEAM_RUN,
  DRAIN_SETTLE_MS,
  foldersStarted,
  pause,
  sendTeamMessage,
  WAIT_MS,
  waitFor,
  wholeDatabaseCopy,
} from './__tests__/copied-run-fixtures';

cleanUpAfterEach();

describe('a whole database taken into a profile', () => {
  it.each([
    ['its rows unstamped and its identity dropped', 'unstamped'],
    ['cloned from another folder, identity and all', 'cloned'],
  ] as const)(
    'on a stand, %s: every run is foreign, a message is refused and no CLI starts',
    async (_what, how) => {
      const copy = await wholeDatabaseCopy(how);
      const { info } = await bootDaemon(copy.userData, {
        GENIRO_CLI_PATHS: copy.cliPaths,
        GENIRO_STAND: '1',
      });

      expect(await sendTeamMessage(info, COPIED_TEAM_RUN)).toBe(409);
      await pause(DRAIN_SETTLE_MS);
      expect(foldersStarted(copy.marker)).toEqual([]);
    },
    BOOT_TIMEOUT_MS + 60_000,
  );

  it.each([
    ['its rows unstamped, as a profile from before identities', 'unstamped'],
    ['moved to another folder', 'cloned'],
  ] as const)(
    'on a real profile, %s: the runs stay its own and a message starts the team',
    async (_what, how) => {
      const copy = await wholeDatabaseCopy(how);
      const { info } = await bootDaemon(copy.userData, {
        GENIRO_CLI_PATHS: copy.cliPaths,
      });

      expect(await sendTeamMessage(info, COPIED_TEAM_RUN)).toBe(201);
      await waitFor('the lead’s CLI starting', async () =>
        foldersStarted(copy.marker).some((dir) =>
          dir.endsWith('copied-run-folder'),
        ),
      );
    },
    BOOT_TIMEOUT_MS + WAIT_MS + 60_000,
  );
});
