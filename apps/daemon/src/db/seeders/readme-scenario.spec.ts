import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Project } from '../../v1/projects/entity/project.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { RunGroup } from '../../v1/runs/entity/run-group.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { Schedule } from '../../v1/schedules/entity/schedule.entity';
import { ArtifactShare } from '../../v1/shares/entity/artifact-share.entity';
import { UsageActivityDao } from '../../v1/stats/dao/usage-activity.dao';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { isSpendWithoutTurn } from '../../v1/stats/utils/polled-spend';
import { Task } from '../../v1/tasks/entity/task.entity';
import { TeamStoreService } from '../../v1/teams/services/team-store.service';
import { standFixtureDb } from './__tests__/stand-fixture-db';
import { README_RELEASE_RUN_ID } from './readme-scenario';
import {
  type StandScenarioName,
  StandScenariosSeeder,
} from './stand-scenarios.seeder';
import { fixtureId, UiFixturesSeeder } from './ui-fixtures.seeder';

const PREFIX = fixtureId('stand-');
const README_PREFIX = fixtureId('stand-readme-');
const WEB_PROJECT = fixtureId('stand-board-project-readme-acme-web');

const SUB_AGENTS_TITLE = 'Sub-agents — tracking lost';

const CHATS: Record<string, string> = {
  'Add rate limiting to the public API': 'acme-api',
  'Why does the payment webhook flake?': 'acme-api',
  'Release dashboard for v2.4': 'acme-web',
  'Security review of the checkout flow': 'acme-web',
  'Pick a store for the offline cache': 'acme-web',
  'Track the renderer bundle size': 'acme-web',
};

describe('the readme scenario', () => {
  let orm: Awaited<ReturnType<typeof standFixtureDb>>['orm'];
  let libraryDir: string;
  let userDataRoot: string;

  beforeEach(async () => {
    ({ orm } = await standFixtureDb());
    libraryDir = await mkdtemp(join(tmpdir(), 'readme-library-'));
    userDataRoot = await mkdtemp(join(tmpdir(), 'readme-userdata-'));
  });

  afterEach(async () => {
    await orm.close(true);
    await rm(libraryDir, { recursive: true, force: true });
    await rm(userDataRoot, { recursive: true, force: true });
  });

  /** The order DatabaseSeeder runs in: the default fixtures are only cleared beside the README's world. */
  async function seed(scenarios: readonly StandScenarioName[]): Promise<void> {
    const em = orm.em.fork();
    await new UiFixturesSeeder().run(em, {
      clearOnly: scenarios.includes('readme'),
      foldersDir: join(userDataRoot, 'folders'),
    });
    await new StandScenariosSeeder().run(em, {
      scenarios,
      teamsDir: libraryDir,
      userDataDir: userDataRoot,
    });
    await em.flush();
  }

  const readmeRuns = {
    $or: [
      { id: { $like: `${README_PREFIX}%` } },
      { id: README_RELEASE_RUN_ID },
    ],
  };
  const readmeProjects = { id: { $like: `${PREFIX}board-project-readme-%` } };
  const readmeCards = { id: { $like: `${PREFIX}board-card-readme-%` } };
  const readmeUsage = {
    $or: [
      { runId: { $like: `${README_PREFIX}%` } },
      { runId: README_RELEASE_RUN_ID },
    ],
  };

  async function readmeCounts() {
    const em = orm.em.fork();
    return {
      runs: (await em.find(Run, readmeRuns)).map((run) => run.id).sort(),
      projects: await em.count(Project, readmeProjects),
      cards: await em.count(Task, readmeCards),
      usage: await em.count(UsageEvent, readmeUsage),
      activity: await em.count(UsageActivity, readmeUsage),
      shares: await em.count(ArtifactShare, { runId: README_RELEASE_RUN_ID }),
      schedules: await em.count(Schedule, {
        id: { $like: `${README_PREFIX}%` },
      }),
    };
  }

  describe('the README world', () => {
    it('writes the acme-web and acme-api projects, with the task keys their cards are numbered by', async () => {
      await seed(['readme']);
      const projects = await orm.em.fork().find(Project, readmeProjects);
      expect(
        projects.map((project) => [project.name, project.taskKey]).sort(),
      ).toEqual([
        ['acme-api', 'API'],
        ['acme-web', 'WEB'],
      ]);
    });

    it('writes the six chats, each filed under its project, the release dashboard under its run id', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const projectName = new Map(
        (await em.find(Project, readmeProjects)).map((project) => [
          project.id,
          project.name,
        ]),
      );
      const chats = await em.find(Run, { title: { $in: Object.keys(CHATS) } });
      expect(
        Object.fromEntries(
          chats.map((run) => [run.title, projectName.get(run.projectId ?? '')]),
        ),
      ).toEqual(CHATS);
      expect(await em.findOneOrFail(Run, README_RELEASE_RUN_ID)).toMatchObject({
        title: 'Release dashboard for v2.4',
      });
    });

    it('writes two team runs on the dev-team', async () => {
      await seed(['readme']);
      const runs = await orm.em.fork().find(Run, { teamId: 'dev-team' });
      expect(runs.map((run) => run.title).sort()).toEqual([
        'Export orders as CSV',
        'Partial refunds on the order page',
        'Saved searches on the orders page',
      ]);
    });

    it('leaves the partial refunds run waiting on the user after Plan and Build, Review still open', async () => {
      await seed(['readme']);
      const run = await orm.em
        .fork()
        .findOneOrFail(Run, fixtureId('stand-readme-partial-refunds'));
      expect(run.pendingQuestion).toBeNull();
      expect(run.pendingMemberQuestions).toContain('captured amount');
      const stages = JSON.parse(run.stageProgress ?? '{}') as {
        stages?: { id: string; status: string }[];
      };
      expect(
        Object.fromEntries(
          (stages.stages ?? []).map((stage) => [stage.id, stage.status]),
        ),
      ).toMatchObject({ plan: 'done', build: 'done' });
      expect(
        (stages.stages ?? []).find((stage) => stage.id === 'review')?.status,
      ).not.toBe('done');
    });

    it('gives the Inbox two finished threads, each saying what it needs from the user', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const threads = await em.find(Run, {
        id: {
          $in: [
            fixtureId('stand-readme-sdk-upgrade'),
            fixtureId('stand-readme-checkout-a11y'),
          ],
        },
      });
      expect(threads).toHaveLength(2);
      for (const thread of threads) {
        expect(thread.threadOutcome).toContain('needsYou');
        expect(thread.projectId).not.toBeNull();
      }
    });

    it('writes the command center manager chat', async () => {
      await seed(['readme']);
      const manager = await orm.em
        .fork()
        .findOneOrFail(Run, fixtureId('stand-readme-manager'));
      expect(manager.commandCenter).toBe(true);
    });

    it('writes two weekly schedules on acme-web, the nearer one at least two days away', async () => {
      await seed(['readme']);
      const schedules = await orm.em.fork().find(Schedule, {
        id: { $like: `${README_PREFIX}%` },
      });
      expect(schedules.map((schedule) => schedule.projectId)).toEqual([
        WEB_PROJECT,
        WEB_PROJECT,
      ]);
      for (const schedule of schedules) {
        expect(schedule.repeatKind).toBe('weekly');
        expect(schedule.nextFireAt?.getTime() ?? 0).toBeGreaterThan(
          Date.now() + 2 * 86_400_000,
        );
      }
    });

    it('writes ten acme-web tasks and an epic, and card 8 is the release dashboard both ways, with its report', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const web = await em.findOneOrFail(Project, WEB_PROJECT);
      const cards = await em.find(Task, { projectId: web.id });
      expect(cards.filter((each) => each.type === 'epic')).toHaveLength(1);
      expect(cards.filter((each) => each.type !== 'epic')).toHaveLength(10);
      const card = cards.find((each) => each.number === 8);
      expect(card).toMatchObject({ runId: README_RELEASE_RUN_ID });
      expect(card?.report).toContain('## Done');
      expect(await em.findOneOrFail(Run, README_RELEASE_RUN_ID)).toMatchObject({
        taskId: card?.id,
        taskIdentifier: 'WEB-8',
      });
    });

    it('writes the release dashboard page where the artifact route reads it', async () => {
      await seed(['readme']);
      const dir = join(
        userDataRoot,
        'artifacts',
        README_RELEASE_RUN_ID,
        'release-dashboard',
      );
      expect(readFileSync(join(dir, 'v1.html'), 'utf8')).toContain(
        '<h1>v2.4 release</h1>',
      );
      expect(existsSync(join(dir, 'meta.json'))).toBe(true);
    });

    it('files two team analyses under the release-notes and docs teams', async () => {
      await seed(['readme']);
      const analyses = await orm.em.fork().find(Run, {
        analysisTeamSlug: { $ne: null },
      });
      expect(analyses.map((run) => run.analysisTeamSlug).sort()).toEqual([
        'docs-team',
        'release-notes-team',
      ]);
    });

    it('records a model on every usage row, so each one can be priced', async () => {
      await seed(['readme']);
      const rows = await orm.em.fork().find(UsageEvent, readmeUsage);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((row) => row.model === null)).toEqual([]);
    });

    it('counts a turn for each reading of finished chats, and none for a request made beside a chat', async () => {
      await seed(['readme']);
      const rows = await orm.em
        .fork()
        .find(UsageEvent, { runId: { $like: `${README_PREFIX}usage-%` } });
      expect(
        Object.fromEntries(
          rows.map((row) => [row.purpose, !isSpendWithoutTurn(row)]),
        ),
      ).toEqual({
        lessons: true,
        lessons_check: true,
        suggested_reply: false,
        thread_title: false,
        memory_question: false,
        plugin: false,
      });
    });

    it('spreads a month of spend over at least 25 of the last 30 days', async () => {
      await seed(['readme']);
      const since = Date.now() - 30 * 86_400_000;
      const rows = await orm.em.fork().find(UsageEvent, {
        runId: { $like: `${README_PREFIX}history-%` },
      });
      const days = new Set(
        rows
          .filter((row) => row.occurredAt.getTime() >= since)
          .map((row) => row.occurredAt.toISOString().slice(0, 10)),
      );
      expect(days.size).toBeGreaterThanOrEqual(25);
    });
  });

  describe('finishReadme', () => {
    it('saves the dev-team with its lead Ada keeping the picture, and the release-notes and docs teams', async () => {
      await seed(['readme']);
      const store = new TeamStoreService({ teamsDir: libraryDir });
      expect((await store.list()).map((team) => team.slug).sort()).toEqual([
        'dev-team',
        'docs-team',
        'release-notes-team',
      ]);
      const { team } = await store.get('dev-team');
      const avatar = team.members.find((member) => member.id === 'ada')?.avatar;
      expect(avatar).toEqual({
        kind: 'picture',
        value: expect.stringMatching(/^[0-9a-f]{64}\.png$/),
      });
      expect(
        existsSync(join(userDataRoot, 'avatars', avatar?.value ?? '')),
      ).toBe(true);
    });

    it('shares the release dashboard once, as a live link', async () => {
      await seed(['readme']);
      const shares = await orm.em.fork().find(ArtifactShare, {
        runId: README_RELEASE_RUN_ID,
      });
      expect(shares).toHaveLength(1);
      expect(shares[0]).toMatchObject({
        artifactId: 'release-dashboard',
        status: 'live',
      });
    });

    it('gives each history thread its usage activity row', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const historyRuns = new Set(
        (
          await em.find(UsageEvent, {
            runId: { $like: `${README_PREFIX}history-%` },
          })
        ).map((row) => row.runId),
      );
      const activity = await em.find(UsageActivity, {
        runId: { $like: `${README_PREFIX}history-%` },
        kind: 'thread',
      });
      expect(historyRuns.size).toBeGreaterThan(0);
      expect(activity).toHaveLength(historyRuns.size);
      expect(new Set(activity.map((row) => row.runId))).toEqual(historyRuns);
    });

    it('records a pull request for every third history thread, so Stats counts some', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const threads = await em.count(UsageActivity, {
        runId: { $like: `${README_PREFIX}history-%` },
        kind: 'thread',
      });
      const pullRequests = await em.count(UsageActivity, {
        runId: { $like: `${README_PREFIX}history-%` },
        kind: 'pull_request',
      });
      expect(pullRequests).toBe(Math.ceil(threads / 3));
    });

    it('keeps the settings it already held and adds the README look', async () => {
      writeFileSync(
        join(userDataRoot, 'settings.json'),
        JSON.stringify({ remoteAccessEnabled: false }),
      );
      await seed(['readme']);
      const settings = JSON.parse(
        readFileSync(join(userDataRoot, 'settings.json'), 'utf8'),
      ) as {
        remoteAccessEnabled: boolean;
        theme: string;
        sharing: { destinations: unknown[]; autoRevokeAfterDays: number };
        runConfigs: unknown[];
        fastActions: unknown[];
      };
      expect(settings.remoteAccessEnabled).toBe(false);
      expect(settings.theme).toBe('light');
      expect(settings.sharing.destinations).toHaveLength(2);
      expect(settings.sharing.autoRevokeAfterDays).toBe(30);
      expect(settings.runConfigs).toHaveLength(3);
      expect(settings.fastActions).toHaveLength(4);
      expect(settings).toMatchObject({
        featureGuideShown: true,
        mcpMigrationOffered: true,
        practice: { offerShown: true, startedAt: null },
      });
    });

    it('pairs one phone, stored the way the remote access list reads it', async () => {
      await seed(['readme']);
      const devices = JSON.parse(
        readFileSync(join(userDataRoot, 'remote-devices.json'), 'utf8'),
      ) as { label: string; tokenHash: string }[];
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        label: 'iPhone',
        tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
    });
  });

  describe('re-seeding', () => {
    it('replaces the README world on a second seed rather than doubling it', async () => {
      await seed(['readme']);
      const first = await readmeCounts();
      expect(first).toMatchObject({
        projects: 2,
        cards: 14,
        shares: 1,
        schedules: 2,
      });
      expect(first.usage).toBeGreaterThan(0);
      expect(first.activity).toBeGreaterThan(0);

      await seed(['readme']);

      expect(await readmeCounts()).toEqual(first);
    });
  });

  describe('a seed that names no scenario', () => {
    it('removes the README runs, projects, cards, usage rows and share, and keeps its usage activity rows (no seed deletes those)', async () => {
      await seed(['readme']);
      const before = await readmeCounts();
      expect(before).toMatchObject({ projects: 2, cards: 14 });
      expect(before.activity).toBeGreaterThan(0);

      await seed([]);

      expect(await readmeCounts()).toEqual({
        runs: [],
        projects: 0,
        cards: 0,
        usage: 0,
        activity: before.activity,
        shares: 0,
        schedules: 0,
      });
    });
  });

  describe('rows the seed does not own', () => {
    const OWN_RUN_ID = '0b1e5e00-0000-4000-8000-000000000001';
    const OWN_RUN = {
      id: OWN_RUN_ID,
      status: 'completed',
      title: 'Fix the flaky login test',
      cwd: '/Users/dev/own',
      agentKind: AgentKind.Claude,
      approval: 'ask',
    } as const;
    const OWN_EVENT = {
      runId: OWN_RUN_ID,
      seq: 1,
      model: 'claude-opus-5-5',
      costUsd: 0.25,
      inputTokens: 1200,
      outputTokens: 300,
      numTurns: 1,
    } as const;
    const OWN_ACTIVITY = {
      runId: OWN_RUN_ID,
      kind: 'thread',
      dedupKey: `thread:${OWN_RUN_ID}`,
    } as const;
    const OWN_PROJECT = {
      name: 'My own project',
      folder: '/Users/dev/own',
    } as const;
    const OWN_CARD = { title: 'Own card', number: 1, status: 'todo' } as const;
    const OWN_SHARE = {
      runId: OWN_RUN_ID,
      artifactId: 'own-page',
      title: 'My own page',
      destination: 'own-destination',
      objectId: 'own0page',
      linkBase: 'https://example.test/own/',
      sharedVersion: 1,
      sharedBy: 'user',
      status: 'live',
    } as const;

    it('keeps a run, its spend and activity, a project, its card and a share made outside the seed through every seed', async () => {
      const em = orm.em.fork();
      em.persist(Object.assign(new Run(), OWN_RUN));
      em.persist(
        Object.assign(new UsageEvent(), {
          ...OWN_EVENT,
          occurredAt: new Date(Date.now() - 3_600_000),
        }),
      );
      const project = Object.assign(new Project(), OWN_PROJECT);
      em.persist(project);
      em.persist(
        Object.assign(new Task(), { ...OWN_CARD, projectId: project.id }),
      );
      const sharedAt = new Date(Date.now() - 3_600_000);
      em.persist(
        Object.assign(new ArtifactShare(), {
          ...OWN_SHARE,
          createdAt: sharedAt,
          updatedAt: sharedAt,
        }),
      );
      await em.flush();
      await new UsageActivityDao(em).insertThreadOnce(
        OWN_RUN_ID,
        new Date(),
        em,
      );
      await em.flush();

      await seed(['readme']);
      await seed(['readme']);
      await seed([]);

      const after = orm.em.fork();
      expect(await after.findOneOrFail(Run, OWN_RUN_ID)).toMatchObject(OWN_RUN);
      expect(await after.find(UsageEvent, { runId: OWN_RUN_ID })).toMatchObject(
        [OWN_EVENT],
      );
      expect(
        await after.find(UsageActivity, { runId: OWN_RUN_ID }),
      ).toMatchObject([OWN_ACTIVITY]);
      expect(await after.findOneOrFail(Project, project.id)).toMatchObject(
        OWN_PROJECT,
      );
      expect(await after.find(Task, { projectId: project.id })).toMatchObject([
        OWN_CARD,
      ]);
      expect(
        await after.find(ArtifactShare, { runId: OWN_RUN_ID }),
      ).toMatchObject([OWN_SHARE]);
    });
  });

  describe('UiFixturesSeeder with clearOnly', () => {
    async function fixtures(clearOnly: boolean): Promise<void> {
      const em = orm.em.fork();
      await new UiFixturesSeeder().run(em, {
        clearOnly,
        foldersDir: join(userDataRoot, 'folders'),
      });
      await em.flush();
    }

    it('writes no default fixture', async () => {
      await fixtures(true);

      const em = orm.em.fork();
      expect(await em.count(Run, { title: SUB_AGENTS_TITLE })).toBe(0);
      expect(await em.count(Run)).toBe(0);
      expect(await em.count(RunGroup)).toBe(0);
    });

    it('removes the fixtures a previous plain run wrote', async () => {
      await fixtures(false);
      expect(await orm.em.fork().count(Run, { title: SUB_AGENTS_TITLE })).toBe(
        1,
      );

      await fixtures(true);

      const em = orm.em.fork();
      expect(await em.count(Run)).toBe(0);
      expect(await em.count(RunGroup)).toBe(0);
    });
  });
});
