import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { applyPatch } from 'diff';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { knownCliProfiles } from '../__tests__/known-cli-profiles';
import { member, teamOf } from '../__tests__/team-builders';
import {
  type Team,
  type TeamChanges,
  TeamChangesSchema,
  type TeamMember,
} from '../teams.types';
import {
  configDirToken,
  redactOverlaySource,
} from '../utils/config-dir-redaction';
import { changesText } from '../utils/team-overlay';
import {
  type OverlayProfileResolver,
  TeamOverlayService,
} from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

interface FakeProject {
  id: string;
  name: string;
  teamSlug: string | null;
  agentId?: string | null;
  folder?: string;
  agentKind?: string | null;
  configDir?: string | null;
}

const note = (text: string): TeamChanges => ({
  members: { lead: { extraInstructions: text } },
});

describe('TeamOverlayService', () => {
  let dir: string;
  let store: TeamStoreService;
  let projects: Map<string, FakeProject>;
  let events: ProjectEventBus;
  let service: TeamOverlayService;

  // Each fork has its own identity map, as the ORM’s do.
  const fork = () => {
    const loaded: FakeProject[] = [];
    return {
      loaded,
      flush: async () => {
        loaded.forEach((project) => projects.set(project.id, { ...project }));
      },
    };
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-overlay-service-'));
    store = new TeamStoreService({ teamsDir: dir });
    projects = new Map();
    events = new ProjectEventBus();
    const dao = {
      getById: async (id: string, em: ReturnType<typeof fork>) => {
        const held = projects.get(id);
        if (held === undefined) {
          return null;
        }
        const copy = { ...held };
        em.loaded.push(copy);
        return copy;
      },
      listAll: async () => [...projects.values()],
    } as unknown as ProjectDao;
    service = new TeamOverlayService(store, dao, { fork } as never, events);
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
    await rm(`${dir}-agents`, { recursive: true, force: true });
  });

  const based = async (
    slug: string,
    projectId: string | null,
    changes: TeamChanges = {},
    name = slug,
  ): Promise<void> => {
    await store.createBased({ name, basedOn: 'dev', projectId, changes }, slug);
  };

  const leadInstructions = async (
    slug: string,
    projectId: string | null,
  ): Promise<string | undefined> =>
    (await service.effectiveBySlug(slug, projectId)).team.members[0]!
      .instructions;

  it('runs the project’s own based team where the base is named, and nowhere else', async () => {
    await based('dev-web', 'p1', note('Ours.'), 'Dev web');

    const here = await service.effectiveBySlug('dev', 'p1');
    expect(here.slug).toBe('dev');
    expect(here.team.name).toBe('Dev web');
    expect(here.team.members[0]!.instructions).toBe('Plan it.\n\nOurs.');
    expect(here.overlay).toMatchObject({ projectId: 'p1', child: 'dev-web' });

    expect((await service.effectiveBySlug('dev', 'p2')).overlay).toBeNull();
    expect((await service.effectiveBySlug('dev', null)).overlay).toBeNull();
  });

  it('lists a project’s team under the name of the one it follows, with what differs, and a broken file with its place', async () => {
    await based('dev-geniro', 'p1', note('Ship.'), 'Dev · Geniro');
    await based('dev-site', 'p3', {}, 'Dev · Site');
    const broken = join(dir, 'dev-site.team.yaml');
    await writeFile(
      broken,
      (await readFile(broken, 'utf8')).replace('changes:', 'changes: 1 #'),
    );

    const listed = await service.list();
    expect(
      listed.map(({ slug, name, shownName }) => [slug, name, shownName]).sort(),
    ).toEqual([
      ['dev', 'Dev', 'Dev'],
      ['dev-geniro', 'Dev · Geniro', 'Dev'],
      ['ops', 'Ops', 'Ops'],
    ]);
    expect(
      listed.find(({ slug }) => slug === 'dev-geniro')?.differences,
    ).toMatchObject({ otherwise: 1, instructions: 0 });
    expect(listed.find(({ slug }) => slug === 'dev')?.differences).toBeNull();
    expect(await store.listUnreadable()).toEqual([
      expect.objectContaining({
        slug: 'dev-site',
        projectId: 'p3',
        basedOn: 'dev',
      }),
    ]);
  });

  it('refuses a team of another project as TEAM_NOT_HERE', async () => {
    await based('dev-web', 'p1');

    for (const projectId of ['p2', null]) {
      await expect(
        service.effectiveBySlug('dev-web', projectId),
      ).rejects.toMatchObject({ errorCode: 'TEAM_NOT_HERE' });
    }
  });

  it('refuses two based teams in one project, naming both, unless one is its worker', async () => {
    await based('dev-web', 'p1', note('Web.'), 'Dev web');
    await based('dev-api', 'p1', note('Api.'), 'Dev api');

    await expect(service.effectiveBySlug('dev', 'p1')).rejects.toMatchObject({
      errorCode: 'TEAM_SEVERAL_HERE',
      message: expect.stringMatching(/Dev api and Dev web/),
    });

    projects.get('p1')!.teamSlug = 'dev-api';
    expect(await leadInstructions('dev', 'p1')).toBe('Plan it.\n\nApi.');
  });

  it('makes a project’s first based team its worker, leaving a project on another team alone', async () => {
    const first = await service.createFor('dev', { projectId: 'p1' });
    await service.createFor('dev', { projectId: 'p1' });
    await service.createFor('dev', { projectId: 'p2' });

    expect(projects.get('p1')!.teamSlug).toBe(first.slug);
    expect(projects.get('p2')!.teamSlug).toBe('ops');
  });

  it('keeps the team that stood in for the base when a project gets a second one', async () => {
    const stoodIn = await service.createFor('dev', {
      name: 'Quick',
      projectId: null,
    });
    await store.place(stoodIn.slug, { projectId: 'p1' });
    expect(projects.get('p1')!.teamSlug).toBe('dev');

    await service.createFor('dev', { name: 'Night', projectId: 'p1' });

    expect(projects.get('p1')!.teamSlug).toBe(stoodIn.slug);
    expect((await service.effectiveBySlug('dev', 'p1')).team.name).toBe(
      'Quick',
    );
  });

  it('writes a project’s differences to a based team made on the first write, and refuses a stale one', async () => {
    const first = await service.writeOverlay('dev', 'p1', note('one'), null);

    expect(projects.get('p1')!.teamSlug).toBe(first.child);
    expect(await leadInstructions('dev', 'p1')).toBe('Plan it.\n\none');
    expect((await store.get('dev')).team.members[0]!.instructions).toBe(
      'Plan it.',
    );

    const second = await service.writeOverlay(
      'dev',
      'p1',
      note('two'),
      first.hash,
    );
    await expect(
      service.writeOverlay('dev', 'p1', note('three'), first.hash),
    ).rejects.toMatchObject({ errorCode: 'TEAM_OVERLAY_CHANGED' });
    await expect(
      service.writeOverlay('dev', 'p1', note('three'), null),
    ).rejects.toMatchObject({ errorCode: 'TEAM_OVERLAY_CHANGED' });
    expect((await service.storedOverlay('dev', 'p1'))!.hash).toBe(second.hash);
    expect(await leadInstructions('dev', 'p1')).toBe('Plan it.\n\ntwo');
    await expect(
      service.writeOverlay('dev', 'p3', note('x'), second.hash),
    ).rejects.toMatchObject({ errorCode: 'TEAM_OVERLAY_CHANGED' });
  });

  it('keeps a copy of the file it replaces, and lets one of two writes from the same version through', async () => {
    const first = await service.writeOverlay('dev', 'p1', note('v1'), null);
    expect(first.backup).toBeNull();

    const results = await Promise.allSettled([
      service.writeOverlay('dev', 'p1', note('left'), first.hash),
      service.writeOverlay('dev', 'p1', note('right'), first.hash),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const won = results.find((result) => result.status === 'fulfilled')!;
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { errorCode: 'TEAM_OVERLAY_CHANGED' } });
    expect(await readFile(join(dir, won.value.backup!), 'utf8')).toContain(
      'v1',
    );
  });

  it('answers a team that cannot be put together in one short sentence, with the file and first line apart', async () => {
    await based('dev-web', 'p1', {}, 'Dev web');
    await writeFile(store.locate('dev').path, 'name: [');
    const refused = {
      errorCode: 'TEAM_BASE_UNREADABLE',
      message: 'Team “Dev web” can’t be put together.',
      data: {
        fields: [
          {
            name: 'detail',
            path: 'detail',
            message: expect.stringMatching(
              /dev-web\.team\.yaml\n[^\n]*base team 'dev'[^\n]*$/,
            ),
          },
        ],
      },
    };

    await expect(
      service.effectiveBySlug('dev-web', 'p1'),
    ).rejects.toMatchObject(refused);
    await expect(service.refusalOf('dev-web', 'p1')).resolves.toEqual({
      reason: 'Team “Dev web” can’t be put together.',
      detail: expect.stringMatching(/dev-web\.team\.yaml/),
    });
  });

  it('names the agent a team misses', async () => {
    await based('dev-web', 'p1', {}, 'Dev web');
    await rm(store.agents.pathOf('reviewer'));

    expect((await service.refusalOf('dev', 'p1'))?.reason).toMatch(
      /“Dev”.*'reviewer'/,
    );
  });

  it('writes a file under the home folder with ~', async () => {
    await based('dev-web', 'p1', {}, 'Dev web');
    await writeFile(store.locate('dev').path, 'name: [');
    vi.stubEnv('HOME', dir);
    try {
      const refusal = await service.refusalOf('dev-web', 'p1');

      expect(refusal?.detail).toMatch(/^~\/dev-web\.team\.yaml\n/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('refuses a based team whose own changes make it invalid', async () => {
    await based('dev-web', 'p1', {}, 'Dev web');
    await writeFile(
      store.locate('dev-web').path,
      [
        'name: Dev web',
        'project: p1',
        'basedOn: dev',
        'changes:',
        '  instructionBlocks:',
        '    - { id: b, title: One, text: x, audience: everyone }',
        '    - { id: b, title: Two, text: y, audience: everyone }',
        '',
      ].join('\n'),
    );

    await expect(
      service.effectiveBySlug('dev-web', 'p1'),
    ).rejects.toMatchObject({
      errorCode: 'TEAM_OVERLAY_INVALID',
      message: 'Team “Dev web” can’t be put together.',
    });
  });

  // The file of a based team that no longer loads is left out of the library,
  // so naming its base must refuse rather than run the shared team without it.
  it('refuses the base’s name too while the project’s based file does not load', async () => {
    await based('dev-web', 'p1', note('Ours.'), 'Dev web');
    projects.get('p1')!.teamSlug = 'dev-web';
    await writeFile(
      store.locate('dev-web').path,
      'name: Dev web\nproject: p1\nbasedOn: dev\nchanges:\n  members:\n    lead:\n      settings:\n        effort: 123\n',
    );

    const ran = await service.effectiveBySlug('dev', 'p1').then(
      (effective) => effective.team.members[0]!.instructions,
      () => 'refused',
    );
    expect(ran).toBe('refused');
  });

  const unopenable = async (path: string): Promise<void> => {
    await rm(path);
    await mkdir(path);
  };

  const restarted = (): TeamOverlayService => {
    store = new TeamStoreService({ teamsDir: dir });
    return new TeamOverlayService(
      store,
      { getById: async (id: string) => projects.get(id) ?? null } as never,
      { fork } as never,
      events,
    );
  };

  it('refuses the base’s name while the project’s own team file cannot be opened, whoever works there by default', async () => {
    await based('dev-web', 'p1', note('Ours.'), 'Dev web');
    projects.get('p1')!.teamSlug = 'ops';
    await store.files();
    await unopenable(store.locate('dev-web').path);

    for (const here of [service, restarted()]) {
      await expect(here.effectiveBySlug('dev', 'p1')).rejects.toThrow(
        'Dev web',
      );
      expect((await here.effectiveBySlug('ops', 'p1')).team.name).toBe('Ops');
      expect((await here.effectiveBySlug('dev', 'p2')).overlay).toBeNull();
    }
  });

  it('lists a file that never said what it is, opened or not, and lets every other team work', async () => {
    await mkdir(store.locate('strange').path);
    await writeFile(store.locate('torn').path, '{{ not yaml');

    expect((await service.effectiveBySlug('dev', 'p1')).team.name).toBe('Dev');
    expect((await store.listUnreadable()).map(({ slug }) => slug)).toEqual(
      expect.arrayContaining(['torn']),
    );
    for (const slug of ['strange', 'torn']) {
      await expect(service.effectiveBySlug(slug, 'p1')).rejects.toThrow();
    }
  });

  it('refuses a team and a base edited by hand into another project', async () => {
    await based('dev-web', 'p1', note('Ours.'), 'Dev web');
    const path = store.locate('dev').path;
    const source = await readFile(path, 'utf8');
    await writeFile(path, `${source}project: p2\n`);

    await expect(
      service.effectiveBySlug('dev-web', 'p1'),
    ).rejects.toMatchObject({ errorCode: 'BASE_ELSEWHERE' });
    await writeFile(path, source);
    const lead = store.agents.pathOf('lead');
    await writeFile(lead, `${await readFile(lead, 'utf8')}project: p2\n`);
    await expect(service.effectiveBySlug('dev', 'p3')).rejects.toMatchObject({
      errorCode: 'TEAM_AGENT_ELSEWHERE',
    });
    expect((await store.listUnreadable()).map(({ slug }) => slug)).toContain(
      'dev',
    );
  });

  it('notes a team’s settings against the CLI its base will run once the write lands', async () => {
    const { team } = await store.get('dev');
    const next: Team = {
      ...team,
      members: team.members.map((one) =>
        one.id === 'lead' ? { ...one, agent: 'codex' } : one,
      ),
    };
    const model = (name: string): TeamChanges => ({
      members: { lead: { settings: { model: name } } },
    });
    const writtenFor = async (child: string) =>
      (await store.get(child)).changes!.members!.lead!.forAgent;
    const nothing = () => Promise.resolve();

    const made = await service.writeWithTeam(
      'dev',
      'p1',
      model('gpt-6'),
      null,
      next,
      nothing,
    );
    expect(await writtenFor(made.overlay.child)).toBe('codex');
    await service.writeWithTeam(
      'dev',
      'p1',
      model('gpt-6-mini'),
      made.overlay.hash,
      next,
      nothing,
    );
    expect(await writtenFor(made.overlay.child)).toBe('codex');
  });

  it('shows on the card the team the approval makes, settings of another CLI woken by the change included', async () => {
    const lead = (autoCompactPercent: number): TeamChanges => ({
      members: {
        lead: { settings: { model: 'opus', autoCompactPercent } },
      },
    });
    await based('dev-web', 'p1', lead(75), 'Dev web');
    projects.get('p1')!.teamSlug = 'dev-web';
    const { team, ...saved } = await store.get('dev');
    const onCodex: Team = {
      ...team,
      members: team.members.map((one) =>
        one.id === 'lead' ? { ...one, agent: 'codex' } : one,
      ),
    };
    await store.save('dev', onCodex, saved.hash);
    expect(
      (await service.effectiveBySlug('dev', 'p1')).team.members[0]!.model,
    ).toBeUndefined();

    const readFrom = (await store.get('dev-web')).changes!.members!.lead!;
    const prepared = await service.prepareChange('dev', onCodex, 'p1', {
      members: { lead: { ...readFrom, ...lead(90).members!.lead } },
    });
    if (!prepared.ok) {
      throw new Error(prepared.message);
    }
    expect(
      prepared.view!.diff.changedMembers[0]!.fields.map(({ field }) => field),
    ).toContain('model');
    await service.writeOverlay(
      'dev',
      'p1',
      prepared.overlay,
      prepared.current!.hash,
    );

    expect((await service.effectiveBySlug('dev', 'p1')).team).toEqual(
      prepared.effective,
    );
  });

  it('refuses a based team whose old differences were never read', async () => {
    await based('dev-web', 'p1');
    await writeFile(
      store.locate('dev-web').path,
      'name: Dev web\nproject: p1\nbasedOn: dev\nchanges: {}\nunread: it did not parse\n',
    );

    await expect(
      service.effectiveBySlug('dev-web', 'p1'),
    ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGES_UNREAD' });
    await expect(service.storedOverlay('dev', 'p1')).rejects.toMatchObject({
      errorCode: 'TEAM_OVERLAY_UNREADABLE',
    });
  });

  it('moves a deleted project’s teams and agents to the backups when the project event says so', async () => {
    service.onModuleInit();
    await based('dev-web', 'p3', note('kept'));
    await store.create(teamOf([member('own')], { name: 'Own' }), 'own', {
      projectId: 'p3',
    });

    events.publish({ projectId: 'p3' });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(await store.has('dev-web')).toBe(true);

    projects.delete('p3');
    events.publish({ projectId: 'p3' });
    await vi.waitFor(async () => {
      expect(await store.has('dev-web')).toBe(false);
      expect(await store.has('own')).toBe(false);
    });
    await vi.waitFor(async () => {
      await expect(store.agents.get('own')).rejects.toThrow();
    });
    expect(await store.has('dev')).toBe(true);
    const copies = await readdir(join(dir, '.backups'));
    const kept = await Promise.all(
      copies.map((name) => readFile(join(dir, '.backups', name), 'utf8')),
    );
    expect(kept.some((text) => text.includes('kept'))).toBe(true);
    expect(await readdir(join(`${dir}-agents`, '.backups'))).not.toEqual([]);
    service.onModuleDestroy();
  });

  it('sweeps at boot the teams of projects deleted while the daemon was down', async () => {
    await based('dev-web', 'p1');
    await based('dev-gone', 'gone');

    service.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect(await store.has('dev-gone')).toBe(false);
    });
    expect(await store.has('dev-web')).toBe(true);
    expect(await store.has('dev')).toBe(true);
  });

  it('checks a proposed change against the team and diffs it from the file', async () => {
    const { team } = await store.get('dev');
    await based('dev-web', 'p1', {
      members: { lead: { settings: { effort: 'low' } } },
    });
    projects.get('p1')!.teamSlug = 'dev-web';

    const ok = await service.prepareChange('dev', team, 'p1', {
      members: { lead: { settings: { effort: 'max' } } },
    });
    expect(ok).toMatchObject({
      ok: true,
      child: { slug: 'dev-web' },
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

  describe('with an agent of its own the shared team later has too, or whose id it takes', () => {
    const { id: _, ...agent } = member('helper');

    const sharedTeamGets = async (ref: {
      id: string;
      uses: string;
    }): Promise<void> => {
      const { document } = (await store.files()).teams.get('dev')!;
      if (document.kind !== 'own') {
        throw new Error('not a team of its own');
      }
      await store.saveDefinition('dev', {
        ...document.definition,
        members: [...document.definition.members, ref],
      });
    };
    const running = async (id: string): Promise<TeamMember> =>
      (await service.effectiveBySlug('dev', 'p1')).team.members.find(
        (one) => one.id === id,
      )!;

    for (const [what, runsAs] of [
      ['has taken the agent over under another id', 'writer'],
      ['gave its id to another agent', 'helper-2'],
    ] as const) {
      it(`keeps its settings for another app asleep when a card only adds a block and the shared team ${what}`, async () => {
        const helper = await store.agents.create({ agent });
        const other = await store.agents.create({ agent });
        await based('dev-web', 'p1', {
          add: [{ id: 'helper', uses: helper.id }],
          members: { helper: { settings: { model: 'opus' } } },
        });
        projects.get('p1')!.teamSlug = 'dev-web';
        await store.agents.save(helper.id, {
          agent: { ...agent, agent: 'codex' },
        });
        await sharedTeamGets(
          runsAs === 'writer'
            ? { id: 'writer', uses: helper.id }
            : { id: 'helper', uses: other.id },
        );
        expect(await running(runsAs)).toMatchObject({ agent: 'codex' });
        expect((await running(runsAs)).model).toBeUndefined();

        const { team } = await store.get('dev');
        const stored = (await service.storedOverlay('dev', 'p1'))!;
        const prepared = await service.prepareChange('dev', team, 'p1', {
          ...stored.overlay,
          instructionBlocks: [
            { id: 'repo', title: 'Repo', text: 'Test.', audience: 'everyone' },
          ],
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }
        await service.writeOverlay('dev', 'p1', prepared.overlay, stored.hash);

        expect((await running(runsAs)).model).toBeUndefined();
        expect((await service.effectiveBySlug('dev', 'p1')).team).toEqual(
          prepared.effective,
        );
      });
    }

    it('applies what the editor sets on the shared team’s agent, though another agent had the id and the same settings', async () => {
      const helper = await store.agents.create({ agent });
      const other = await store.agents.create({
        agent: { ...agent, agent: 'codex' },
      });
      const settings = { autoCompactPercent: 75 };
      await based('dev-web', 'p1', {
        add: [{ id: 'helper', uses: helper.id }],
        members: { helper: { settings } },
      });
      await sharedTeamGets({ id: 'helper', uses: other.id });

      const { changes } = await store.get('dev-web');
      await store.saveChanges('dev-web', {
        ...changes,
        members: { ...changes!.members, helper: { settings } },
      });

      expect(await running('helper')).toMatchObject({
        agent: 'codex',
        ...settings,
      });
      expect(await running('helper-2')).toMatchObject({
        agent: 'claude',
        ...settings,
      });
    });
  });

  it('shows on the card the very file the approval writes, a new one and a changed one alike', async () => {
    await store.create(teamOf([member('other')]), 'dev-geniro');
    const { team } = await store.get('dev');
    const prepared = async (
      changes: TeamChanges,
    ): Promise<{ diffText: string; baseHash: string | null }> => {
      const change = await service.prepareChange('dev', team, 'p1', changes);
      if (!change.ok) {
        throw new Error(change.message);
      }
      return {
        diffText: change.diffText,
        baseHash: change.current?.hash ?? null,
      };
    };

    const first = await prepared(note('Run the tests.'));
    expect(first).toMatchObject({
      baseHash: null,
      diffText: expect.stringContaining('+++ b/dev-geniro-2.team.yaml'),
    });
    const made = await service.writeOverlay(
      'dev',
      'p1',
      note('Run the tests.'),
      null,
    );
    expect(made.child).toBe('dev-geniro-2');
    const path = store.locate(made.child).path;
    expect(applyPatch('', first.diffText)).toBe(await readFile(path, 'utf8'));

    await writeFile(path, `# ours\n${await readFile(path, 'utf8')}`);
    const before = await readFile(path, 'utf8');
    const changed: TeamChanges = {
      members: { lead: { settings: { effort: 'low' } } },
    };
    const second = await prepared(changed);
    await service.writeOverlay('dev', 'p1', changed, second.baseHash);
    expect(applyPatch(before, second.diffText)).toBe(
      await readFile(path, 'utf8'),
    );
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

  it('keeps what is off on one profile through a read, a proposal and its write', async () => {
    const off = [
      {
        agent: 'claude' as const,
        configDir: '/profiles/work',
        mcpDisabled: ['github'],
      },
    ];
    const { team } = await store.get('dev');
    const kept = await service.writeOverlay(
      'dev',
      'p1',
      { members: { lead: { mcpByAccount: off } } },
      null,
    );
    const before = (await service.storedOverlay('dev', 'p1'))!.overlay;
    const read = redactOverlaySource(changesText(before))!;
    expect(read).not.toContain('/profiles/work');

    const proposed = await service.prepareChange(
      'dev',
      team,
      'p1',
      TeamChangesSchema.parse(parse(read)),
      {
        resolveProfiles: (overlay, recorded) =>
          knownCliProfiles().resolveOverlay(overlay, team, recorded),
      },
    );
    if (!proposed.ok) {
      throw new Error(proposed.message);
    }
    await service.writeOverlay('dev', 'p1', proposed.overlay, kept.hash);

    expect((await service.storedOverlay('dev', 'p1'))!.overlay).toEqual(before);
  });

  it('writes the differences and then the team, putting them back when the team write fails', async () => {
    const before = await service.writeOverlay('dev', 'p1', note('old'), null);
    const { team } = await store.get('dev');
    const fail = () => Promise.reject(new Error('team write failed'));

    await expect(
      service.writeWithTeam('dev', 'p1', note('new'), before.hash, team, fail),
    ).rejects.toThrow('team write failed');
    expect((await service.storedOverlay('dev', 'p1'))!.hash).toBe(before.hash);

    const restoreFails = vi
      .spyOn(store, 'putBack')
      .mockRejectedValueOnce(new Error('disk gone'));
    await expect(
      service.writeWithTeam(
        'dev',
        'p1',
        note('newer'),
        before.hash,
        team,
        fail,
      ),
    ).rejects.toThrow('team write failed');
    restoreFails.mockRestore();

    const meanwhile = (await service.storedOverlay('dev', 'p1'))!;
    await expect(
      service.writeWithTeam(
        'dev',
        'p1',
        note('mine'),
        meanwhile.hash,
        team,
        async () => {
          const written = (await service.storedOverlay('dev', 'p1'))!;
          await service.writeOverlay(
            'dev',
            'p1',
            note('typed meanwhile'),
            written.hash,
          );
          throw new Error('team write failed');
        },
      ),
    ).rejects.toThrow('team write failed');
    expect(await leadInstructions('dev', 'p1')).toBe(
      'Plan it.\n\ntyped meanwhile',
    );

    const written = await service.writeWithTeam(
      'dev',
      'p1',
      note('new'),
      (await service.storedOverlay('dev', 'p1'))!.hash,
      team,
      () => Promise.resolve('team-saved'),
    );
    expect(written.team).toBe('team-saved');
    expect((await service.storedOverlay('dev', 'p1'))!.hash).toBe(
      written.overlay.hash,
    );
  });

  it('takes back a first based team and its place as the worker when the team write fails', async () => {
    const { team } = await store.get('dev');

    await expect(
      service.writeWithTeam('dev', 'p1', note('new'), null, team, () =>
        Promise.reject(new Error('team write failed')),
      ),
    ).rejects.toThrow('team write failed');

    expect(projects.get('p1')!.teamSlug).toBe('dev');
    expect(await store.basedOn('dev')).toEqual([]);
  });

  describe('a saved agent working alone', () => {
    beforeEach(async () => {
      await store.agents.create({
        agent: {
          name: 'Rosa',
          agent: 'claude',
          approval: 'ask',
          configDir: '/accounts/personal',
        },
      });
    });

    it('is a team of one, with the project’s own agent in its base’s place and the chat’s settings on top', async () => {
      await store.agents.create({
        basedOn: 'rosa',
        name: 'Rosa web',
        projectId: 'p1',
      });

      const here = await service.agentAlone('rosa', 'p1', { effort: 'low' });
      const elsewhere = await service.agentAlone('rosa', 'p2');

      expect(here.agentId).toBe('rosa-web');
      expect(here.team.members).toMatchObject([
        { id: 'rosa-web', effort: 'low', configDir: '/accounts/personal' },
      ]);
      expect(here.team.triggers).toEqual([
        { kind: 'first-message', member: 'rosa-web' },
      ]);
      expect(elsewhere.agentId).toBe('rosa');
    });

    it('refuses the base’s name while the project’s own agent file cannot be opened', async () => {
      const own = await store.agents.create({
        basedOn: 'rosa',
        name: 'Rosa web',
        projectId: 'p1',
      });
      await store.files();
      await rm(store.agents.pathOf(own.id));
      await mkdir(store.agents.pathOf(own.id));

      for (const here of [service, restarted()]) {
        await expect(here.agentAlone('rosa', 'p1')).rejects.toThrow(own.id);
        expect((await here.agentAlone('rosa', 'p2')).agentId).toBe('rosa');
      }
    });

    it('refuses the base’s name while the project’s own agent file does not load', async () => {
      const own = await store.agents.create({
        basedOn: 'rosa',
        name: 'Rosa web',
        projectId: 'p1',
      });
      await store.agents.save(own.id, {
        changes: { settings: { configDir: '/accounts/work' } },
      });
      await writeFile(
        store.agents.pathOf(own.id),
        'name: Rosa web\nproject: p1\nbasedOn: rosa\nchanges:\n  settings:\n    effort: 123\n',
      );

      const ran = await service.agentAlone('rosa', 'p1').then(
        (alone) => alone.team.members[0]!.configDir,
        () => 'refused',
      );
      expect(ran).toBe('refused');
    });

    it('refuses an agent of another project, two stand-ins and a missing one', async () => {
      await store.agents.create({
        agent: { name: 'Local', agent: 'claude', approval: 'ask' },
        projectId: 'p2',
      });
      await store.agents.create({
        basedOn: 'rosa',
        name: 'Rosa web',
        projectId: 'p1',
      });
      await store.agents.create({
        basedOn: 'rosa',
        name: 'Rosa api',
        projectId: 'p1',
      });

      await expect(service.agentAlone('local', 'p1')).rejects.toMatchObject({
        errorCode: 'AGENT_NOT_HERE',
      });
      await expect(service.agentAlone('rosa', 'p1')).rejects.toMatchObject({
        errorCode: 'AGENT_SEVERAL_HERE',
      });
      await expect(service.agentAlone('nobody', 'p1')).rejects.toMatchObject({
        errorCode: 'AGENT_NOT_FOUND',
      });
      expect(await service.agentRefusalOf('rosa', 'p1')).toMatchObject({
        reason: expect.stringContaining('Rosa api and Rosa web'),
      });
      expect(await service.agentRefusalOf('rosa', 'p2')).toBeNull();
    });
  });

  describe('cliProfilesForProject', () => {
    it('lists the project’s own profile, then the team’s members and backups as they run there, each once', async () => {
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
      await service.writeOverlay(
        'cli',
        'p4',
        { members: { lead: { settings: { configDir: '/cfg/own' } } } },
        null,
      );

      expect(await service.cliProfilesForProject('p4')).toEqual({
        folder: '/work/cli',
        profiles: [
          { agentKind: 'claude', dir: '/cfg/project' },
          { agentKind: 'claude', dir: '/cfg/own' },
          { agentKind: 'codex', dir: null },
          { agentKind: 'claude', dir: '/cfg/pool' },
          { agentKind: 'claude', dir: null },
        ],
      });
    });

    it('lists the profile of a project worked by a saved agent', async () => {
      await store.agents.create({
        agent: {
          name: 'Rosa',
          agent: 'codex',
          approval: 'ask',
          configDir: '/cfg/rosa',
        },
      });
      projects.set('p5', {
        id: 'p5',
        name: 'Alone',
        teamSlug: null,
        agentId: 'rosa',
        folder: '/work/alone',
        agentKind: null,
      });

      expect((await service.cliProfilesForProject('p5')).profiles).toEqual([
        { agentKind: 'codex', dir: '/cfg/rosa' },
      ]);
    });

    it('adds none for a team that cannot be read, and refuses an unknown project', async () => {
      projects.set('p6', {
        id: 'p6',
        name: 'Gone',
        teamSlug: 'no-such-team',
        folder: '/work/gone',
        agentKind: null,
      });

      expect(await service.cliProfilesForProject('p6')).toEqual({
        folder: '/work/gone',
        profiles: [],
      });
      await expect(service.cliProfilesForProject('nope')).rejects.toThrow(
        /No project/,
      );
    });
  });
});
