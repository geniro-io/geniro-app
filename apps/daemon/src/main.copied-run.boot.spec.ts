import type { ChildProcess } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, MikroORM } from '@mikro-orm/sqlite';
import type { Kysely } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';

import {
  BOOT_TIMEOUT_MS,
  bootDaemon,
  seedProfile,
  stopDaemon,
} from './__tests__/boot-daemon';
import { GENIRO_ORM_RUNTIME } from './db/sqlite.driver';
import { DAEMON_STOP_CAUSE_NAME, type DaemonInfo } from './utils/handshake';
import { restartContinuationColumn } from './v1/agents/utils/run-restart-continuation';

/**
 * Boots the REAL daemon on a profile holding a team run copied from another
 * profile, after a stop the daemon continues by itself (`self-update`): the
 * copied run must come out of the boot exactly as it went in, with no CLI
 * started for it, while the profile's own running chat beside it is continued
 * — the proof the continuation ran at all.
 */

/** The default fixtures' running chat: this profile's own. */
const OWN_CHAT = 'seed-fixture-shelf-fan-out';
/** The default fixtures' team run, turned into a copied running one below. */
const COPIED_TEAM_RUN = 'seed-fixture-release-team-run';
const OTHER_PROFILE = 'profile-of-another-mac';
const CONTINUING = 'continuing this chat';
/** Long enough for the drain to reach every run it lists after the first. */
const DRAIN_SETTLE_MS = 3_000;
const WAIT_MS = 30_000;

const pause = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

interface ProfileDb {
  runs: {
    id: string;
    status: string;
    profile_id: string | null;
    restart_continuation: string | null;
    reset_wakes: string | null;
    cwd: string | null;
  };
  items: { run_id: string; seq: number; kind: string; payload: string };
  profile_identity: { id: string };
  memories: {
    id: string;
    handle: number;
    title: string;
    body: string;
    type: string;
    status: string;
    rev: number;
    source_actor: string;
    created_at: number;
    updated_at: number;
  };
}

async function withDb<T>(
  userData: string,
  read: (db: Kysely<ProfileDb>) => Promise<T>,
): Promise<T> {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: join(userData, 'geniro.db'),
      entities: [],
      discovery: { warnWhenNoEntities: false },
    }),
  );
  try {
    return await read(orm.em.fork().getKysely<ProfileDb>());
  } finally {
    await orm.close(true);
  }
}

const copiedRow = (userData: string) =>
  withDb(userData, (db) =>
    db
      .selectFrom('runs')
      .selectAll()
      .where('id', '=', COPIED_TEAM_RUN)
      .executeTakeFirstOrThrow(),
  );

const itemsOf = (userData: string, runId: string) =>
  withDb(userData, (db) =>
    db
      .selectFrom('items')
      .select(['seq', 'kind', 'payload'])
      .where('run_id', '=', runId)
      .orderBy('seq')
      .execute(),
  );

async function waitFor(
  what: string,
  check: () => Promise<boolean>,
): Promise<void> {
  const until = Date.now() + WAIT_MS;
  while (!(await check())) {
    if (Date.now() > until) {
      throw new Error(`no ${what} within ${WAIT_MS}ms`);
    }
    await pause(200);
  }
}

interface Profile {
  userData: string;
  copiedFolder: string;
  marker: string;
  cliPaths: string;
}

/**
 * A seeded profile whose team run is made a COPY: running, stamped by another
 * profile, owing a continuation the drain would start, in a folder of its own.
 * Its claude is a stub that writes the folder it is started in.
 */
async function copiedRunProfile(): Promise<Profile> {
  const userData = mkdtempSync(join(tmpdir(), 'geniro-copied-run-'));
  const work = join(userData, 'work');
  const copiedFolder = join(userData, 'copied-run-folder');
  mkdirSync(work);
  mkdirSync(copiedFolder);
  seedProfile(userData, [], work);
  await withDb(userData, (db) =>
    db
      .updateTable('runs')
      .set({
        status: 'running',
        profile_id: OTHER_PROFILE,
        cwd: copiedFolder,
        restart_continuation: restartContinuationColumn({
          cause: 'self-update',
          held: false,
          turns: [{ memberId: 'planner' }],
          calls: [],
          failedCalls: [],
          monitors: [],
          commands: [],
        }),
      })
      .where('id', '=', COPIED_TEAM_RUN)
      .execute(),
  );
  writeFileSync(join(userData, DAEMON_STOP_CAUSE_NAME), 'self-update');
  return { userData, copiedFolder, ...claudeStub(userData) };
}

/** A claude that writes the folder it is started in to `marker`, and fails. */
function claudeStub(dir: string): { marker: string; cliPaths: string } {
  const marker = join(dir, 'cli-started-in');
  const claude = join(dir, 'claude');
  writeFileSync(
    claude,
    [
      '#!/bin/sh',
      'case "$1" in --version) echo "2.1.300 (Claude Code)"; exit 0;; esac',
      `pwd >> '${marker}'`,
      'exit 1',
      '',
    ].join('\n'),
  );
  chmodSync(claude, 0o755);
  return { marker, cliPaths: JSON.stringify({ claude }) };
}

/**
 * A seeded profile whose team run is running in a folder of its own, its
 * database then taken whole into a stand the way a cloned profile is:
 * `unstamped` — its identity dropped and every stamp cleared, so nothing
 * tells the rows apart; `cloned` — geniro.db copied as it is, identity and
 * stamps included, into another folder.
 */
async function wholeDatabaseCopy(
  how: 'unstamped' | 'cloned',
): Promise<Profile> {
  const source = mkdtempSync(join(tmpdir(), 'geniro-whole-db-'));
  dirs.push(source);
  const copiedFolder = join(source, 'copied-run-folder');
  const work = join(source, 'work');
  mkdirSync(work);
  mkdirSync(copiedFolder);
  seedProfile(source, [], work);
  await withDb(source, async (db) => {
    await db
      .updateTable('runs')
      .set({ status: 'running', cwd: copiedFolder })
      .where('id', '=', COPIED_TEAM_RUN)
      .execute();
    if (how === 'unstamped') {
      await db.deleteFrom('profile_identity').execute();
      await db.updateTable('runs').set({ profile_id: null }).execute();
    }
  });
  let userData = source;
  if (how === 'cloned') {
    userData = mkdtempSync(join(tmpdir(), 'geniro-cloned-db-'));
    dirs.push(userData);
    for (const name of ['geniro.db', 'geniro.db-wal', 'geniro.db-shm']) {
      if (existsSync(join(source, name))) {
        copyFileSync(join(source, name), join(userData, name));
      }
    }
  }
  return { userData, copiedFolder, ...claudeStub(userData) };
}

async function sendTeamMessage(
  info: DaemonInfo,
  runId: string,
): Promise<number> {
  const res = await fetch(
    `http://${info.host}:${info.port}/v1/teams/runs/${runId}/messages`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${info.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'carry on' }),
    },
  );
  await res.arrayBuffer();
  return res.status;
}

/** The calls whose armed usage-limit continue the press called off. */
async function cancelResetWakes(
  info: DaemonInfo,
  runId: string,
): Promise<unknown> {
  const res = await fetch(
    `http://${info.host}:${info.port}/v1/teams/runs/${runId}/reset-wakes/cancel`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${info.token}` },
    },
  );
  return await res.json();
}

const foldersStarted = (marker: string): string[] =>
  existsSync(marker)
    ? readFileSync(marker, 'utf8').split('\n').filter(Boolean)
    : [];

const continuedRows = async (userData: string) =>
  (await itemsOf(userData, OWN_CHAT)).filter((row) =>
    row.payload.includes(CONTINUING),
  );

let child: ChildProcess | null = null;
let profile: Profile | null = null;
const dirs: string[] = [];

afterEach(async () => {
  if (child !== null) {
    await stopDaemon(child);
    child = null;
  }
  if (profile !== null) {
    rmSync(profile.userData, { recursive: true, force: true });
    profile = null;
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('a run copied in from another profile', () => {
  it(
    'boots untouched and starts no CLI, while the profile’s own running chat is continued',
    async () => {
      profile = await copiedRunProfile();
      const before = await copiedRow(profile.userData);
      const itemsBefore = await itemsOf(profile.userData, COPIED_TEAM_RUN);

      ({ child } = await bootDaemon(profile.userData, {
        GENIRO_CLI_PATHS: profile.cliPaths,
      }));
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
      profile = await copiedRunProfile();
      const before = await copiedRow(profile.userData);

      ({ child } = await bootDaemon(profile.userData, {
        GENIRO_CLI_PATHS: profile.cliPaths,
        GENIRO_STAND: '1',
      }));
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
      seedProfile(userData, [], work);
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
      let info: DaemonInfo;
      ({ child, info } = await bootDaemon(userData, { GENIRO_STAND: '1' }));

      expect(await cancelResetWakes(info, COPIED_TEAM_RUN)).toEqual({
        cancelledCallIds: [],
      });
    },
    BOOT_TIMEOUT_MS + 60_000,
  );
});

describe('a whole database taken into a profile', () => {
  it.each([
    ['its rows unstamped and its identity dropped', 'unstamped'],
    ['cloned from another folder, identity and all', 'cloned'],
  ] as const)(
    'on a stand, %s: every run is foreign, a message is refused and no CLI starts',
    async (_what, how) => {
      const copy = await wholeDatabaseCopy(how);
      let info: DaemonInfo;
      ({ child, info } = await bootDaemon(copy.userData, {
        GENIRO_CLI_PATHS: copy.cliPaths,
        GENIRO_STAND: '1',
      }));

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
      let info: DaemonInfo;
      ({ child, info } = await bootDaemon(copy.userData, {
        GENIRO_CLI_PATHS: copy.cliPaths,
      }));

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

/** The waiting-question scenario's manager chat and the thread it relays. */
const MANAGER_CHAT = 'seed-fixture-stand-command-center';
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
  seedProfile(userData, ['waiting-question'], work);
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

      ({ child } = await bootDaemon(userData, env));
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

      ({ child } = await bootDaemon(userData));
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
