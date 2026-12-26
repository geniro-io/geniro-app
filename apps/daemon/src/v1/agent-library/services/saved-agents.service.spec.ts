import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SavedAgent } from '../agent-library.types';
import { AgentLibraryStore } from './agent-library-store.service';
import { LibraryPlacesService } from './library-places.service';
import { SavedAgentsService } from './saved-agents.service';

const ROSA: SavedAgent = {
  name: 'Rosa',
  role: 'Finds answers',
  agent: 'claude',
  approval: 'ask',
};

describe('SavedAgentsService', () => {
  let dir: string;
  let places: LibraryPlacesService;
  let project: { id: string; agentId: string | null };
  let service: SavedAgentsService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-saved-agents-'));
    places = new LibraryPlacesService();
    project = { id: 'p1', agentId: 'rosa' };
    service = new SavedAgentsService(
      new AgentLibraryStore({ agentsDir: dir }),
      places,
      {
        getById: (id: string) =>
          Promise.resolve(id === project.id ? project : null),
      } as never,
      { publish: vi.fn() } as never,
      { fork: () => ({ flush: () => Promise.resolve() }) } as never,
    );
    service.onModuleInit();
    await service.create({ agent: ROSA });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const usedByAProject = (projectId: string) => {
    places.addSource(async ({ id }) =>
      id === 'rosa'
        ? [{ kind: 'project', id: projectId, name: 'Web', projectId }]
        : [],
    );
  };

  it('lets the box that says others may call it be turned on and off', async () => {
    await service.save('rosa', { callable: true });
    expect((await service.get('rosa')).callable).toBe(true);

    await service.save('rosa', { callable: false });
    expect((await service.get('rosa')).callable).toBe(false);
  });

  it('gives a project’s first agent based on its own the place its own had', async () => {
    const own = await service.create({
      basedOn: 'rosa',
      name: 'Rosa · web',
      projectId: 'p1',
    });

    expect(project.agentId).toBe(own.id);
  });

  it('keeps an agent something still uses, naming where', async () => {
    usedByAProject('p1');

    await expect(service.remove('rosa')).rejects.toMatchObject({
      errorCode: 'LIBRARY_IN_USE',
    });
    await expect(service.get('rosa')).resolves.toBeDefined();
  });

  it('keeps an agent another project uses out of one project', async () => {
    usedByAProject('p2');

    await expect(
      service.save('rosa', { projectId: 'p1' }),
    ).rejects.toMatchObject({ errorCode: 'LIBRARY_IN_USE' });
    expect((await service.get('rosa')).projectId).toBeNull();
  });

  it('deletes an agent nothing uses', async () => {
    await expect(service.remove('rosa')).resolves.toEqual({ deleted: true });
    await expect(service.get('rosa')).rejects.toMatchObject({
      errorCode: 'AGENT_NOT_FOUND',
    });
  });
});
