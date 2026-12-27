import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import type { Team, TeamMember } from '../teams.types';
import { TeamStoreService } from './team-store.service';

const member = (id: string, rest: Partial<TeamMember> = {}): TeamMember => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  role: `${id} role`,
  instructions: `${id} works.`,
  agent: 'claude',
  model: 'opus',
  approval: 'auto',
  ...rest,
});

const DEV: Team = {
  name: 'Dev Team',
  members: [
    member('ada'),
    member('linus', { effort: 'high' }),
    member('grace'),
  ],
  triggers: [{ kind: 'first-message', member: 'ada' }],
  instructionBlocks: [
    { id: 'rules', title: 'Rules', text: 'Be brief.', audience: 'everyone' },
    { id: 'checks', title: 'Checks', text: 'Run them.', audience: ['grace'] },
  ],
  stages: [
    {
      id: 'build',
      title: 'Build',
      goal: 'built',
      responsible: ['linus', 'grace'],
    },
  ],
};

describe('a team based on another', () => {
  let store: TeamStoreService;
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'teams-'));
    store = new TeamStoreService({ teamsDir: dir });
    await store.create(DEV, 'dev-team');
    await store.createBased(
      { name: 'Dev Team · web', basedOn: 'dev-team', projectId: 'p1' },
      'dev-web',
    );
  });

  const change = async (changes: Parameters<typeof store.saveChanges>[1]) =>
    store.saveChanges('dev-web', changes);

  it('is the base team until it differs, and its file holds no base text', async () => {
    const child = await store.get('dev-web');
    expect(child.team).toEqual({ ...DEV, name: 'Dev Team · web' });
    expect(
      await readFile(join(dir, 'dev-web.team.yaml'), 'utf8'),
    ).not.toContain('Be brief');
  });

  it('keeps its own model, account, text and roster while the rest follows the base', async () => {
    await change({
      members: {
        linus: {
          settings: { model: 'sonnet', configDir: '/work' },
          extraInstructions: 'Read RELEASES.md.',
        },
      },
      without: ['grace'],
      blockTexts: {
        checks: { title: 'Checks', text: 'Ours.', audience: ['linus'] },
      },
      instructionBlocks: [
        {
          id: 'b7',
          title: 'Release',
          text: 'Friday.',
          audience: ['ada', 'grace'],
        },
      ],
    });
    const base = await store.get('dev-team');
    await store.save(
      'dev-team',
      {
        ...base.team,
        maxActiveTurns: 2,
        members: base.team.members.map((entry) =>
          entry.id === 'linus'
            ? { ...entry, model: 'haiku', instructions: 'Linus tests first.' }
            : entry,
        ),
        instructionBlocks: base.team.instructionBlocks.map((block) => ({
          ...block,
          text: `${block.text} Always.`,
        })),
      },
      base.hash,
    );
    const { team } = await store.get('dev-web');
    expect(team.members.map((entry) => entry.id)).toEqual(['ada', 'linus']);
    expect(team.members[1]).toMatchObject({
      model: 'sonnet',
      configDir: '/work',
      effort: 'high',
      instructions: 'Linus tests first.\n\nRead RELEASES.md.',
    });
    expect(team.maxActiveTurns).toBe(2);
    expect(team.instructionBlocks).toEqual([
      {
        id: 'rules',
        title: 'Rules',
        text: 'Be brief. Always.',
        audience: 'everyone',
      },
      { id: 'checks', title: 'Checks', text: 'Ours.', audience: ['linus'] },
      {
        id: 'project:p1:b7',
        title: 'Release',
        text: 'Friday.',
        audience: ['ada'],
      },
    ]);
    expect(team.stages?.[0]?.responsible).toEqual(['linus']);
  });

  it('keeps its own version of a block the base drops, as a block of its own', async () => {
    await change({
      blockTexts: {
        checks: { title: 'Checks', text: 'Ours.', audience: ['grace'] },
      },
      blocksOff: ['rules'],
    });
    const base = await store.get('dev-team');
    await store.save('dev-team', { ...base.team, instructionBlocks: [] });
    expect((await store.get('dev-web')).team.instructionBlocks).toEqual([
      {
        id: 'project:p1:checks',
        title: 'Checks',
        text: 'Ours.',
        audience: ['grace'],
      },
    ]);
  });

  it('has an agent once when the base takes one it already had', async () => {
    const iris = await store.agents.create({
      agent: { name: 'Iris', agent: 'claude', approval: 'auto' },
    });
    await change({
      add: [{ id: 'iris', uses: iris.id }],
      members: { iris: { settings: { model: 'haiku' } } },
    });
    expect((await store.get('dev-web')).team.members).toHaveLength(4);
    const base = await store.get('dev-team');
    await store.saveDefinition('dev-team', {
      name: 'Dev Team',
      lead: 'ada',
      instructionBlocks: base.team.instructionBlocks,
      members: [
        ...Object.entries(base.uses).map(([id, uses]) => ({ id, uses })),
        { id: 'researcher', uses: iris.id },
      ],
    });
    const { team, changes } = await store.get('dev-web');
    expect(team.members.map((entry) => entry.id)).toEqual([
      'ada',
      'linus',
      'grace',
      'researcher',
    ]);
    expect(team.members[3]?.model).toBe('haiku');
    expect(changes).toMatchObject({
      add: [],
      members: { researcher: { settings: { model: 'haiku' } } },
    });
  });

  it('is saved only with somebody to take the first message, and takes its own lead', async () => {
    await change({ lead: 'grace', without: ['ada'] });
    expect((await store.get('dev-web')).team.triggers[0]?.member).toBe('grace');
    await expect(change({ without: ['ada'] })).rejects.toMatchObject({
      errorCode: 'TEAM_LEAD_MISSING',
    });
  });

  it('still opens once its base makes an agent it left out the lead, so its page can pick another', async () => {
    await change({ without: ['grace'] });
    const base = await store.get('dev-team');
    await store.save('dev-team', {
      ...base.team,
      triggers: [{ kind: 'first-message', member: 'grace' }],
    });
    const left = await store.get('dev-web');
    expect(left.team.triggers).toEqual([]);
    expect(await store.listUnreadable()).toEqual([]);
    await store.saveChanges(
      'dev-web',
      { ...left.changes, lead: 'linus' },
      left.hash,
    );
    expect((await store.get('dev-web')).team.triggers[0]?.member).toBe('linus');
  });

  it('goes back to the CLI’s own account and effort over a base that sets them', async () => {
    await change({
      members: { linus: { settings: { effort: null, configDir: null } } },
    });
    const base = await store.get('dev-team');
    await store.save('dev-team', {
      ...base.team,
      members: base.team.members.map((entry) => ({
        ...entry,
        configDir: '/work',
      })),
    });
    const { team } = await store.get('dev-web');
    expect(team.members[0]?.configDir).toBe('/work');
    expect(team.members[1]).not.toHaveProperty('configDir');
    expect(team.members[1]).not.toHaveProperty('effort');
  });

  it('refuses a base that is itself based, a shared team on a project’s, and deleting a base', async () => {
    await expect(
      store.createBased({
        name: 'Deeper',
        basedOn: 'dev-web',
        projectId: 'p1',
      }),
    ).rejects.toMatchObject({ errorCode: 'BASE_IS_BASED' });
    await store.create({ ...DEV, name: 'Local' }, 'local', { projectId: 'p2' });
    await expect(
      store.createBased({ name: 'Shared', basedOn: 'local', projectId: null }),
    ).rejects.toMatchObject({ errorCode: 'BASE_ELSEWHERE' });
    await expect(store.delete('dev-team')).rejects.toMatchObject({
      errorCode: 'TEAM_HAS_BASED',
    });
    await expect(
      store.place('dev-team', { projectId: 'p2' }),
    ).rejects.toMatchObject({ errorCode: 'BASED_ELSEWHERE' });
    await expect(store.save('dev-web', DEV)).rejects.toMatchObject({
      errorCode: 'TEAM_IS_BASED',
    });
  });

  it('runs the same once independent, stands in for its base, and follows it no more', async () => {
    await change({
      members: {
        linus: {
          settings: { agent: 'codex', model: 'gpt' },
          extraInstructions: 'Ours.',
          pool: [{ agent: 'claude', configDir: '/second' }],
        },
      },
      allMembers: { claude: { configDir: '/work' } },
      instructionBlocks: [
        { id: 'b7', title: 'R', text: 'T', audience: 'everyone' },
      ],
    });
    const before = await store.get('dev-web');
    const free = await store.makeIndependent('dev-web');
    expect(free.team).toEqual(before.team);
    expect(free).toMatchObject({ basedOn: null, insteadOf: 'dev-team' });
    const base = await store.get('dev-team');
    await store.save('dev-team', { ...base.team, instructionBlocks: [] });
    expect((await store.get('dev-web')).team.instructionBlocks).toEqual(
      before.team.instructionBlocks,
    );
    const standsIn = { kind: 'found', id: 'dev-web' };
    expect(await store.lookUp('dev-team', 'p1', null)).toEqual(standsIn);

    // As a restored version is written: the whole team at once.
    const whole = (await store.get('dev-web')).team;
    await store.save('dev-web', { ...whole, instructionBlocks: [] });
    expect(await store.lookUp('dev-team', 'p1', null)).toEqual(standsIn);
  });

  it('takes a change of several files back when the daemon stopped in the middle of it', async () => {
    const path = (id: string) => store.agents.pathOf(id);
    const texts = () =>
      Promise.all(['ada', 'grace'].map((id) => readFile(path(id), 'utf8')));
    const before = await texts();
    // The first of the two files is written, the second is not, and a third was edited by hand since.
    const linus = await readFile(path('linus'), 'utf8');
    await writeFile(
      join(store.agents.directory, '.writing.json'),
      JSON.stringify({
        note: null,
        files: [
          { path: path('ada'), before: before[0], wrote: 'name: Other\n' },
          { path: path('linus'), before: 'name: Old\n', wrote: 'name: New\n' },
          { path: path('grace'), before: before[1], wrote: 'name: Other\n' },
        ],
      }),
    );
    await writeFile(path('ada'), 'name: Other\n');

    const next = new TeamStoreService({ teamsDir: dir });

    expect((await next.get('dev-team')).team).toEqual(DEV);
    expect(await texts()).toEqual(before);
    expect(await readFile(path('linus'), 'utf8')).toBe(linus);
  });

  it('puts each part of a whole save back where it came from and refuses a stale one', async () => {
    const base = await store.get('dev-team');
    await store.saveDefinition('dev-team', {
      name: 'Dev Team',
      lead: 'ada',
      instructionBlocks: base.team.instructionBlocks,
      members: Object.entries(base.uses).map(([id, uses]) => ({
        id,
        uses,
        ...(id === 'grace'
          ? {
              changes: {
                settings: { model: 'sonnet' },
                extraInstructions: 'Here.',
              },
            }
          : {}),
      })),
    });
    const read = await store.get('dev-team');
    const next: Team = {
      ...read.team,
      members: read.team.members.map((entry) =>
        entry.id === 'grace'
          ? {
              ...entry,
              role: 'Reviews',
              model: 'haiku',
              instructions: 'New.\n\nHere.',
            }
          : entry,
      ),
    };
    const saved = await store.save('dev-team', next, read.hash);
    expect(saved.team).toEqual(next);
    const grace = await store.agents.get('grace');
    expect(grace.agent).toMatchObject({
      role: 'Reviews',
      model: 'opus',
      instructions: 'New.',
    });
    await store.agents.save('grace', { name: 'Gracie' });
    await expect(
      store.save('dev-team', next, saved.hash),
    ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGED' });
    await expect(
      store.save('dev-team', {
        ...next,
        members: next.members.map((entry) =>
          entry.id === 'grace' ? { ...entry, instructions: 'All new' } : entry,
        ),
      }),
    ).rejects.toMatchObject({ errorCode: 'TEAM_NOT_SPLIT' });
  });

  it('stays based when what it takes along from its base cannot be copied', async () => {
    const copied: string[] = [];

    await expect(
      store.makeIndependent('dev-web', (basedOn) => {
        copied.push(basedOn);
        return Promise.reject(new Error('disk full'));
      }),
    ).rejects.toThrow('disk full');

    expect(copied).toEqual(['dev-team']);
    expect((await store.get('dev-web')).basedOn).toBe('dev-team');
  });

  it('takes the next free name when the one asked for is taken', async () => {
    const made = await store.createBased(
      { name: 'Another', basedOn: 'dev-team', projectId: null },
      'dev-web',
    );

    expect(made.slug).not.toBe('dev-web');
    expect((await store.get('dev-web')).team.name).toBe('Dev Team · web');
  });

  it('never deletes a base while a team is being based on it', async () => {
    await store.create(DEV, 'free-base');

    const outcomes = await Promise.allSettled([
      store.createBased({
        name: 'Racing',
        basedOn: 'free-base',
        projectId: null,
      }),
      store.delete('free-base'),
    ]);

    expect(
      outcomes.filter(({ status }) => status === 'fulfilled'),
    ).toHaveLength(1);
    expect(await store.listUnreadable()).toEqual([]);
  });

  it('refuses only its own runs when its base cannot be read', async () => {
    await store.create({ ...DEV, name: 'Other' }, 'other');
    await writeFile(join(dir, 'dev-team.team.yaml'), 'name: [');
    await expect(store.get('dev-web')).rejects.toMatchObject({
      errorCode: 'TEAM_BASE_UNREADABLE',
    });
    expect((await store.list()).map((team) => team.slug)).toEqual(['other']);
    await rm(join(dir, 'dev-team.team.yaml'));
    expect((await store.listUnreadable()).map((team) => team.slug)).toEqual([
      'dev-web',
    ]);
  });
});
