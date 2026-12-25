import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import { knowledgeDb } from '../../knowledge/__tests__/knowledge-db';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { Project } from '../../projects/entity/project.entity';
import type { RunPlace } from '../../projects/projects.types';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ProjectsService } from '../../projects/services/projects.service';
import { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import { make } from '../__tests__/memory-db';
import { MemoryDao } from '../dao/memory.dao';
import { MemoryProjectRemovalService } from './memory-project-removal.service';
import { MemoryTextIndexService } from './memory-text-index.service';

describe('MemoryProjectRemovalService', () => {
  let db: Awaited<ReturnType<typeof knowledgeDb>>;
  let projects: ProjectsService;

  beforeEach(async () => {
    db = await knowledgeDb();
    await new MemoryTextIndexService(new MemoryDao(db.orm.em.fork())).ensure();
    const em = db.orm.em.fork();
    em.persist(make(Project, { id: 'p1', name: 'Atlas', folder: '/atlas' }));
    em.persist(make(Project, { id: 'p2', name: 'Other', folder: '/other' }));
    await em.flush();
    projects = new ProjectsService(
      db.orm.em,
      new ProjectDao(db.orm.em),
      new TaskDao(db.orm.em),
      new LabelInstructionDao(db.orm.em),
      new RunDao(db.orm.em),
      new RunGroupDao(db.orm.em),
      new ProjectInstructionChangeDao(db.orm.em),
      new ProjectEventBus(),
      db.scope,
    );
    new MemoryProjectRemovalService(projects, db.memory).onModuleInit();
  });

  afterEach(async () => {
    await db.orm.close();
  });

  const save = async (title: string, projectId: string): Promise<string> => {
    const place: RunPlace = { projectId, teamSlug: null };
    const saved = await db.memory.save(
      { kind: 'user' },
      { title, body: `${title} body` },
      place,
    );
    if (saved.kind !== 'created') {
      throw new Error(`expected created, got ${JSON.stringify(saved)}`);
    }
    return saved.entry.id;
  };
  const filed = async (id: string) => {
    const entry = await db.memory.entryById(id);
    return [entry?.status, entry?.projectId];
  };

  it('files a removed project’s entries as global when no fate is named, forgetting none', async () => {
    const mine = await save('Release kiwi', 'p1');
    const other = await save('Billing mango', 'p2');

    await projects.remove('p1');

    expect(await filed(mine)).toEqual(['active', null]);
    expect(await filed(other)).toEqual(['active', 'p2']);
  });

  it('forgets them on the forget fate, each restorable where every run reads it', async () => {
    const mine = await save('Release kiwi', 'p1');
    const other = await save('Billing mango', 'p2');

    await projects.remove('p1', 'global', 'forget');

    expect(await filed(mine)).toEqual(['forgotten', null]);
    expect(await filed(other)).toEqual(['active', 'p2']);

    await db.memory.setStatus({ kind: 'user' }, mine, 'active');
    expect(await filed(mine)).toEqual(['active', null]);
  });
});
