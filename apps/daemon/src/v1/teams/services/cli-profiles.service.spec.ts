import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { knowledgeDb } from '../../knowledge/__tests__/knowledge-db';
import { make } from '../../memory/__tests__/memory-db';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Task } from '../../tasks/entity/task.entity';
import { knownCliProfiles } from '../__tests__/known-cli-profiles';
import { member, teamOf } from '../__tests__/team-builders';
import type { Team, TeamMember, TeamOverlay } from '../teams.types';
import {
  configDirToken,
  redactConfigDirs,
} from '../utils/config-dir-redaction';
import type { CliProfilesService } from './cli-profiles.service';

describe('CliProfilesService', () => {
  let home: string;
  const dirOf = (name: string): string => join(home, name);

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'cli-profiles-'));
    for (const name of ['manifest', 'work', 'project', 'stranger']) {
      mkdirSync(dirOf(name));
    }
    vi.stubEnv('HOME', home);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  function build(
    options: Omit<Parameters<typeof knownCliProfiles>[0] & object, 'named'> & {
      named?: {
        name: string;
        configDir: string;
        agentKind: 'claude' | 'codex';
      }[];
    } = {},
  ): CliProfilesService {
    return knownCliProfiles({
      named: [
        { name: 'Manifest', configDir: dirOf('manifest'), agentKind: 'codex' },
        { name: 'Work', configDir: dirOf('work'), agentKind: 'claude' },
      ],
      ...options,
    });
  }

  it('lists the named profiles first, then those a project runs on, each once', async () => {
    const profiles = build({
      projects: [
        { agentKind: 'codex', configDir: dirOf('project') },
        { agentKind: 'codex', configDir: `${dirOf('manifest')}/` },
        { agentKind: null, configDir: dirOf('stranger') },
      ],
    });

    expect(await profiles.list()).toEqual([
      { agentKind: 'codex', configDir: dirOf('manifest'), name: 'Manifest' },
      { agentKind: 'claude', configDir: dirOf('work'), name: 'Work' },
      { agentKind: 'codex', configDir: dirOf('project'), name: 'project' },
    ]);
  });

  it('never takes a folder off a board card, whose profile an agent writes itself', async () => {
    const { orm } = await knowledgeDb();
    const em = orm.em.fork();
    const spoofed = dirOf('evil/Work');
    em.persist([
      make(Project, {
        id: 'p1',
        name: 'Shop',
        folder: home,
        agentKind: 'claude',
        configDir: dirOf('project'),
      }),
      make(Task, {
        id: 't1',
        projectId: 'p1',
        title: 'T',
        agentKind: 'claude',
        configDir: spoofed,
      }),
    ]);
    await em.flush();
    const profiles = build({
      projects: await new ProjectDao(orm.em.fork()).listAll(),
    });

    expect((await profiles.list()).map(({ configDir }) => configDir)).toEqual([
      dirOf('manifest'),
      dirOf('work'),
      dirOf('project'),
    ]);
    for (const value of [spoofed, configDirToken(spoofed)]) {
      expect(await profiles.find('claude', value)).toMatchObject({
        ok: false,
        code: 'CONFIG_DIR_UNKNOWN',
      });
    }
    await orm.close();
  });

  it("keeps a named profile its own CLI's when a project of another CLI runs on its folder", async () => {
    const profiles = build({
      projects: [{ agentKind: 'codex', configDir: dirOf('work') }],
    });

    expect(await profiles.find('codex', dirOf('work'))).toMatchObject({
      ok: false,
      code: 'CONFIG_DIR_OTHER_CLI',
    });
  });

  it('finds a profile by its token, its folder and its folder under the home', async () => {
    const profiles = build();
    const found = {
      ok: true,
      profile: {
        agentKind: 'codex',
        configDir: dirOf('manifest'),
        name: 'Manifest',
      },
    };

    for (const value of [
      configDirToken(dirOf('manifest')),
      dirOf('manifest'),
      `${dirOf('manifest')}/`,
      '~/manifest',
    ]) {
      expect(await profiles.find('codex', value)).toEqual(found);
    }
  });

  it.each([
    ['a folder nobody named', () => dirOf('stranger')],
    [
      'a path that leads out of a known one',
      () => `${dirOf('manifest')}/../stranger`,
    ],
    ['a token of no known folder', () => '<set:00000000>'],
  ])('refuses %s', async (_name, value) => {
    expect(await build().find('codex', value())).toMatchObject({
      ok: false,
      code: 'CONFIG_DIR_UNKNOWN',
    });
  });

  it("refuses another CLI's profile, naming both", async () => {
    const answer = await build().find('codex', dirOf('work'));

    expect(answer).toEqual({
      ok: false,
      code: 'CONFIG_DIR_OTHER_CLI',
      message:
        'the profile "Work" belongs to Claude Code, and this agent runs Codex: leave configDir out or name one of its own',
    });
  });

  it('refuses a known profile whose folder is gone, and one its CLI cannot run on', async () => {
    rmSync(dirOf('manifest'), { recursive: true });

    expect(await build().find('codex', dirOf('manifest'))).toMatchObject({
      ok: false,
      code: 'CONFIG_DIR_UNUSABLE',
    });
    expect(
      await build({ unsupported: 'it has none' }).find('claude', dirOf('work')),
    ).toEqual({
      ok: false,
      code: 'CONFIG_DIR_UNSUPPORTED',
      message: 'it has none',
    });
  });

  describe('what a card calls a profile', () => {
    it('is the name the user gave it', () => {
      expect(build().cardNameOf(`${dirOf('work')}/`)).toBe('Work');
    });

    it('is the name the user gave it when the folder is reached through a link', () => {
      symlinkSync(dirOf('work'), dirOf('work-link'));

      expect(build().cardNameOf(dirOf('work-link'))).toBe('Work');
    });

    it('is the folder of one nobody named, though it ends like a named one', () => {
      expect(build().cardNameOf(dirOf('evil/Work'))).toBe(
        '~/evil/Work (unnamed)',
      );
    });

    it('tells two profiles of one name apart by their folders', () => {
      const profiles = build({
        named: [
          { name: 'Work', configDir: dirOf('work'), agentKind: 'claude' },
          { name: 'work ', configDir: dirOf('manifest'), agentKind: 'codex' },
        ],
      });

      expect(profiles.cardNameOf(dirOf('work'))).toBe('Work (~/work)');
      expect(profiles.cardNameOf(dirOf('manifest'))).toBe('work  (~/manifest)');
    });
  });

  describe('the profiles a proposed team names', () => {
    const RECORDED = '/Users/me/.claude-recorded';
    const SPARE = '/Users/me/.claude-spare';
    const AWAY = '/Users/me/.claude-away';
    const CURRENT: Team = teamOf([
      member('coder', {
        configDir: RECORDED,
        pool: [{ agent: 'claude', configDir: SPARE }],
        mcpByAccount: [
          { agent: 'claude', configDir: SPARE, mcpDisabled: ['github'] },
          { agent: 'claude', configDir: AWAY, mcpDisabled: ['linear'] },
        ],
      }),
    ]);
    const proposing = (overrides: Partial<TeamMember>): Team => ({
      ...CURRENT,
      members: [
        {
          ...CURRENT.members[0]!,
          pool: undefined,
          mcpByAccount: undefined,
          ...overrides,
        },
      ],
    });

    it('keeps every one the team already records, by its token or its folder', async () => {
      for (const proposed of [redactConfigDirs(CURRENT), CURRENT]) {
        expect(await build().resolveTeam(proposed, [CURRENT])).toEqual({
          ok: true,
          value: CURRENT,
        });
      }
    });

    it('follows a recorded one wherever the edit moved it', async () => {
      const promoted = proposing({
        configDir: configDirToken(SPARE),
        pool: [{ agent: 'claude', configDir: configDirToken(RECORDED) }],
      });

      expect(await build().resolveTeam(promoted, [CURRENT])).toMatchObject({
        ok: true,
        value: {
          members: [{ configDir: SPARE, pool: [{ configDir: RECORDED }] }],
        },
      });
    });

    it('takes a known one of the same CLI, for a member and for its pool', async () => {
      const proposed = proposing({
        configDir: configDirToken(dirOf('work')),
        pool: [{ agent: 'codex', configDir: dirOf('manifest') }],
      });

      expect(await build().resolveTeam(proposed, [])).toMatchObject({
        ok: true,
        value: {
          members: [
            {
              configDir: dirOf('work'),
              pool: [{ configDir: dirOf('manifest') }],
            },
          ],
        },
      });
    });

    it.each([
      ['a folder nobody named', () => dirOf('stranger'), 'CONFIG_DIR_UNKNOWN'],
      [
        "another CLI's profile",
        () => dirOf('manifest'),
        'CONFIG_DIR_OTHER_CLI',
      ],
      ['a mangled token', () => '<set>', 'CONFIG_DIR_UNKNOWN'],
    ])('refuses %s, on a member and in its pool', async (_, value, code) => {
      for (const proposed of [
        proposing({ configDir: value() }),
        proposing({ pool: [{ agent: 'claude', configDir: value() }] }),
      ]) {
        expect(await build().resolveTeam(proposed, [CURRENT])).toMatchObject({
          ok: false,
          code,
        });
      }
    });

    it('refuses a recorded one moved to another CLI, without its folder in the words', async () => {
      const answer = await build().resolveTeam(
        proposing({ agent: 'codex', configDir: RECORDED }),
        [CURRENT],
      );

      expect(answer).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
      expect(JSON.stringify(answer)).toContain(configDirToken(RECORDED));
      expect(JSON.stringify(answer)).not.toContain(RECORDED);
    });

    it("holds a project's overlay to the same rule, for every place it names one", async () => {
      const team = proposing({ configDir: undefined });
      const named = { configDir: dirOf('work') };
      const resolve = (
        overlay: Parameters<CliProfilesService['resolveOverlay']>[0],
      ) => build().resolveOverlay(overlay, team, [team]);

      for (const overlay of [
        { allMembers: { claude: named } },
        { members: { coder: { settings: named } } },
        {
          members: {
            coder: { pool: [{ agent: 'claude' as const, ...named }] },
          },
        },
      ]) {
        expect(await resolve(overlay)).toEqual({ ok: true, value: overlay });
      }
      const refused: TeamOverlay[] = [
        { allMembers: { codex: named } },
        {
          members: {
            coder: { settings: { agent: 'codex' as const, ...named } },
          },
        },
        {
          members: { coder: { pool: [{ agent: 'codex' as const, ...named }] } },
        },
        { members: { ghost: { settings: named } } },
        { allMembers: { claude: { configDir: dirOf('stranger') } } },
      ];
      for (const overlay of refused) {
        expect(await resolve(overlay)).toMatchObject({ ok: false });
      }
    });
  });
});
