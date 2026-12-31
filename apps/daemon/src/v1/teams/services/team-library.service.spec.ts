import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LibraryPlacesService } from '../../agent-library/services/library-places.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { member, teamOf } from '../__tests__/team-builders';
import type { TeamChangeLogService } from './team-change-log.service';
import { TeamLibraryService } from './team-library.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

describe('TeamLibraryService', () => {
  let dir: string;
  let store: TeamStoreService;
  let places: LibraryPlacesService;
  let workers: { id: string; name: string; teamSlug: string | null }[];
  let service: TeamLibraryService;
  let slug: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-team-library-'));
    store = new TeamStoreService({ teamsDir: dir });
    places = new LibraryPlacesService();
    workers = [];
    const projects = {
      listAll: () =>
        Promise.resolve(workers.map((one) => ({ ...one, agentId: null }))),
      getById: () => Promise.resolve(null),
    } as unknown as ProjectDao;
    const em = { fork: () => ({}) } as never;
    service = new TeamLibraryService(
      store,
      new TeamOverlayService(store, projects, em),
      places,
      projects,
      em,
      {} as TeamChangeLogService,
    );
    service.onModuleInit();
    ({ slug } = await store.create(teamOf([member('lead')])));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const worksIn = (id: string) =>
    workers.push({ id, name: `Project ${id}`, teamSlug: slug });

  it('keeps a team a project works with from being deleted, naming the project', async () => {
    worksIn('p1');

    await expect(service.refuseDeleteInUse(slug)).rejects.toMatchObject({
      errorCode: 'LIBRARY_IN_USE',
      message: expect.stringContaining('Project p1'),
    });
  });

  it('lets a team nothing names be deleted', async () => {
    await expect(service.refuseDeleteInUse(slug)).resolves.toBeUndefined();
  });

  it('names a team among the places of each agent it uses', async () => {
    const agentId = (await store.get(slug)).uses.lead!;

    expect(await places.of({ kind: 'agent', id: agentId })).toMatchObject([
      { kind: 'team', id: slug },
    ]);
  });

  it('says which of an agent’s teams keep connections of their own for it', async () => {
    const wire = await store.get(slug);
    const agentId = wire.uses.lead!;
    const [followed] = await places.of({ kind: 'agent', id: agentId });
    expect(followed!.ownConnectionsIn).toBeUndefined();

    const own = await store.createOf({
      name: 'Shop',
      lead: 'a',
      members: [{ id: 'a', uses: agentId, changes: { mcpDisabled: [] } }],
      instructionBlocks: [],
    });
    expect(
      (await places.of({ kind: 'agent', id: agentId })).find(
        ({ id }) => id === own.slug,
      )?.ownConnectionsIn,
    ).toEqual([{ id: own.slug, name: 'Shop' }]);
  });

  it('names a project’s team that keeps connections of its own for a member of the team it is based on, and no team twice', async () => {
    const agentId = (await store.get(slug)).uses.lead!;
    const based = await service.createBased(slug, {
      name: 'Web Team',
      projectId: null,
    });
    const placesNow = () => places.of({ kind: 'agent', id: agentId });
    expect((await placesNow())[0]!.ownConnectionsIn).toBeUndefined();

    await service.saveChanges(based.slug, {
      members: { lead: { mcpByAccount: [] } },
    });

    expect(await placesNow()).toMatchObject([
      {
        id: slug,
        ownConnectionsIn: [{ id: based.slug, name: 'Web Team' }],
      },
    ]);
  });

  it('moves a team into the one project that uses it, and no other project’s', async () => {
    worksIn('p2');

    await expect(
      service.place(slug, { projectId: 'p1' }),
    ).rejects.toMatchObject({ errorCode: 'LIBRARY_IN_USE' });
    await service.place(slug, { projectId: 'p2' });

    expect((await store.get(slug)).projectId).toBe('p2');
  });
});
