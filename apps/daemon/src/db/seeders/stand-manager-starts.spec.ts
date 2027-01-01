import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pendingCardRequestIds } from '../../v1/agents/utils/pending-question';
import { readMemberQuestions } from '../../v1/agents/utils/team-member-questions';
import { StartGroupWorkSchema } from '../../v1/command-center/command-center.types';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { CommandCenterStartGroup } from '../../v1/command-center/entity/command-center-start-group.entity';
import { CommandCenterThreadStart } from '../../v1/command-center/entity/command-center-thread-start.entity';
import { Project } from '../../v1/projects/entity/project.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { standFixtureDb } from './__tests__/stand-fixture-db';
import { WORKING_RUNS_PROFILE } from './stand-epics';
import { LONG_BRIEF, LONG_TITLE } from './stand-manager-starts-groups';
import { MANAGER_CHAT_ID as MANAGER } from './stand-manager-starts-roster';
import { LONG_AGENT_NAME } from './stand-manager-starts-world';
import {
  type StandScenarioName,
  StandScenariosSeeder,
} from './stand-scenarios.seeder';

describe('the manager-starts scenarios', () => {
  let db: Awaited<ReturnType<typeof standFixtureDb>>;
  let libraryDir: string;
  let userDataRoot: string;

  beforeEach(async () => {
    db = await standFixtureDb();
    libraryDir = await mkdtemp(join(tmpdir(), 'stand-library-'));
    userDataRoot = await mkdtemp(join(tmpdir(), 'stand-userdata-'));
  });

  afterEach(async () => {
    await db.orm.close(true);
    await rm(libraryDir, { recursive: true, force: true });
    await rm(userDataRoot, { recursive: true, force: true });
  });

  async function seed(scenarios: readonly StandScenarioName[]): Promise<void> {
    const em = db.em.fork();
    await new StandScenariosSeeder().run(em, {
      scenarios,
      teamsDir: libraryDir,
      userDataDir: userDataRoot,
    });
    await em.flush();
  }

  const managerRows = () =>
    db.em.fork().find(Item, { runId: MANAGER }, { orderBy: { seq: 'asc' } });

  const payloadOf = (row: Item) =>
    JSON.parse(row.payload) as Record<string, unknown> & {
      input?: Record<string, unknown>;
    };

  async function groupsOf() {
    const rows = await db.em.fork().find(CommandCenterStartGroup, {
      managerRunId: MANAGER,
    });
    return rows.map((row) => ({
      row,
      works: StartGroupWorkSchema.array().parse(JSON.parse(row.works)),
    }));
  }

  it('asks for every thread of every group with an answer naming its group and request', async () => {
    await seed(['manager-starts-asking']);
    const groups = await groupsOf();
    const answers = (await managerRows())
      .filter((row) => row.kind === 'tool_result')
      .flatMap((row) => {
        const { result } = payloadOf(row) as { result: string };
        return result.startsWith('{"status"')
          ? [
              JSON.parse(result.split('\n')[0]!) as {
                startId: string;
                groupId: string;
              },
            ]
          : [];
      });

    expect(
      answers.map(({ groupId, startId }) => [groupId, startId]).sort(),
    ).toEqual(
      groups
        .flatMap(({ row, works }) => works.map((work) => [row.id, work.id]))
        .sort(),
    );
    const starts = await db.em.fork().find(CommandCenterThreadStart, {
      managerRunId: MANAGER,
    });
    expect(starts.map(({ id }) => id).sort()).toEqual(
      answers.map(({ startId }) => startId).sort(),
    );
    const runs = await db.em.fork().find(Run, {
      id: { $in: starts.flatMap(({ runId }) => runId ?? []) },
    });
    expect(runs.length).toBe(
      starts.filter(({ runId }) => runId !== null).length - 1,
    );
  });

  it('leaves a boot nothing to resume, start, report or put on screen', async () => {
    await seed(['manager-starts-asking']);
    const em = db.em.fork();
    const runs = await em.find(Run, {});
    expect(
      runs.filter(
        (run) =>
          run.status === 'running' && run.profileId !== WORKING_RUNS_PROFILE,
      ),
    ).toEqual([]);

    const projects = new Set((await em.find(Project, {})).map(({ id }) => id));
    for (const start of await em.find(CommandCenterThreadStart, {})) {
      const cutOff = start.startingAt !== null && start.runId === null;
      const unheard = start.runId !== null && start.reportedAt === null;
      const drained =
        start.approvedAt !== null &&
        start.startingAt === null &&
        start.failedAt === null &&
        projects.has(start.projectId);
      expect([start.title, cutOff, unheard, drained]).toEqual([
        start.title,
        false,
        false,
        false,
      ]);
    }

    const rows = await managerRows();
    const relayed = rows
      .filter((row) => row.kind === 'approval_request')
      .map(payloadOf)
      .filter((payload) => payload.toolName === 'thread_question')
      .map(({ input }) => [input!.threadRunId, input!.threadRequestId]);
    const asked = runs.flatMap((run) =>
      [
        ...pendingCardRequestIds(run.pendingQuestion),
        ...readMemberQuestions(run.pendingMemberQuestions).map(
          ({ card }) => card.requestId,
        ),
      ].map((requestId) => [run.id, requestId]),
    );
    expect(relayed.sort()).toEqual(asked.sort());

    const told = new Set(
      rows.flatMap((row) =>
        (
          (payloadOf(row).threadDone as { runId: string }[] | undefined) ?? []
        ).map(({ runId }) => runId),
      ),
    );
    const onRoster = new Set(
      (await em.find(CommandCenterRosterEntry, { leftAt: null })).map(
        ({ threadRunId }) => threadRunId,
      ),
    );
    expect(
      runs
        .filter(
          (run) =>
            onRoster.has(run.id) &&
            (run.status === 'failed' || run.threadOutcome !== null),
        )
        .filter((run) => !told.has(run.id))
        .map(({ title }) => title),
    ).toEqual([]);
  });

  it('holds the long name, title and brief a row has to fit', async () => {
    await seed(['manager-starts']);
    const starts = await db.em.fork().find(CommandCenterThreadStart, {
      managerRunId: MANAGER,
    });
    const audit = starts.find(({ title }) => title === LONG_TITLE)!;

    expect([LONG_AGENT_NAME.length, LONG_TITLE.length]).toEqual([60, 200]);
    expect([audit.brief.length, audit.brief]).toEqual([20_000, LONG_BRIEF]);
  });

  it('stands a Start card only for manager-starts-asking', async () => {
    const standing = async () => {
      const rows = (await managerRows()).map((row) => ({
        kind: row.kind,
        id: payloadOf(row).id,
      }));
      const answered = new Set(
        rows.filter((row) => row.kind === 'approval_verdict').map((r) => r.id),
      );
      return rows.filter(
        (row) =>
          row.kind === 'approval_request' &&
          String(row.id).startsWith('command-center-starts:') &&
          !answered.has(row.id),
      );
    };

    await seed(['manager-starts']);
    expect(await standing()).toEqual([]);

    await seed(['manager-starts-asking']);
    expect(await standing()).toHaveLength(1);
  });

  it('writes a manager nobody has written to, with the same projects', async () => {
    await seed(['manager-empty']);
    const projects = await db.em.fork().find(Project, {});

    expect(await managerRows()).toEqual([]);
    expect(projects.map(({ name }) => name).sort()).toEqual([
      'Billing',
      'Shop website',
    ]);
  });

  it('replaces its rows on a second seed rather than doubling them', async () => {
    const counts = async () => {
      const em = db.em.fork();
      return [
        await em.count(Run, {}),
        await em.count(Item, {}),
        await em.count(CommandCenterStartGroup, {}),
        await em.count(CommandCenterThreadStart, {}),
        await em.count(CommandCenterRosterEntry, {}),
      ];
    };
    await seed(['manager-starts']);
    const first = await counts();
    await seed(['manager-starts']);

    expect(await counts()).toEqual(first);
  });

  it('refuses to be seeded beside another manager chat', async () => {
    await expect(seed(['command-center', 'manager-starts'])).rejects.toThrow(
      /seed one of them alone/,
    );
  });
});
