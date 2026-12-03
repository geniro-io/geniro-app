import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../../agents/dao/run.dao';
import { LocalImageService } from '../../agents/services/local-image.service';
import type * as LocalMediaRoots from '../../agents/utils/local-media-roots';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { TaskDao } from '../dao/task.dao';
import type { Task } from '../entity/task.entity';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskImageService } from './task-image.service';

// Every fixture lives under the system temp dir, which copying onto a card
// allows; dropped here so a picture outside the card's folders stays outside.
vi.mock('../../agents/utils/local-media-roots', async (importOriginal) => ({
  ...(await importOriginal<typeof LocalMediaRoots>()),
  localMediaRoots: (runFolder: string | null) =>
    runFolder === null ? [] : [runFolder],
}));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

type Card = Pick<
  Task,
  'id' | 'projectId' | 'runId' | 'folder' | 'worktreePath'
>;

let root: string;
let card: Card;
let projectFolder: string;
let runFolder: string;
let service: TaskImageService;

function folder(name: string): string {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return path;
}

function picture(dir: string): string {
  const path = join(dir, 'shot.png');
  writeFileSync(path, PNG);
  return path;
}

const refusalOf = async (path: string): Promise<unknown> =>
  service.read(card.id, path).then(
    () => null,
    (error: unknown) => error,
  );

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'geniro-task-image-'));
  projectFolder = folder('project');
  runFolder = folder('run');
  card = {
    id: 'task-1',
    projectId: 'project-1',
    runId: 'run-1',
    folder: folder('card'),
    worktreePath: folder('worktree'),
  };
  const taskDao = {
    getById: (id: string) => Promise.resolve(id === card.id ? card : null),
  } as unknown as TaskDao;
  const projectDao = {
    getById: () => Promise.resolve({ folder: projectFolder }),
  } as unknown as ProjectDao;
  const runDao = {
    getById: (id: string) =>
      Promise.resolve(id === card.runId ? { cwd: runFolder } : null),
  } as unknown as RunDao;
  service = new TaskImageService(
    { fork: () => ({}) } as unknown as EntityManager,
    taskDao,
    projectDao,
    runDao,
    new TaskAttachmentService(folder('task-attachments')),
    new LocalImageService(runDao),
  );
});

describe('TaskImageService', () => {
  it("serves a copy stored under the card's own folder", async () => {
    const copy = picture(folder('task-attachments/task-1/upload'));

    await expect(service.read(card.id, copy)).resolves.toMatchObject({
      path: copy,
      mediaType: 'image/png',
      data: PNG.toString('base64'),
    });
  });

  it('serves a picture from the folders a file may be copied onto the card from', async () => {
    for (const dir of [
      runFolder,
      projectFolder,
      card.folder as string,
      card.worktreePath as string,
    ]) {
      await expect(service.read(card.id, picture(dir))).resolves.toMatchObject({
        mediaType: 'image/png',
      });
    }
  });

  it("refuses a picture outside them, another card's copies included", async () => {
    expect(await refusalOf(picture(folder('elsewhere')))).toMatchObject({
      errorCode: 'IMAGE_OUTSIDE_ALLOWED_FOLDERS',
    });
    expect(
      await refusalOf(picture(folder('task-attachments/task-2'))),
    ).toMatchObject({ errorCode: 'IMAGE_OUTSIDE_ALLOWED_FOLDERS' });
  });

  it('counts no run folder for a card that has no run', async () => {
    card = { ...card, runId: null };

    expect(await refusalOf(picture(runFolder))).toMatchObject({
      errorCode: 'IMAGE_OUTSIDE_ALLOWED_FOLDERS',
    });
  });

  it('is a 404 for a card that does not exist', async () => {
    await expect(
      service.read('task-gone', picture(projectFolder)),
    ).rejects.toMatchObject({ errorCode: 'TASK_NOT_FOUND' });
  });
});
