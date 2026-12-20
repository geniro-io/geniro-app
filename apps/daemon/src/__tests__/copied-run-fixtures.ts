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
import { afterEach } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../db/sqlite.driver';
import { DAEMON_STOP_CAUSE_NAME, type DaemonInfo } from '../utils/handshake';
import { restartContinuationColumn } from '../v1/agents/utils/run-restart-continuation';
import { seedProfile, STOP_TIMEOUT_MS, stopDaemons } from './boot-daemon';

/** The default fixtures' running chat: this profile's own. */
export const OWN_CHAT = 'seed-fixture-shelf-fan-out';
/** The default fixtures' team run, turned into a copied running one below. */
export const COPIED_TEAM_RUN = 'seed-fixture-release-team-run';
export const OTHER_PROFILE = 'profile-of-another-mac';
const CONTINUING = 'continuing this chat';
/** Long enough for the drain to reach every run it lists after the first. */
export const DRAIN_SETTLE_MS = 3_000;
export const WAIT_MS = 30_000;

export const pause = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export interface ProfileDb {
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

export async function withDb<T>(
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

export const copiedRow = (userData: string) =>
  withDb(userData, (db) =>
    db
      .selectFrom('runs')
      .selectAll()
      .where('id', '=', COPIED_TEAM_RUN)
      .executeTakeFirstOrThrow(),
  );

export const itemsOf = (userData: string, runId: string) =>
  withDb(userData, (db) =>
    db
      .selectFrom('items')
      .select(['seq', 'kind', 'payload'])
      .where('run_id', '=', runId)
      .orderBy('seq')
      .execute(),
  );

export async function waitFor(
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

export interface Profile {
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
export async function copiedRunProfile(): Promise<Profile> {
  const userData = mkdtempSync(join(tmpdir(), 'geniro-copied-run-'));
  dirs.push(userData);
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
export async function wholeDatabaseCopy(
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

export async function sendTeamMessage(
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
export async function cancelResetWakes(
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

export const foldersStarted = (marker: string): string[] =>
  existsSync(marker)
    ? readFileSync(marker, 'utf8').split('\n').filter(Boolean)
    : [];

export const continuedRows = async (userData: string) =>
  (await itemsOf(userData, OWN_CHAT)).filter((row) =>
    row.payload.includes(CONTINUING),
  );

/** The folders a case made, removed once no daemon of its own runs on them. */
export const dirs: string[] = [];

export function cleanUpAfterEach(): void {
  afterEach(async () => {
    await stopDaemons();
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }, STOP_TIMEOUT_MS + 10_000);
}
