import {
  mkdtemp,
  readdir,
  readFile,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import type { SavedAgent } from '../agent-library.types';
import { AgentLibraryStore } from './agent-library-store.service';

const ROSA: SavedAgent = {
  name: 'Rosa',
  role: 'Finds answers in primary sources',
  instructions: 'Start from the official documentation.',
  agent: 'claude',
  model: 'opus',
  contextWindow: '1m',
  approval: 'ask',
};

describe('AgentLibraryStore', () => {
  let dir: string;
  let store: AgentLibraryStore;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'agents-'));
    store = new AgentLibraryStore({ agentsDir: dir });
  });

  it('keeps one readable file per agent, its box unticked unless asked for', async () => {
    const rosa = await store.create({ agent: ROSA });
    expect(rosa).toMatchObject({
      id: 'rosa',
      callable: false,
      projectId: null,
      agent: ROSA,
    });
    expect(await readFile(join(dir, 'rosa.agent.yaml'), 'utf8')).toContain(
      'name: Rosa',
    );
    const second = await store.create({ agent: ROSA, callable: true });
    expect(second.id).toBe('rosa-2');
    expect(second.callable).toBe(true);
  });

  it('never gives an agent the id a chat’s own agent answers to', async () => {
    const made = await store.create({ agent: { ...ROSA, name: 'Agent' } });

    expect(made.id).not.toBe('agent');
    await expect(store.get(made.id)).resolves.toBeDefined();
  });

  it("follows its base's next edit and keeps its own account and added text", async () => {
    await store.create({ agent: ROSA, callable: true });
    const own = await store.create({
      basedOn: 'rosa',
      name: 'Rosa · acme-web',
      projectId: 'p1',
    });
    await store.save(own.id, {
      changes: {
        settings: { configDir: '/accounts/work' },
        extraInstructions: 'Our sources are listed in SOURCES.md.',
      },
      baseHash: own.hash,
    });
    await store.save('rosa', {
      agent: { ...ROSA, instructions: 'Quote the source.', effort: 'high' },
    });
    const now = await store.get(own.id);
    expect(now.agent).toEqual({
      ...ROSA,
      name: 'Rosa · acme-web',
      instructions:
        'Quote the source.\n\nOur sources are listed in SOURCES.md.',
      effort: 'high',
      configDir: '/accounts/work',
    });
    expect(now.callable).toBe(true);
    await store.save(own.id, { callable: false });
    await store.save('rosa', { callable: true });
    expect((await store.get(own.id)).callable).toBe(false);
  });

  it('does not lay a model written for one CLI over a base moved to another', async () => {
    await store.create({ agent: ROSA });
    const own = await store.create({ basedOn: 'rosa', name: 'Quick Rosa' });
    await store.save(own.id, {
      changes: { settings: { model: 'haiku', approval: 'auto' } },
    });
    await store.save('rosa', {
      agent: { name: 'Rosa', agent: 'codex', approval: 'ask' },
    });
    const now = await store.get(own.id);
    expect(now.settingsAsleep).toBe(true);
    expect(now.agent).toMatchObject({ agent: 'codex', approval: 'auto' });
    expect(now.agent.model).toBeUndefined();
  });

  it('refuses a second level, a base from another project and deleting a base', async () => {
    await store.create({ agent: ROSA, projectId: 'p1' });
    await expect(
      store.create({ basedOn: 'rosa', name: 'Everywhere' }),
    ).rejects.toMatchObject({ errorCode: 'BASE_ELSEWHERE' });
    const own = await store.create({
      basedOn: 'rosa',
      name: 'Here',
      projectId: 'p1',
    });
    await expect(
      store.create({ basedOn: own.id, name: 'Deeper', projectId: 'p1' }),
    ).rejects.toMatchObject({ errorCode: 'BASE_IS_BASED' });
    await expect(store.remove('rosa')).rejects.toMatchObject({
      errorCode: 'AGENT_HAS_BASED',
    });
    await expect(store.save('rosa', { projectId: 'p2' })).rejects.toMatchObject(
      { errorCode: 'BASED_ELSEWHERE' },
    );
  });

  it('stands in for its base in its own project only, and goes on doing so once independent', async () => {
    await store.create({ agent: ROSA });
    const own = await store.create({
      basedOn: 'rosa',
      name: 'Rosa · web',
      projectId: 'p1',
    });
    const ids = async (project: string | null) =>
      (await store.visibleIn(project)).map((agent) => agent.id);
    expect(await ids('p1')).toEqual([own.id]);
    expect(await ids('p2')).toEqual(['rosa']);
    expect(await store.lookUp('rosa', 'p1', null)).toEqual({
      kind: 'found',
      id: own.id,
    });
    const before = await store.get(own.id);
    const free = await store.makeIndependent(own.id);
    expect(free.agent).toEqual(before.agent);
    expect(free).toMatchObject({ basedOn: null, insteadOf: 'rosa' });
    expect(await ids('p1')).toEqual([own.id]);
    await store.save('rosa', { agent: { ...ROSA, model: 'haiku' } });
    expect((await store.get(own.id)).agent.model).toBe('opus');
  });

  it('refuses an agent whose base was moved to another project by hand', async () => {
    await store.create({ agent: ROSA });
    const own = await store.create({ basedOn: 'rosa', name: 'Rosa Docs' });
    const path = store.pathOf('rosa');
    await writeFile(path, `${await readFile(path, 'utf8')}project: p2\n`);

    await expect(store.get(own.id)).rejects.toMatchObject({
      errorCode: 'BASE_ELSEWHERE',
    });
    expect((await store.list()).unreadable.map(({ id }) => id)).toEqual([
      own.id,
    ]);
  });

  it('lists a link whose file is gone instead of forgetting the agent', async () => {
    const { id } = await store.create({ agent: ROSA });
    await unlink(store.pathOf(id));
    await symlink(join(dir, 'unmounted'), store.pathOf(id));

    expect((await store.list()).unreadable.map((entry) => entry.id)).toEqual([
      id,
    ]);
  });

  it('refuses the second of two saves read at the same version', async () => {
    const rosa = await store.create({ agent: ROSA });
    await store.save('rosa', { name: 'Rose', baseHash: rosa.hash });
    await expect(
      store.save('rosa', { name: 'Ruth', baseHash: rosa.hash }),
    ).rejects.toMatchObject({ errorCode: 'AGENT_CHANGED' });
    expect((await store.get('rosa')).agent.name).toBe('Rose');
  });

  it('names a file that does not read and keeps the others, and a deleted one in its backups', async () => {
    await store.create({ agent: ROSA });
    await writeFile(join(dir, 'broken.agent.yaml'), 'name: [');
    const { agents, unreadable } = await store.list();
    expect(agents.map((agent) => agent.id)).toEqual(['rosa']);
    expect(unreadable).toMatchObject([
      { id: 'broken', path: expect.stringMatching(/broken\.agent\.yaml$/) },
    ]);
    await store.remove('rosa');
    expect(await readdir(join(dir, '.backups'))).toHaveLength(1);
  });
});
