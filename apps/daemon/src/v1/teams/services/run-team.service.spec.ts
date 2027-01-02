import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../../agents/dao/run.dao';
import type { HomeAsks } from '../../machines/services/home-asks.service';
import type { Run } from '../../runs/entity/run.entity';
import { schedulesDb } from '../../schedules/__tests__/schedules-db';
import { member, teamOf } from '../__tests__/team-builders';
import type { Team } from '../teams.types';
import { teamSnapshotOf } from '../utils/team-snapshot';
import type { CliProfilesService } from './cli-profiles.service';
import { RunTeamService } from './run-team.service';
import type { TeamStoreService } from './team-store.service';

// Schema-VALID on purpose: a copy the schema cannot read is REFUSED (see the
// cases below), so an invalid fixture would fail the "reads its own copy"
// cases for a reason that has nothing to do with them.
const teamWith = (instructions: string): Team =>
  teamOf([member('engineer', { instructions })], { name: 'Dev Team' });

function doubles(library: Team, stored: Partial<Run> | null) {
  const updates: { id: string; data: Partial<Run> }[] = [];
  const runDao = {
    getById: vi.fn(async () => stored),
    updateWithoutActivity: vi.fn(async (id: string, data: Partial<Run>) => {
      updates.push({ id, data });
      return 1;
    }),
  } as unknown as RunDao;
  const get = vi.fn(async (slug: string) => ({ slug, team: library }));
  const store = { get } as unknown as TeamStoreService;
  const em = { fork: () => ({}) } as unknown as EntityManager;
  return { service: new RunTeamService(em, runDao, store), updates, get };
}

describe('RunTeamService', () => {
  it('answers with the run’s OWN copy, whatever the library now says', async () => {
    // The reported defect: editing the team changed every run made from it.
    const { service, get } = doubles(teamWith('edited since'), null);
    const run = {
      id: 'run-1',
      teamId: 'dev-team',
      teamSnapshot: teamSnapshotOf(teamWith('as it started')),
    };

    const kept = await service.teamOf(run);

    expect(kept.members.find((m) => m.id === 'engineer')).toMatchObject({
      instructions: 'as it started',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('FREEZES a run that kept no copy on its first read, and reads the library once', async () => {
    const { service, updates, get } = doubles(teamWith('library today'), null);
    const run: Pick<Run, 'id' | 'teamSnapshot'> & { teamId: string } = {
      id: 'run-old',
      teamId: 'dev-team',
      teamSnapshot: null,
    };

    const first = await service.teamOf(run);
    expect(first.members.find((m) => m.id === 'engineer')).toMatchObject({
      instructions: 'library today',
    });
    expect(updates).toEqual([
      {
        id: 'run-old',
        data: { teamSnapshot: teamSnapshotOf(teamWith('library today')) },
      },
    ]);
    // The object it was handed carries the copy now, so a later read of the
    // same run is served from it even after the library changes.
    expect(run.teamSnapshot).not.toBeNull();
    get.mockResolvedValue({
      slug: 'dev-team',
      team: teamWith('edited later'),
    });
    const second = await service.teamOf(run);
    expect(second.members.find((m) => m.id === 'engineer')).toMatchObject({
      instructions: 'library today',
    });
    expect(get).toHaveBeenCalledTimes(1);
  });

  /**
   * An unreadable copy is still the team the run STARTED with. Read as "no
   * copy yet", it would be overwritten with the library's current team,
   * so the run would go on under its old name running whatever the library
   * holds today — and the only record of what it did run would be destroyed
   * doing it.
   */
  describe('a copy the current schema cannot read', () => {
    it.each([
      ['a shape this build does not know', '{"not":"a team"}'],
      ['text that is not JSON at all', '{"name": "Dev Team", "nodes": ['],
    ])(
      '%s is refused, never replaced from the library',
      async (_label, raw) => {
        const { service, updates, get } = doubles(
          teamWith('library today'),
          null,
        );
        const run = {
          id: 'run-2',
          teamId: 'dev-team',
          teamSnapshot: raw,
        };

        await expect(service.teamOf(run)).rejects.toMatchObject({
          errorCode: 'TEAM_SNAPSHOT_UNREADABLE',
        });

        expect(updates).toEqual([]);
        expect(get).not.toHaveBeenCalled();
        expect(run.teamSnapshot).toBe(raw);
      },
    );

    it('says which run and what could not be read', async () => {
      const { service } = doubles(teamWith('library today'), null);

      await expect(
        service.teamOf({
          id: 'run-2',
          teamId: 'dev-team',
          teamSnapshot: '{"not":"a team"}',
        }),
      ).rejects.toThrow(/run-2.*cannot be read/);
    });
  });

  it('reads a copy kept while teams were node graphs as the converted team, never refusing it', async () => {
    const legacyGraph = {
      name: 'Dev Team',
      nodes: [
        { id: 'start', kind: 'trigger', trigger: 'manual' },
        {
          id: 'engineer',
          kind: 'agent',
          agent: 'claude',
          approval: 'auto',
          description: 'builds it',
          role: 'as it started',
        },
      ],
      edges: [{ from: 'start', to: 'engineer', kind: 'data' }],
    };
    const { service, updates, get } = doubles(teamWith('library today'), null);
    const run = {
      id: 'run-graph',
      teamId: 'dev-team',
      teamSnapshot: JSON.stringify(legacyGraph),
    };

    const read = await service.teamOf(run);

    expect(read).toMatchObject({
      name: 'Dev Team',
      members: [
        {
          id: 'engineer',
          name: 'engineer',
          role: 'builds it',
          instructions: 'as it started',
        },
      ],
      triggers: [{ kind: 'first-message', member: 'engineer' }],
    });
    expect(updates).toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(run.teamSnapshot).toBe(JSON.stringify(legacyGraph));
  });

  it('serves the route from the run row, and refuses a chat run', async () => {
    const teamRun = {
      id: 'run-3',
      teamId: 'dev-team',
      teamSnapshot: teamSnapshotOf(teamWith('kept')),
    } as Run;
    const { service } = doubles(teamWith('library'), teamRun);
    await expect(service.snapshotOfRun('run-3')).resolves.toMatchObject({
      team: { name: 'Dev Team' },
    });

    const chat = { id: 'chat-1', teamId: null } as Run;
    const { service: forChat } = doubles(teamWith('library'), chat);
    await expect(forChat.snapshotOfRun('chat-1')).rejects.toThrow();
  });

  it('names each profile folder the copy holds the way a card names it', async () => {
    const team = teamOf(
      [
        member('lead', {
          configDir: '/private/var/profiles/work',
          pool: [{ agent: 'claude', configDir: '/private/var/profiles/spare' }],
        }),
      ],
      { name: 'Dev Team' },
    );
    const run = {
      id: 'run-4',
      teamId: 'dev-team',
      teamSnapshot: teamSnapshotOf(team),
    } as Run;
    const runDao = { getById: vi.fn(async () => run) } as unknown as RunDao;
    const cardNameOf = vi.fn((folder: string) =>
      folder.endsWith('/work') ? 'Work' : '~/spare (unnamed)',
    );
    const service = new RunTeamService(
      { fork: () => ({}) } as unknown as EntityManager,
      runDao,
      {} as TeamStoreService,
      { cardNameOf } as unknown as CliProfilesService,
    );

    await expect(service.snapshotOfRun('run-4')).resolves.toMatchObject({
      profileNames: {
        '/private/var/profiles/work': 'Work',
        '/private/var/profiles/spare': '~/spare (unnamed)',
      },
    });
  });

  describe('the connection switches of a member', () => {
    const kept = member('engineer', { mcpDisabled: ['linear'] });
    const service = (
      run: Partial<Run>,
      library: () => Team['members'],
    ): { service: RunTeamService; updates: Partial<Run>[] } => {
      const updates: Partial<Run>[] = [];
      const runDao = {
        getById: async () => ({
          id: 'run-1',
          teamSnapshot: teamSnapshotOf(teamOf([kept], { name: 'Dev Team' })),
          ...run,
        }),
        updateWithoutActivity: async (_id: string, data: Partial<Run>) => {
          updates.push(data);
          return 1;
        },
      } as unknown as RunDao;
      const store = {
        files: async () => ({ agents: {} }),
        wireOf: (_files: unknown, slug: string) => {
          expect(slug).toBe('shop-team');
          return { team: teamOf(library(), { name: 'Shop' }) };
        },
        agents: { wireOf: () => ({ agent: library()[0] }) },
      } as unknown as TeamStoreService;
      return {
        service: new RunTeamService(
          { fork: () => ({}) } as unknown as EntityManager,
          runDao,
          store,
        ),
        updates,
      };
    };
    const TEAM = { teamId: 'dev-team', teamChild: 'shop-team' };

    it('are those its team has now, not those it started with', async () => {
      const now = service(TEAM, () => [
        member('engineer', { mcpRegistryDisabled: ['global/figma'] }),
      ]);
      await expect(
        now.service.connectionSwitchesOf('run-1', kept),
      ).resolves.toEqual({ mcpRegistryDisabled: ['global/figma'] });
      const { team } = await now.service.snapshotOfRun('run-1');
      expect(team.members[0]).toMatchObject({
        mcpDisabled: undefined,
        mcpByAccount: [
          { agent: 'claude', mcpRegistryDisabled: ['global/figma'] },
        ],
      });
    });

    it('are asked of the Mac a chat on a server was started from, and stay as it last said while it is away', async () => {
      const { service: there, updates } = service(
        { ...TEAM, home: '{}' },
        () => {
          throw new Error('a library of that server');
        },
      );
      const home = {
        isConnected: vi.fn(() => true),
        ask: vi.fn(async () => ({
          switches: { mcpDisabled: ['figma'] } as object | null,
        })),
      };
      Object.assign(there, { home });
      await expect(there.connectionSwitchesOf('run-1', kept)).resolves.toEqual({
        mcpDisabled: ['figma'],
      });
      expect(updates[0]!.teamSnapshot).toContain('figma');
      home.ask.mockResolvedValue({ switches: null });
      await expect(there.connectionSwitchesOf('run-1', kept)).resolves.toEqual({
        mcpDisabled: ['linear'],
      });
    });

    describe('of two members of a chat on a server, asked of its Mac at once', () => {
      let db: Awaited<ReturnType<typeof schedulesDb>>;
      let there: RunTeamService;
      let connected: boolean;
      let answers: {
        member: string;
        say: (switches: object) => void;
      }[];
      const engineer = member('engineer');
      const reviewer = member('reviewer');

      beforeEach(async () => {
        db = await schedulesDb();
        await db.seedRun('run-1', {
          ...TEAM,
          home: '{}',
          teamSnapshot: teamSnapshotOf(
            teamOf([engineer, reviewer], { name: 'Dev Team' }),
          ),
        });
        connected = true;
        answers = [];
        there = new RunTeamService(
          db.em,
          db.runDao,
          {} as TeamStoreService,
          undefined,
          {
            isConnected: () => connected,
            ask: (_runId: string, asked: { member: { id: string } }) =>
              new Promise((resolve) => {
                answers.push({
                  member: asked.member.id,
                  say: (switches) => resolve({ switches }),
                });
              }),
          } as unknown as HomeAsks,
        );
      });

      afterEach(async () => {
        await db.orm.close(true);
      });

      it.each([
        ['in the order they were asked', [0, 1]],
        ['the other way round', [1, 0]],
      ])('hold for both once it is away, answered %s', async (_how, order) => {
        const asked = [engineer, reviewer].map((one) =>
          there.connectionSwitchesOf('run-1', one),
        );
        await vi.waitFor(() => expect(answers).toHaveLength(2));
        for (const at of order) {
          const { member: id, say } = answers[at]!;
          say({ mcpRegistryDisabled: [`global/off-for-${id}`] });
        }
        await Promise.all(asked);

        connected = false;
        for (const one of [engineer, reviewer]) {
          await expect(
            there.connectionSwitchesOf('run-1', one),
          ).resolves.toEqual({
            mcpRegistryDisabled: [`global/off-for-${one.id}`],
          });
        }
      });

      it('are those it said last for both conversations of one, though an older answer comes after it', async () => {
        const first = there.connectionSwitchesOf('run-1', engineer);
        await vi.waitFor(() => expect(answers).toHaveLength(1));
        const second = there.connectionSwitchesOf('run-1', engineer);
        await vi.waitFor(() => expect(answers).toHaveLength(2));
        answers[1]!.say({ mcpDisabled: ['figma'] });
        await expect(second).resolves.toEqual({ mcpDisabled: ['figma'] });
        answers[0]!.say({});
        await vi.waitFor(() => expect(answers).toHaveLength(3));
        answers[2]!.say({ mcpDisabled: ['figma'] });
        await expect(first).resolves.toEqual({ mcpDisabled: ['figma'] });

        connected = false;
        await expect(
          there.connectionSwitchesOf('run-1', engineer),
        ).resolves.toEqual({ mcpDisabled: ['figma'] });
      });
    });

    it('stay those of the run’s copy once the team is gone, does not read, or has no such member', async () => {
      for (const library of [
        () => {
          throw new Error('gone');
        },
        () => [member('reviewer')],
      ]) {
        await expect(
          service(TEAM, library).service.connectionSwitchesOf('run-1', kept),
        ).resolves.toEqual({ mcpDisabled: ['linear'] });
      }
    });

    it('are the saved agent’s in its own chat, and the copy’s for whoever joined it', async () => {
      const run = {
        teamId: 'agent:engineer',
        teamOrigin: 'agent',
        agentId: 'engineer',
      };
      const chat = service(run, () => [member('engineer')]).service;
      await expect(chat.connectionSwitchesOf('run-1', kept)).resolves.toEqual(
        {},
      );
      await expect(
        chat.connectionSwitchesOf(
          'run-1',
          member('joined', { mcpDisabled: ['slack'] }),
        ),
      ).resolves.toEqual({ mcpDisabled: ['slack'] });
    });

    it('stay in the chat for every agent of it once a second one joined, from what the first one’s file said then', async () => {
      const own = {
        teamId: 'agent:engineer',
        teamOrigin: 'agent' as const,
        agentId: 'engineer',
      };
      const saved = member('engineer', {
        mcpRegistryDisabled: ['global/figma'],
        mcpAllowed: ['slack'],
        pool: [
          { agent: 'claude', configDir: '/p/spare', mcpDisabled: ['github'] },
        ],
      });
      const zed = member('zed');
      const before = service(own, () => [saved]).service;
      const run = {
        id: 'run-1',
        ...own,
        teamSnapshot: teamSnapshotOf(teamOf([kept])),
      } as Run;
      expect(await before.asKeptHere(run, teamOf([kept]))).toEqual(
        teamOf([kept]),
      );
      const team = await before.asKeptHere(run, teamOf([kept, zed]));
      expect(team.members).toEqual([
        {
          ...kept,
          mcpDisabled: undefined,
          mcpRegistryDisabled: ['global/figma'],
          mcpAllowed: ['slack'],
          mcpByAccount: [
            { agent: 'claude', configDir: '/p/spare', mcpDisabled: ['github'] },
          ],
        },
        zed,
      ]);

      const after = service(
        { ...own, teamSnapshot: teamSnapshotOf(team) },
        () => [member('engineer', { mcpDisabled: ['changed-since'] })],
      );
      await expect(
        after.service.connectionSwitchesOf('run-1', kept),
      ).resolves.toEqual({
        mcpRegistryDisabled: ['global/figma'],
        mcpAllowed: ['slack'],
      });
      await after.service.setConnections('run-1', 'engineer', {
        mcpDisabled: ['linear'],
        mcpRegistryDisabled: [],
        mcpAllowed: null,
        mcpByAccount: [],
      });
      expect(after.updates).toHaveLength(1);
    });

    describe('on a profile whose folder is a link', () => {
      let dir: string;
      let real: string;
      let link: string;

      beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'geniro-run-team-'));
        real = join(await realpath(dir), 'work');
        link = join(dir, 'link');
        await mkdir(real);
        await symlink(real, link);
      });

      afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
      });

      const off = {
        mcpDisabled: ['github'],
        mcpRegistryDisabled: ['global/x'],
      };
      const written = () =>
        member('engineer', {
          configDir: link,
          mcpByAccount: [{ agent: 'claude', configDir: link, ...off }],
        });
      const running = () => member('engineer', { configDir: real });

      it('stay off for a turn that names it by its real path, from the saved team and from a copy alone', async () => {
        const chatTeam = {
          teamId: 'chat:run-1',
          teamOrigin: 'chat' as const,
          teamSnapshot: teamSnapshotOf(teamOf([written()], { name: 'Team' })),
        };
        for (const runs of [
          service(TEAM, () => [written()]),
          service(chatTeam, () => []),
        ]) {
          await expect(
            runs.service.connectionSwitchesOf('run-1', running()),
          ).resolves.toEqual(off);
        }
      });

      it('are shown on the account the chat moved to, spelled as they are kept', async () => {
        const moved = service(
          {
            ...TEAM,
            teamSnapshot: teamSnapshotOf(
              teamOf([running()], { name: 'Dev Team' }),
            ),
          },
          () => [written()],
        );
        const { team, profileNames } =
          await moved.service.snapshotOfRun('run-1');
        expect(team.members[0]).toMatchObject({
          configDir: link,
          mcpByAccount: [{ agent: 'claude', configDir: link, ...off }],
        });
        expect(Object.keys(profileNames)).not.toContain(real);

        const alone = service(
          {
            teamId: 'chat:run-1',
            teamOrigin: 'chat',
            teamSnapshot: teamSnapshotOf(
              teamOf([{ ...written(), configDir: real }], { name: 'Team' }),
            ),
          },
          () => [],
        );
        expect(
          (await alone.service.snapshotOfRun('run-1')).team.members[0],
        ).toMatchObject({
          configDir: link,
          mcpByAccount: [{ configDir: link }],
        });
      });
    });

    it('are written on a team kept nowhere else, and refused where a saved one has them', async () => {
      const switches = {
        mcpDisabled: ['slack'],
        mcpRegistryDisabled: [],
        mcpAllowed: null,
        mcpByAccount: [],
      };
      const here = service(
        { teamId: 'chat:run-1', teamOrigin: 'chat' },
        () => [],
      );
      await here.service.setConnections('run-1', 'engineer', switches);
      expect(
        JSON.parse(here.updates[0]!.teamSnapshot!).members[0].mcpDisabled,
      ).toEqual(['slack']);

      const saved = service(TEAM, () => [kept]);
      await expect(
        saved.service.setConnections('run-1', 'engineer', switches),
      ).rejects.toMatchObject({ errorCode: 'CONNECTIONS_SAVED_ELSEWHERE' });
      expect(saved.updates).toEqual([]);
    });
  });
});
