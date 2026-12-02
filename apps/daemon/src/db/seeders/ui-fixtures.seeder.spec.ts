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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

  it('files two groups of chats and leaves the rest loose', async () => {
    const em = await seed();
    const groups = await em.find(
      RunGroup,
      {},
      { orderBy: { position: 'asc' } },
    );
    expect(groups.map((group) => [group.name, group.color])).toEqual([
      ['Atlas', 'indigo'],
      ['Geniro app', 'teal'],
    ]);
    const filed = async (group: RunGroup): Promise<string[]> =>
      (await em.find(Run, { groupId: group.id })).map((run) => run.id).sort();
    expect(await filed(groups[0]!)).toEqual(
      ['shelf-all-settled', 'shelf-one-open', 'shelf-three-open']
        .map((name) => fixtureId(name))
        .sort(),
    );
    expect(await filed(groups[1]!)).toEqual(
      ['gallery-card', 'header-long-title', 'shells-detached']
        .map((name) => fixtureId(name))
        .sort(),
    );
    const loose = await em.find(Run, {
      id: { $like: `${fixtureId('')}%` },
      groupId: null,
    });
    expect(loose.map((run) => run.id)).toContain(
      fixtureId('untracked-subagents'),
    );
  }, 30_000);

  it('opens the changes chat on a git folder with edits since its start', async () => {
    const em = await seed();
    const run = await em.findOneOrFail(Run, fixtureId('changes-since-start'));
    const folder = run.cwd ?? '';
    expect(folder).toBe(join(dir, 'folders', 'atlas-changes'));
    expect(run.startDirty).toBe(false);
    expect(run.startSha).toBe(git(folder, 'rev-parse', 'HEAD~1'));
    expect(git(folder, 'rev-list', '--count', `${run.startSha}..HEAD`)).toBe(
      '1',
    );
    expect(git(folder, 'status', '--porcelain')).not.toBe('');
  }, 30_000);

  it('gives the solo chats and the team lead a context reading', async () => {
    const em = await seed();
    const changes = await em.findOneOrFail(
      Run,
      fixtureId('changes-since-start'),
    );
    expect([
      changes.contextTokens,
      changes.contextWindowTokens,
      changes.contextEstimated,
    ]).toEqual([64_000, 200_000, false]);
    const solo = await em.findOneOrFail(Run, fixtureId('shelf-one-open'));
    expect([
      solo.contextTokens,
      solo.contextWindowTokens,
      solo.contextEstimated,
    ]).toEqual([118_000, 200_000, true]);
    const builder = await em.findOneOrFail(NodeState, {
      runId: fixtureId('release-team-run'),
      memberId: 'builder',
    });
    expect(builder.contextTokens).toBe(118_000);
  }, 30_000);

  it('runs the release crew at stage 2 of 4 with five goals, three achieved', async () => {
    const em = await seed();
    const runId = fixtureId('release-team-run');
    const run = await em.findOneOrFail(Run, runId);
    expect(run.teamId).toBe('stand-release-crew');
    expect(run.currentLead).toBe('builder');
    expect(readRunStageProgress(run.stageProgress)).toMatchObject({
      current: 'build',
      position: { index: 2, total: 4 },
    });
    const goals = await em.find(Goal, { runId });
    expect(goals).toHaveLength(5);
    expect(goals.filter((goal) => goal.status === 'achieved')).toHaveLength(3);
    expect(goals.filter((goal) => goal.status === 'open')).toHaveLength(2);

    const items = await em.find(Item, { runId }, { orderBy: { seq: 'asc' } });
    expect(items.map((item) => item.kind)).toEqual(
      expect.arrayContaining([
        'message',
        'approval_request',
        'approval_verdict',
        'stage_change',
        'tool_result',
      ]),
    );
    const pullRequests = JSON.parse(run.pullRequests ?? '[]') as {
      seq: number;
    }[];
    expect(items.find((item) => item.seq === pullRequests[0]?.seq)?.kind).toBe(
      'tool_result',
    );
  }, 30_000);

  it('replaces its own fixtures when seeded again rather than doubling them', async () => {
    await seed();
    const em = await seed();
    expect(await em.count(RunGroup)).toBe(2);
    expect(await em.count(Goal)).toBe(5);
  }, 60_000);
});
