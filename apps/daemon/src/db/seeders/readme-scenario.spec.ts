import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandCenterDoneDismissal } from '../../v1/command-center/entity/command-center-done-dismissal.entity';
import { CommandCenterNotice } from '../../v1/command-center/entity/command-center-notice.entity';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { CommandCenterThreadStart } from '../../v1/command-center/entity/command-center-thread-start.entity';
import { LessonProposal } from '../../v1/lessons/entity/lesson-proposal.entity';
import { Project } from '../../v1/projects/entity/project.entity';
import { CallContext } from '../../v1/runs/entity/call-context.entity';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { RunGroup } from '../../v1/runs/entity/run-group.entity';
import { ThreadMessage } from '../../v1/runs/entity/thread-message.entity';
import { UiSurface } from '../../v1/runs/entity/ui-surface.entity';
import { WallTurn } from '../../v1/runs/entity/wall-turn.entity';
import { ArtifactShare } from '../../v1/shares/entity/artifact-share.entity';
import { LineBaseline } from '../../v1/stats/entity/line-baseline.entity';
import { MemberAssessmentRecord } from '../../v1/stats/entity/member-assessment.entity';
import { TeamRecommendation } from '../../v1/stats/entity/team-recommendation.entity';
import { TeamVersion } from '../../v1/stats/entity/team-version.entity';
import { ToolCallEvent } from '../../v1/stats/entity/tool-call-event.entity';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { Task } from '../../v1/tasks/entity/task.entity';
import { TeamStoreService } from '../../v1/teams/services/team-store.service';
import mikroOrmConfig from '../mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../sqlite.driver';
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

async function readmeDb() {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [
        ArtifactShare,
        CallContext,
        CommandCenterDoneDismissal,
        CommandCenterNotice,
        CommandCenterRosterEntry,
        CommandCenterThreadStart,
        Goal,
        Item,
        LessonProposal,
        LineBaseline,
        MemberAssessmentRecord,
        NodeState,
        Project,
        Run,
        RunGroup,
        Task,
        TeamRecommendation,
        TeamVersion,
        ThreadMessage,
        ToolCallEvent,
        UiSurface,
        UsageActivity,
        UsageEvent,
        WallTurn,
      ],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  return orm;
}

describe('the readme scenario', () => {
  let orm: Awaited<ReturnType<typeof readmeDb>>;
  let libraryDir: string;
  let userDataRoot: string;

  beforeEach(async () => {
    orm = await readmeDb();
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
      shares: await em.count(ArtifactShare, { runId: README_RELEASE_RUN_ID }),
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
        'Saved searches on the orders page',
      ]);
    });

    it('writes ten acme-web cards, and card 8 is the release dashboard both ways, with its report', async () => {
      await seed(['readme']);
      const em = orm.em.fork();
      const web = await em.findOneOrFail(Project, WEB_PROJECT);
      const cards = await em.find(Task, { projectId: web.id });
      expect(cards).toHaveLength(10);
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
      });
      expect(historyRuns.size).toBeGreaterThan(0);
      expect(activity).toHaveLength(historyRuns.size);
      expect(new Set(activity.map((row) => row.runId))).toEqual(historyRuns);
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
    });
  });

  describe('re-seeding', () => {
    it('replaces the README world on a second seed rather than doubling it', async () => {
      await seed(['readme']);
      const first = await readmeCounts();
      expect(first).toMatchObject({ projects: 2, cards: 10, shares: 1 });
      expect(first.usage).toBeGreaterThan(0);

      await seed(['readme']);

      expect(await readmeCounts()).toEqual(first);
    });
  });

  describe('a seed that names no scenario', () => {
    it('removes the README runs, projects, cards, usage rows and share', async () => {
      await seed(['readme']);
      expect(await readmeCounts()).toMatchObject({ projects: 2, cards: 10 });

      await seed([]);

      expect(await readmeCounts()).toEqual({
        runs: [],
        projects: 0,
        cards: 0,
        usage: 0,
        shares: 0,
      });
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
