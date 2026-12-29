import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MikroORM } from '@mikro-orm/sqlite';
import {
  defineConfig,
  MikroORM as Orm,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';

import { entityClasses } from '../../../__tests__/profile-database';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team, TeamOverlay } from '../../teams/teams.types';
import { applyTeamOverlay } from '../../teams/utils/team-overlay';
import { parseTeamOverlayYaml } from '../../teams/utils/team-overlay-yaml';
import { parseTeamYaml } from '../../teams/utils/team-yaml';
import type { Migration } from '../migrations.types';
import { MigrationRunnerService } from '../services/migration-runner.service';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { savedAgentsAndBasedOnTeams } from './m0009-saved-agents-and-based-on-teams';
import { MIGRATIONS } from './migration-registry';

const NAMES = ['Nora', 'Otis', 'Pia', 'Quinn', 'Rosa', 'Sven', 'Tara'];
const IDS = NAMES.map((name) => name.toLowerCase());

/** A team shaped as a real one: seven members, seventeen blocks, seven stages, pools and long texts. */
function devTeam(): Team {
  return {
    name: 'Dev Team',
    description: 'Builds and checks',
    maxActiveTurns: 5,
    members: NAMES.map((name, at) => ({
      id: IDS[at]!,
      name,
      role: `${name} does part ${at}`,
      character: at % 2 === 0 ? `${name} is calm.\nShort words.` : undefined,
      instructions: `# ${name}\n\nFirst rule: "quote" it.\n\n  - indented #not a comment\n`,
      agent: at === 3 ? 'codex' : 'claude',
      model: at === 3 ? 'gpt-6' : 'opus',
      effort: 'high',
      approval: 'auto',
      configDir: '/accounts/personal',
      ...(at === 1
        ? {
            pool: [
              { agent: 'claude', model: 'opus', configDir: '/accounts/two' },
              { agent: 'codex', model: 'gpt-6' },
            ],
          }
        : {}),
      ...(at === 2 ? { mcpDisabled: ['github'] } : {}),
    })),
    triggers: [{ kind: 'first-message', member: 'nora' }],
    instructionBlocks: Array.from({ length: 17 }, (_, at) => ({
      id: `block-${at}`,
      title: `Block ${at}`,
      text: `Rule ${at}:\n\n${'word '.repeat(40)}`,
      audience: at % 3 === 0 ? 'everyone' : [IDS[at % 7]!, IDS[(at + 2) % 7]!],
    })),
    stages: Array.from({ length: 7 }, (_, at) => ({
      id: `stage-${at}`,
      title: `Stage ${at}`,
      goal: `Goal ${at}`,
      ...(at < 6 ? { next: [`stage-${at + 1}`] } : {}),
      responsible: [IDS[at]!],
    })),
  };
}

const OVERLAYS: Record<string, TeamOverlay> = {
  p1: {
    allMembers: { claude: { configDir: '/accounts/work' } },
    members: {
      rosa: {
        settings: { effort: 'low' },
        extraInstructions: 'Only the web part.',
      },
    },
    instructionBlocks: [
      { id: 'own', title: 'Here', text: 'Use pnpm.', audience: 'everyone' },
    ],
  },
  p2: {
    members: { quinn: { settings: { agent: 'claude', model: 'sonnet' } } },
  },
  p3: { members: { pia: { mcpDisabled: [], mcpAllowed: ['linear'] } } },
  p4: {
    members: {
      otis: { pool: [{ agent: 'claude', model: 'haiku' }] },
      ghost: { extraInstructions: 'Nobody here.' },
    },
    instructionBlocks: [
      { id: 'own', title: 'A', text: 'A.', audience: ['otis', 'ghost'] },
    ],
  },
  p5: {
    allMembers: { codex: { model: 'gpt-7' }, claude: { approval: 'ask' } },
  },
};

describe('0009-saved-agents-and-based-on-teams', () => {
  let orm: MikroORM;
  let dir: string;
  const logged: string[] = [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-m0009-'));
    logged.length = 0;
    orm = await Orm.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: await entityClasses(),
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
      }),
    );
    await orm.schema.create();
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  const runner = (step: Migration = savedAgentsAndBasedOnTeams) =>
    new MigrationRunnerService(orm.em, {
      migrations: [appMigrationsJournal, step],
      userDataDir: dir,
      appVersion: '9.9.9',
      writeLine: () => undefined,
    });

  const migrate = async (step?: Migration) => {
    await runner(step).run();
    return runner(step).runLibrary();
  };

  function put(path: string, text: string): void {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }

  const read = (path: string) => readFileSync(join(dir, path), 'utf8');

  const row = async (
    table: string,
    values: Record<string, unknown>,
  ): Promise<void> => {
    const columns = await orm.em
      .fork()
      .getConnection()
      .execute<{ name: string; notnull: number; dflt_value: unknown }[]>(
        `pragma table_info(\`${table}\`)`,
      );
    const filled = Object.fromEntries(
      columns
        .filter((column) => column.notnull && column.dflt_value === null)
        .map((column) => [column.name, 0]),
    );
    await orm.em
      .fork()
      .getKysely<Record<string, Record<string, unknown>>>()
      .insertInto(table)
      .values({ ...filled, ...values })
      .execute();
  };

  const rows = (table: string, columns: string[]) =>
    orm.em
      .fork()
      .getKysely<Record<string, Record<string, unknown>>>()
      .selectFrom(table)
      .select(columns)
      .orderBy(columns[0]!)
      .execute();

  const project = (id: string, values: Record<string, unknown> = {}) =>
    row('projects', {
      id,
      name: `Acme ${id}`,
      team_slug: 'dev-team',
      ...values,
    });

  const overlayText = (id: string) =>
    `# kept by hand\n${stringify(OVERLAYS[id])}`;

  async function profile(): Promise<{ team: string }> {
    const team = `# our team\n${stringify(devTeam())}`;
    put('teams/dev-team.team.yaml', team);
    for (const id of Object.keys(OVERLAYS)) {
      put(`teams/overlays/dev-team/${id}.overlay.yaml`, overlayText(id));
      await project(id);
    }
    await project('plain');
    return { team };
  }

  const store = () =>
    new TeamStoreService(
      { teamsDir: join(dir, 'teams') },
      undefined,
      undefined,
      new AgentLibraryStore({ agentsDir: join(dir, 'agents') }),
    );

  const overlays = (teams: TeamStoreService) =>
    new TeamOverlayService(teams, new ProjectDao(orm.em.fork()), orm.em);

  it('runs every project on exactly the team it ran before', async () => {
    const { team: source } = await profile();
    const shared = parseTeamYaml(source);

    await migrate();

    const teams = store();
    const service = overlays(teams);
    expect((await teams.get('dev-team')).team).toEqual(shared);
    for (const id of Object.keys(OVERLAYS)) {
      const before = applyTeamOverlay(
        shared,
        parseTeamOverlayYaml(overlayText(id)),
        `project:${id}`,
      ).team;
      const slug = `dev-team-acme-${id}`;
      const now = await service.effective('dev-team', shared, id);
      expect(now).toMatchObject({ slug: 'dev-team', overlay: { child: slug } });
      expect(now.team).toEqual({ ...before, name: `Dev Team · Acme ${id}` });
      expect((await service.effectiveBySlug(slug, id)).team).toEqual(now.team);
    }
    expect(await service.effective('dev-team', shared, 'plain')).toMatchObject({
      team: shared,
      overlay: null,
    });
    expect(await rows('projects', ['id', 'team_slug'])).toEqual([
      ...Object.keys(OVERLAYS).map((id) => ({
        id,
        team_slug: `dev-team-acme-${id}`,
      })),
      { id: 'plain', team_slug: 'dev-team' },
    ]);
  });

  it('makes one agent of each member, that no called agent may call', async () => {
    await profile();

    await migrate();

    const { agents, unreadable } = await store().agents.list();
    expect(unreadable).toEqual([]);
    expect(agents.map(({ id, callable }) => ({ id, callable }))).toEqual(
      IDS.map((id) => ({ id, callable: false })),
    );
  });

  it('keeps the comments and the old files, and puts everything back on the way down', async () => {
    const { team } = await profile();
    await migrate();
    expect(read('teams/dev-team.team.yaml')).toContain('# our team');
    const after = await rows('projects', ['id', 'team_slug']);

    await runner().revert(savedAgentsAndBasedOnTeams.id);

    expect(read('teams/dev-team.team.yaml')).toBe(team);
    expect(
      readdirSync(join(dir, 'teams')).filter((name) => name.endsWith('.yaml')),
    ).toEqual(['dev-team.team.yaml']);
    expect(readdirSync(join(dir, 'agents'))).toEqual([]);
    expect(
      (await rows('projects', ['id', 'team_slug'])).map(
        (entry) => entry.team_slug,
      ),
    ).toEqual(after.map(() => 'dev-team'));

    await migrate();
    expect(await rows('projects', ['id', 'team_slug'])).toEqual(after);
  });

  it('starts over from the old files when the launch was cut off before the rows were written', async () => {
    const { team } = await profile();
    const cut: Migration = {
      ...savedAgentsAndBasedOnTeams,
      kind: 'library',
      up: async (context) => {
        await savedAgentsAndBasedOnTeams.up(context);
        throw new Error('power cut');
      },
    };
    await expect(migrate(cut)).rejects.toThrow('power cut');
    expect(read('teams/dev-team.team.yaml')).not.toBe(team);

    await migrate();

    expect((await store().agents.list()).agents.map(({ id }) => id)).toEqual(
      IDS,
    );
    expect(await store().slugs()).toHaveLength(6);
    expect(parseTeamYaml(team)).toEqual((await store().get('dev-team')).team);
  });

  it('files the threads, their spend and the change log under the team their differences became', async () => {
    await profile();
    const snapshot = (projectId: string) =>
      JSON.stringify({ projectId, hash: 'h', overlay: {} });
    for (const [id, teamId, overlay] of [
      ['r1', 'dev-team', snapshot('p1')],
      ['r2', 'dev-team', null],
      ['r3', 'other', snapshot('p1')],
      ['r4', 'dev-team', snapshot('gone')],
    ] as const) {
      await row('runs', {
        id,
        team_id: teamId,
        team_overlay_snapshot: overlay,
      });
      await row('usage_activity', { id: `u-${id}`, run_id: id, dedup_key: id });
    }
    await row('team_change_log', {
      id: 'c1',
      slug: 'dev-team',
      project_id: 'p1',
    });
    await row('team_change_log', {
      id: 'c2',
      slug: 'dev-team',
      project_id: null,
    });

    await migrate();

    const child = 'dev-team-acme-p1';
    expect(
      await rows('runs', ['id', 'team_id', 'team_child', 'worker_name']),
    ).toEqual([
      {
        id: 'r1',
        team_id: 'dev-team',
        team_child: child,
        worker_name: 'Dev Team · Acme p1',
      },
      { id: 'r2', team_id: 'dev-team', team_child: null, worker_name: null },
      { id: 'r3', team_id: 'other', team_child: null, worker_name: null },
      { id: 'r4', team_id: 'dev-team', team_child: null, worker_name: null },
    ]);
    expect(
      (await rows('usage_activity', ['run_id', 'team_child'])).map(
        (entry) => entry.team_child,
      ),
    ).toEqual([child, null, null, null]);
    expect(await rows('team_change_log', ['id', 'team_child'])).toEqual([
      { id: 'c1', team_child: child },
      { id: 'c2', team_child: null },
    ]);
  });

  it('refuses to run a project whose differences cannot be read, and names what it did not carry over', async () => {
    await profile();
    put('teams/overlays/dev-team/p2.overlay.yaml', 'members: [oops');
    put('teams/overlays/dev-team/p3.overlay.yaml', '');
    put('teams/overlays/dev-team/idle.overlay.yaml', overlayText('p1'));
    await project('idle', { team_slug: null });
    put('teams/torn.team.yaml', 'name: [');

    await migrate();

    const teams = store();
    const service = overlays(teams);
    const { team } = await teams.get('dev-team');
    await expect(service.effective('dev-team', team, 'p2')).rejects.toThrow(
      'Dev Team · Acme p2',
    );
    expect(await service.effective('dev-team', team, 'p3')).toMatchObject({
      overlay: null,
    });
    expect(read('teams/torn.team.yaml')).toBe('name: [');
    const report = JSON.parse(read('agent-library-report.json')) as {
      based: unknown[];
      notApplied: { what: string }[];
    };
    expect(report.based).toHaveLength(4);
    expect(report.notApplied.map(({ what }) => what)).toEqual([
      'teams/torn.team.yaml',
      'What Acme idle changed in Dev Team',
      'What Acme p2 changed in Dev Team',
    ]);
  });

  it('gives a project that named its own CLI an agent, and its open cards what they took from it', async () => {
    await project('solo', {
      team_slug: null,
      agent_kind: 'claude',
      model: 'opus',
      approval: 'auto',
    });
    const card = (id: string, values: Record<string, unknown>) =>
      row('tasks', {
        id,
        project_id: 'solo',
        status: 'todo',
        title: id,
        ...values,
      });
    await card('a-inherits', {});
    await card('b-same-cli', { agent_kind: 'claude', effort: 'low' });
    await card('c-other-cli', { agent_kind: 'codex' });
    await card('d-trims', { model: 'haiku' });
    await card('e-done', { agent_kind: 'claude', status: 'done' });

    await migrate();

    expect(await rows('projects', ['id', 'agent_id', 'team_slug'])).toEqual([
      { id: 'solo', agent_id: 'acme-solo-default', team_slug: null },
    ]);
    expect(await store().agents.get('acme-solo-default')).toMatchObject({
      projectId: 'solo',
      agent: { agent: 'claude', model: 'opus', approval: 'auto' },
    });
    const same = {
      effort: null,
      approval: null,
      model: null,
      agent_kind: null,
    };
    expect(
      await rows('tasks', ['id', 'agent_kind', 'model', 'effort', 'approval']),
    ).toEqual([
      { ...same, id: 'a-inherits' },
      {
        id: 'b-same-cli',
        agent_kind: 'claude',
        model: 'opus',
        effort: 'low',
        approval: 'auto',
      },
      { ...same, id: 'c-other-cli', agent_kind: 'codex' },
      {
        id: 'd-trims',
        agent_kind: 'claude',
        model: 'haiku',
        effort: null,
        approval: 'auto',
      },
      { ...same, id: 'e-done', agent_kind: 'claude' },
    ]);
  });

  it('shares one agent between teams that hold the same member, and names the team of a different one', async () => {
    const other = devTeam();
    other.name = 'Ops';
    other.members = [
      { ...other.members[0]! },
      { ...other.members[1]!, model: 'haiku' },
    ];
    other.instructionBlocks = [];
    delete other.stages;
    put('teams/dev-team.team.yaml', stringify(devTeam()));
    put('teams/ops.team.yaml', stringify(other));

    await migrate();

    const teams = store();
    expect((await teams.agents.list()).agents).toHaveLength(8);
    expect(
      (await teams.get('ops')).team.members.map(({ id, name, model }) => ({
        id,
        name,
        model,
      })),
    ).toEqual([
      { id: 'nora', name: 'Nora', model: 'opus' },
      { id: 'otis', name: 'Otis (Ops)', model: 'haiku' },
    ]);
  });

  const reportedNotApplied = () =>
    (
      JSON.parse(read('agent-library-report.json')) as {
        notApplied: { what: string }[];
      }
    ).notApplied.map(({ what }) => what);

  const ownCli = (id: string, values: Record<string, unknown> = {}) =>
    project(id, {
      team_slug: null,
      agent_kind: 'claude',
      model: 'opus',
      ...values,
    });

  it('starts an agent of a project that ran in Plan in Ask, and says so', async () => {
    await ownCli('planner', { approval: 'plan' });

    await migrate();

    expect(
      (await store().agents.get('acme-planner-default')).agent.approval,
    ).toBe('ask');
    expect(reportedNotApplied()).toEqual([
      expect.stringContaining('Acme planner'),
    ]);
  });

  it('goes on with an inheriting card’s chat under the new agent, and lets go of it on the way down', async () => {
    await ownCli('solo');
    for (const [id, cli] of [
      ['a', null],
      ['b', 'codex'],
    ] as const) {
      await row('runs', { id: `r-${id}` });
      await row('tasks', {
        id,
        project_id: 'solo',
        status: 'todo',
        title: id,
        run_id: `r-${id}`,
        agent_kind: cli,
      });
    }

    await migrate();

    expect(await rows('runs', ['id', 'agent_id'])).toEqual([
      { id: 'r-a', agent_id: 'acme-solo-default' },
      { id: 'r-b', agent_id: null },
    ]);

    await runner().revert(savedAgentsAndBasedOnTeams.id);

    expect(await rows('runs', ['id', 'agent_id'])).toEqual([
      { id: 'r-a', agent_id: null },
      { id: 'r-b', agent_id: null },
    ]);
  });

  it('keeps what was written since when the database is replaced, moving only its rows', async () => {
    await profile();
    await migrate();
    const path = 'teams/dev-team-acme-p1.team.yaml';
    const edited = `${read(path)}# edited since\n`;
    put(path, edited);
    const connection = orm.em.fork().getConnection();
    await connection.execute(
      `delete from app_migrations where id = '${savedAgentsAndBasedOnTeams.id}'`,
    );
    await connection.execute(
      "update projects set team_slug = 'dev-team' where id = 'p1'",
    );

    await migrate();

    expect(read(path)).toBe(edited);
    expect(await rows('projects', ['id', 'team_slug'])).toContainEqual({
      id: 'p1',
      team_slug: 'dev-team-acme-p1',
    });
  });

  it('moves the library past a link whose file is gone, keeping the link', async () => {
    await profile();
    const link = join(dir, 'teams', 'away.team.yaml');
    symlinkSync(join(dir, 'unmounted.yaml'), link);

    expect((await migrate()).applied).toEqual([savedAgentsAndBasedOnTeams.id]);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });

  it('keeps on an open card the larger context window it took from its project', async () => {
    await ownCli('wide', { context_window: '1m' });
    await row('tasks', {
      id: 'card',
      project_id: 'wide',
      status: 'todo',
      title: 'card',
      agent_kind: 'claude',
    });

    await migrate();

    expect(await rows('tasks', ['id', 'context_window'])).toEqual([
      { id: 'card', context_window: '1m' },
    ]);
    expect(reportedNotApplied()).toEqual([]);

    await runner().revert(savedAgentsAndBasedOnTeams.id);
    expect(await rows('tasks', ['id', 'context_window'])).toEqual([
      { id: 'card', context_window: null },
    ]);
  });

  it.each([
    ['its folder cannot be listed', 'teams/overlays/dev-team', 0o300],
    ['no folder of differences can be listed', 'teams/overlays', 0o300],
  ])(
    'runs a project with its differences though %s',
    async (_, folder, mode) => {
      const { team: source } = await profile();
      const shared = parseTeamYaml(source);
      chmodSync(join(dir, folder), mode);
      try {
        await migrate();
      } finally {
        chmodSync(join(dir, folder), 0o700);
      }

      const now = await overlays(store()).effective('dev-team', shared, 'p1');
      expect(now.overlay).toMatchObject({ child: 'dev-team-acme-p1' });
      expect(now.team.members.find(({ id }) => id === 'rosa')).toMatchObject({
        effort: 'low',
        configDir: '/accounts/work',
      });
      expect(reportedNotApplied()).toContain(folder);
    },
  );

  it('refuses every project of a team whose folder of differences cannot be opened, and names them', async () => {
    const { team: source } = await profile();
    const shared = parseTeamYaml(source);
    const folder = join(dir, 'teams/overlays/dev-team');
    chmodSync(folder, 0o000);
    try {
      await migrate();
    } finally {
      chmodSync(folder, 0o700);
    }

    await expect(
      overlays(store()).effective('dev-team', shared, 'p1'),
    ).rejects.toThrow('Dev Team · Acme p1');
    expect(reportedNotApplied()).toContain('What Acme p1 changed in Dev Team');
  });

  it('finishes a way down that was cut off before the rows were written', async () => {
    const { team } = await profile();
    await migrate();
    const cut: Migration = {
      ...savedAgentsAndBasedOnTeams,
      kind: 'library',
      down: async (context) => {
        await savedAgentsAndBasedOnTeams.down(context);
        throw new Error('power cut');
      },
    };
    await expect(runner(cut).revert(cut.id)).rejects.toThrow('power cut');

    await runner().revert(savedAgentsAndBasedOnTeams.id);

    expect(read('teams/dev-team.team.yaml')).toBe(team);
    expect(
      (await rows('projects', ['id', 'team_slug'])).map(
        (entry) => entry.team_slug,
      ),
    ).toEqual([...Object.keys(OVERLAYS), 'plain'].map(() => 'dev-team'));

    await migrate();
    expect(await rows('projects', ['id', 'team_slug'])).toContainEqual({
      id: 'p1',
      team_slug: 'dev-team-acme-p1',
    });
  });

  it('runs after the plugin step, on a new profile and on one that already took it', async () => {
    const all = (migrations: readonly Migration[]) =>
      new MigrationRunnerService(orm.em, {
        migrations,
        userDataDir: dir,
        appVersion: '9.9.9',
        writeLine: () => undefined,
      });
    const at = MIGRATIONS.indexOf(savedAgentsAndBasedOnTeams);
    const before = MIGRATIONS.slice(0, at);
    const through = MIGRATIONS.slice(0, at + 1);
    await profile();
    put('plugins/ci.plugin.yaml', 'name: CI\n');

    expect((await all(before).run()).applied.at(-1)).toBe(
      '0008-plugin-folders',
    );
    expect((await all(before).runLibrary()).applied).toEqual([]);
    expect((await all(through).run()).applied).toEqual([]);
    expect((await all(through).runLibrary()).applied).toEqual([
      savedAgentsAndBasedOnTeams.id,
    ]);

    expect(existsSync(join(dir, 'plugins/ci/plugin.yaml'))).toBe(true);
    expect(await store().slugs()).toHaveLength(6);
  });

  it('never gives a converted member the id a chat’s own agent answers to', async () => {
    const team = devTeam();
    team.members[0]!.name = 'Agent';
    put('teams/dev-team.team.yaml', stringify(team));

    await migrate();

    expect(
      (await store().agents.list()).agents.map(({ id }) => id),
    ).not.toContain('agent');
  });

  it('changes nothing in a new profile', async () => {
    expect((await migrate()).applied).toEqual([savedAgentsAndBasedOnTeams.id]);
    expect(readdirSync(dir)).toEqual([]);
  });
});
