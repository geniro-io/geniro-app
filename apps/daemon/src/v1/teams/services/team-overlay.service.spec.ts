import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { knownCliProfiles } from '../__tests__/known-cli-profiles';
import { member, teamOf } from '../__tests__/team-builders';
import type { Team } from '../teams.types';
import { configDirToken } from '../utils/config-dir-redaction';
import {
  type OverlayProfileResolver,
  TeamOverlayService,
} from './team-overlay.service';
import { TeamOverlayStoreService } from './team-overlay-store.service';
import { TeamStoreService } from './team-store.service';

interface FakeProject {
  id: string;
  name: string;
  teamSlug: string | null;
  folder?: string;
  agentKind?: string | null;
  configDir?: string | null;
}

describe('TeamOverlayService', () => {
  let dir: string;
  let store: TeamStoreService;
  let overlays: TeamOverlayStoreService;
  let projects: Map<string, FakeProject>;
  let events: ProjectEventBus;
  let service: TeamOverlayService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-overlay-service-'));
    store = new TeamStoreService({ teamsDir: dir });
    overlays = new TeamOverlayStoreService({ teamsDir: dir });
    projects = new Map();
    events = new ProjectEventBus();
    const dao = {
      getById: async (id: string) => projects.get(id) ?? null,
      listAll: async () => [...projects.values()],
    } as unknown as ProjectDao;
    service = new TeamOverlayService(
      overlays,
      store,
      dao,
      { fork: () => ({}) } as never,
      events,
    );
    await store.create(
      teamOf(
        [member('lead', { instructions: 'Plan it.' }), member('reviewer')],
        {
          name: 'Dev',
          instructionBlocks: [
            {
              id: 'b1',
              title: 'Shared',
              text: 'Be brief.',
              audience: 'everyone',
            },
          ],
        },
      ),
      'dev',
    );
    await store.create(teamOf([member('solo')], { name: 'Ops' }), 'ops');
    projects.set('p1', { id: 'p1', name: 'Geniro', teamSlug: 'dev' });
    projects.set('p2', { id: 'p2', name: 'Manifest', teamSlug: 'ops' });
    projects.set('p3', { id: 'p3', name: 'Site', teamSlug: null });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('lists projects defaulting to the team, then inactive overlays naming what they now default to', async () => {
    await service.save(
      'dev',
      'p1',
      { members: { lead: { settings: { effort: 'max' } } } },
      null,
    );
    await service.save('dev', 'p2', { instructionBlocks: [] }, null);

    const scopes = await service.scopes('dev');

    expect(
      scopes.map((s) => [s.projectName, s.active, s.defaultTeamName]),
    ).toEqual([
      ['Geniro', true, 'Dev'],
      ['Manifest', false, 'Ops'],
    ]);
    expect(scopes[0]).toMatchObject({ hasOverlay: true, overrides: 1 });
  });

  it('applies the overlay only to the project’s default team', async () => {
    await service.save(
      'dev',
      'p1',
      { members: { lead: { settings: { effort: 'max' } } } },
      null,
    );
    await service.save(
      'dev',
      'p2',
      { members: { lead: { settings: { effort: 'max' } } } },
      null,
    );

    const inDefault = await service.effectiveBySlug('dev', 'p1');
    const elsewhere = await service.effectiveBySlug('dev', 'p2');
    const none = await service.effectiveBySlug('dev', null);

    expect(inDefault.team.members[0]!.effort).toBe('max');
    expect(inDefault.overlay).toMatchObject({ projectId: 'p1' });
    expect(elsewhere.team.members[0]!.effort).toBeUndefined();
    expect(elsewhere.overlay).toBeNull();
    expect(none.overlay).toBeNull();
  });

  it('answers a broken overlay file in one short sentence, with the file and the parser’s first line kept apart', async () => {
    await overlays.save('dev', 'p1', {}, null);
    await writeFile(overlays.pathOf('dev', 'p1'), 'members: lead: model\n');
    const sentence = 'Project “Geniro”: team “Dev” settings can’t be read.';
    const detail = expect.stringMatching(
      /^\S+overlays\/dev\/p1\.overlay\.yaml\nYAML parse error: [^\n]+$/,
    );

    const refused = {
      errorCode: 'TEAM_OVERLAY_UNREADABLE',
      message: sentence,
      data: { fields: [{ name: 'detail', path: 'detail', message: detail }] },
    };

    await expect(service.effectiveBySlug('dev', 'p1')).rejects.toMatchObject(
      refused,
    );
    await expect(service.get('dev', 'p1')).rejects.toMatchObject(refused);
    await expect(service.refusalOf('dev', 'p1')).resolves.toEqual({
      reason: sentence,
      detail,
    });
  });

  it('writes a file under the home folder with ~', async () => {
    await overlays.save('dev', 'p1', {}, null);
    await writeFile(overlays.pathOf('dev', 'p1'), 'members: lead: model\n');
    vi.stubEnv('HOME', dir);
    try {
      const refusal = await service.refusalOf('dev', 'p1');

      expect(refusal?.detail).toMatch(/^~\/overlays\/dev\/p1\.overlay\.yaml\n/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('answers an overlay the team cannot take the same way', async () => {
    await overlays.save(
      'dev',
      'p1',
      {
        instructionBlocks: [
          { id: 'b', title: 'One', text: 'x', audience: 'everyone' },
          { id: 'b', title: 'Two', text: 'y', audience: 'everyone' },
        ],
      },
      null,
    );

    await expect(service.effectiveBySlug('dev', 'p1')).rejects.toMatchObject({
      errorCode: 'TEAM_OVERLAY_INVALID',
      message: 'Project “Geniro”: team “Dev” settings can’t be used.',
      data: {
        fields: [
          {
            message: expect.stringMatching(
              /p1\.overlay\.yaml\n.*Duplicate instruction block/,
            ),
          },
        ],
      },
    });
  });

  it('clips long project and team names, so the sentence stays two lines', async () => {
    projects.set('p1', {
      id: 'p1',
      name: 'Payments platform and admin console',
      teamSlug: 'dev',
    });
    await overlays.save('dev', 'p1', {}, null);
    await writeFile(overlays.pathOf('dev', 'p1'), 'members: lead: model\n');

    const refusal = await service.refusalOf('dev', 'p1');

    expect(refusal?.reason).toBe(
      'Project “Payments pl…”: team “Dev” settings can’t be read.',
    );
  });

  it('refuses a save that would not run and writes nothing', async () => {
    await expect(
      service.save(
        'dev',
        'p1',
        { members: { lead: { settings: { agent: 'codex', model: '' } } } },
        null,
      ),
    ).rejects.toMatchObject({ errorCode: 'TEAM_OVERLAY_INVALID' });
    expect(await overlays.get('dev', 'p1')).toBeNull();
  });

  it('reports orphans on read', async () => {
    await overlays.save('dev', 'p1', {
      members: { gone: { extraInstructions: 'x' } },
    });

    expect((await service.get('dev', 'p1')).orphans).toEqual(['members.gone']);
  });

  it('removes a deleted project’s overlays when the project event says so', async () => {
    service.onModuleInit();
    await overlays.save('dev', 'p3', {});
    await overlays.save('ops', 'p3', {});

    events.publish({ projectId: 'p3' });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(await overlays.listForProject('p3')).toEqual(['dev', 'ops']);

    projects.delete('p3');
    events.publish({ projectId: 'p3' });
    await vi.waitFor(async () => {
      expect(await overlays.listForProject('p3')).toEqual([]);
    });
    service.onModuleDestroy();
  });

  it('lists every team’s overlay a project holds, its default team’s first', async () => {
    await overlays.save('ops', 'p1', {
      members: { solo: { extraInstructions: 'kept' } },
    });
    await overlays.save('dev', 'p1', {
      instructionBlocks: [
        { id: 'x', title: 'P', text: 'Project rule', audience: 'everyone' },
      ],
    });

    expect(await service.forProject('p1')).toMatchObject([
      { slug: 'dev', teamName: 'Dev', active: true, blocks: 1 },
      { slug: 'ops', teamName: 'Ops', active: false, notes: 1 },
    ]);
    expect(await service.forProject('p3')).toEqual([]);
  });

  it('sweeps at boot the overlays of projects deleted while the daemon was down', async () => {
    await overlays.save('dev', 'p1', {});
    await overlays.save('dev', 'gone', {});
    await overlays.save('ops', 'gone', {});
    await overlays.save('ops', 'p2', {});

    service.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect(await overlays.listForProject('gone')).toEqual([]);
    });
    expect(await overlays.listForTeam('dev')).toEqual(['p1']);
    expect(await overlays.listForTeam('ops')).toEqual(['p2']);
  });

  it('checks a proposed overlay against the team and diffs it from the file', async () => {
    const { team } = await store.get('dev');
    await overlays.save('dev', 'p1', {
      members: { lead: { settings: { effort: 'low' } } },
    });

    const ok = await service.prepareChange('dev', team, 'p1', {
      members: { lead: { settings: { effort: 'max' } } },
    });
    expect(ok).toMatchObject({
      ok: true,
      current: {
        overlay: { members: { lead: { settings: { effort: 'low' } } } },
      },
    });
    expect(ok.ok && ok.effective.members[0]!.effort).toBe('max');
    expect(ok.ok && ok.diffText).toContain('effort');

    expect(await service.prepareChange('dev', team, 'p2', {})).toMatchObject({
      ok: false,
      code: 'OVERLAY_INACTIVE',
    });
    expect(
      await service.prepareChange('dev', team, 'p1', { members: 3 }),
    ).toMatchObject({ ok: false, code: 'TEAM_OVERLAY_INVALID' });
  });

  it('puts a read_teams token back to the profile it names, and refuses what its resolver refuses', async () => {
    const team = teamOf([
      member('lead', { agent: 'claude', configDir: '/profiles/work' }),
    ]);
    const codexTeam = teamOf([
      member('lead', { agent: 'codex', configDir: '/profiles/work' }),
    ]);
    const proposed = (configDir: string) => ({
      members: { lead: { pool: [{ agent: 'claude' as const, configDir }] } },
    });

    const resolver =
      (own: Team): OverlayProfileResolver =>
      (overlay, recorded) =>
        knownCliProfiles().resolveOverlay(overlay, own, recorded);

    const restored = await service.prepareChange(
      'dev',
      team,
      'p1',
      proposed(configDirToken('/profiles/work')),
      { resolveProfiles: resolver(team) },
    );
    expect(restored.ok && restored.overlay.members!.lead!.pool).toEqual([
      { agent: 'claude', configDir: '/profiles/work' },
    ]);
    expect(
      await service.prepareChange(
        'dev',
        team,
        'p1',
        proposed(configDirToken('/profiles/other')),
        { resolveProfiles: resolver(team) },
      ),
    ).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
    expect(
      await service.prepareChange(
        'dev',
        codexTeam,
        'p1',
        proposed(configDirToken('/profiles/work')),
        { resolveProfiles: resolver(codexTeam) },
      ),
    ).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
  });

  it('writes the overlay and then the team, putting the overlay back when the team write fails', async () => {
    const before = await overlays.save('dev', 'p1', {
      members: { lead: { extraInstructions: 'old' } },
    });

    await expect(
      service.writeWithTeam(
        'dev',
        'p1',
        { members: { lead: { extraInstructions: 'new' } } },
        before.hash,
        () => Promise.reject(new Error('team write failed')),
      ),
    ).rejects.toThrow('team write failed');
    expect((await overlays.get('dev', 'p1'))!.hash).toBe(before.hash);

    const restoreFails = vi
      .spyOn(overlays, 'restore')
      .mockRejectedValueOnce(new Error('disk gone'));
    await expect(
      service.writeWithTeam(
        'dev',
        'p1',
        { members: { lead: { extraInstructions: 'newer' } } },
        before.hash,
        () => Promise.reject(new Error('team write failed')),
      ),
    ).rejects.toThrow('team write failed');
    restoreFails.mockRestore();

    const meanwhile = await overlays.get('dev', 'p1');
    await expect(
      service.writeWithTeam(
        'dev',
        'p1',
        { members: { lead: { extraInstructions: 'mine' } } },
        meanwhile!.hash,
        async () => {
          const written = await overlays.get('dev', 'p1');
          await overlays.save(
            'dev',
            'p1',
            { members: { lead: { extraInstructions: 'typed meanwhile' } } },
            written!.hash,
          );
          throw new Error('team write failed');
        },
      ),
    ).rejects.toThrow('team write failed');
    expect(
      (await overlays.get('dev', 'p1'))!.overlay.members!.lead!
        .extraInstructions,
    ).toBe('typed meanwhile');

    const written = await service.writeWithTeam(
      'dev',
      'p1',
      { members: { lead: { extraInstructions: 'new' } } },
      (await overlays.get('dev', 'p1'))!.hash,
      () => Promise.resolve('team-saved'),
    );
    expect(written.team).toBe('team-saved');
    expect((await overlays.get('dev', 'p1'))!.hash).toBe(written.overlay.hash);
  });

  describe('cliProfilesForProject', () => {
    it('lists the project’s own profile, then the overlaid members and pool members, each once', async () => {
      await store.create(
        teamOf(
          [
            member('lead', {
              agent: 'claude',
              configDir: '/cfg/team',
              pool: [
                { agent: 'codex', approval: 'auto' },
                { agent: 'claude', approval: 'auto', configDir: '/cfg/pool' },
              ],
            }),
            member('reviewer', { agent: 'claude' }),
            member('twin', { agent: 'codex' }),
          ],
          { name: 'Cli' },
        ),
        'cli',
      );
      projects.set('p4', {
        id: 'p4',
        name: 'Cli',
        teamSlug: 'cli',
        folder: '/work/cli',
        agentKind: 'claude',
        configDir: '/cfg/project',
      });
      await overlays.save(
        'cli',
        'p4',
        { members: { lead: { settings: { configDir: '/cfg/overlay' } } } },
        null,
      );

      expect(await service.cliProfilesForProject('p4')).toEqual({
        folder: '/work/cli',
        profiles: [
          { agentKind: 'claude', dir: '/cfg/project' },
          { agentKind: 'claude', dir: '/cfg/overlay' },
          { agentKind: 'codex', dir: null },
          { agentKind: 'claude', dir: '/cfg/pool' },
          { agentKind: 'claude', dir: null },
        ],
      });
    });

    it('answers the project’s own profile alone when it has no team', async () => {
      projects.set('p5', {
        id: 'p5',
        name: 'Bare',
        teamSlug: null,
        folder: '/work/bare',
        agentKind: 'codex',
        configDir: null,
      });

      expect(await service.cliProfilesForProject('p5')).toEqual({
        folder: '/work/bare',
        profiles: [{ agentKind: 'codex', dir: null }],
      });
    });

    it('answers the project’s own profile alone when its team cannot be read', async () => {
      projects.set('p6', {
        id: 'p6',
        name: 'Gone',
        teamSlug: 'no-such-team',
        folder: '/work/gone',
        agentKind: 'claude',
        configDir: '/cfg/project',
      });

      expect(await service.cliProfilesForProject('p6')).toEqual({
        folder: '/work/gone',
        profiles: [{ agentKind: 'claude', dir: '/cfg/project' }],
      });
    });

    it('answers an empty list for a project with no profile of its own and no team', async () => {
      projects.set('p7', {
        id: 'p7',
        name: 'Empty',
        teamSlug: null,
        folder: '/work/empty',
        agentKind: null,
        configDir: null,
      });

      expect((await service.cliProfilesForProject('p7')).profiles).toEqual([]);
    });

    it('refuses an unknown project', async () => {
      await expect(service.cliProfilesForProject('nope')).rejects.toThrow(
        /No project/,
      );
    });
  });
});
