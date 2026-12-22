import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { liveProcesses } from '../../__tests__/live-processes';
import { readRunStageProgress } from '../../v1/agents/utils/stage-progress';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { RunGroup } from '../../v1/runs/entity/run-group.entity';
import mikroOrmConfig from '../mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../sqlite.driver';
import {
  fixtureId,
  startLiveLog,
  UiFixturesSeeder,
} from './ui-fixtures.seeder';

async function until(check: () => boolean, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error(`not within ${ms} ms`);
    }
    await sleep(50);
  }
}

describe('startLiveLog', () => {
  it('stops once the profile it was seeded into is deleted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-live-log-'));
    const db = join(dir, 'geniro.db');
    const log = join(dir, 'watch-build.log');
    writeFileSync(db, '');
    writeFileSync(log, '');
    const child = startLiveLog(log, db);
    const exited = new Promise<{ code: number | null }>((resolve) => {
      child.once('exit', (code) => resolve({ code }));
    });
    const wait = new AbortController();
    try {
      await until(
        () => readFileSync(log, 'utf8').includes('rebuilt in 88ms'),
        5_000,
      );
      rmSync(dir, { recursive: true, force: true });

      expect(
        await Promise.race([
          exited,
          sleep(5_000, 'still running', { signal: wait.signal }),
        ]),
      ).toEqual({ code: 0 });
    } finally {
      wait.abort();
      if (
        child.pid !== undefined &&
        child.exitCode === null &&
        child.signalCode === null
      ) {
        process.kill(-child.pid, 'SIGKILL');
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);
});

describe('UiFixturesSeeder', () => {
  let dir: string;
  let orm: MikroORM;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-ui-fixtures-'));
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: join(dir, 'geniro.db'),
        entities: [
          CommandCenterRosterEntry,
          Goal,
          Item,
          NodeState,
          Run,
          RunGroup,
        ],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
        schemaGenerator: mikroOrmConfig.schemaGenerator,
      }),
    );
    await orm.schema.update({ safe: true });
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  async function seed(): Promise<EntityManager> {
    const em = orm.em.fork();
    await new UiFixturesSeeder().run(em, { foldersDir: join(dir, 'folders') });
    await em.flush();
    em.clear();
    return em;
  }

  function git(folder: string, ...args: string[]): string {
    return execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
  }

  it('starts no process when asked to seed without one', async () => {
    const running = async (): Promise<boolean> =>
      (await liveProcesses()).some((row) =>
        row.args.includes(`live-log ${join(dir, 'geniro.db')}`),
      );
    vi.stubEnv('GENIRO_SEED_NO_PROCESSES', '1');
    try {
      await seed();
      expect(await running()).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }

    await seed();
    expect(await running()).toBe(true);
  });

  it('stores a self-hosted GitLab merge request with its host, path and the item that reported it', async () => {
    const em = await seed();
    const run = await em.findOneOrFail(
      Run,
      fixtureId('shelf-gitlab-merge-request'),
    );
    const pullRequests = JSON.parse(run.pullRequests ?? '[]') as {
      seq: number;
    }[];
    expect(pullRequests).toEqual([
      {
        owner: 'acme/platform',
        repo: 'web',
        number: 42,
        url: 'https://git.acme.dev/acme/platform/web/-/merge_requests/42',
        kind: 'gitlab',
        host: 'git.acme.dev',
        path: 'acme/platform/web',
        seq: 3,
      },
    ]);
    const items = await em.find(
      Item,
      { runId: run.id },
      { orderBy: { seq: 'asc' } },
    );
    const reporter = items.find((item) => item.seq === pullRequests[0]?.seq);
    expect(reporter?.kind).toBe('tool_result');
    expect(JSON.stringify(reporter?.payload)).toContain(
      'git.acme.dev/acme/platform/web/-/merge_requests/42',
    );
    expect(
      items.some((item) =>
        JSON.stringify(item.payload).includes('glab mr create'),
      ),
    ).toBe(true);
  }, 30_000);

  it('keeps the GitHub fixtures free of host fields', async () => {
    const em = await seed();
    const run = await em.findOneOrFail(Run, fixtureId('shelf-one-open'));
    for (const row of JSON.parse(run.pullRequests ?? '[]') as object[]) {
      expect(row).not.toHaveProperty('kind');
      expect(row).not.toHaveProperty('host');
    }
  }, 30_000);

  it('replaces its own fixtures when seeded again rather than doubling them', async () => {
    await seed();
    const em = await seed();
    expect(await em.count(RunGroup)).toBe(2);
    expect(await em.count(Goal)).toBe(5);
  }, 60_000);
});
