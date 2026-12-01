import type { EntityManager } from '@mikro-orm/sqlite';
import { ConflictException, NotFoundException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import type { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { TaskDao } from '../dao/task.dao';
import type { LabelInstructionWire } from '../tasks.types';
import type { LabelInstructionsService } from './label-instructions.service';
import {
  DeleteLabelInstructionsCard,
  SaveLabelInstructionsCard,
} from './label-instructions-card';

const ROW: LabelInstructionWire = {
  id: 'li-1',
  projectId: 'p-1',
  label: 'bug',
  instructions: 'Check the logs first.',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function fakes() {
  const labels = {
    get: vi.fn(async () => ROW),
    assertSavable: vi.fn(async () => undefined),
    create: vi.fn(async () => ({ ...ROW, id: 'li-2' })),
    update: vi.fn(async () => ROW),
    remove: vi.fn(async () => ({ deleted: true })),
  };
  const projects = { getById: vi.fn(async () => ({ name: 'Atlas' })) };
  const tasks = { listAll: vi.fn(async () => []) };
  const em = { fork: () => ({}) };
  const resources = { register: vi.fn() };
  return {
    labels,
    projects,
    tasks,
    resources,
    save: new SaveLabelInstructionsCard(
      em as unknown as EntityManager,
      labels as unknown as LabelInstructionsService,
      projects as unknown as ProjectDao,
      resources as unknown as ResourceCardService,
    ),
    remove: new DeleteLabelInstructionsCard(
      em as unknown as EntityManager,
      labels as unknown as LabelInstructionsService,
      tasks as unknown as TaskDao,
      resources as unknown as ResourceCardService,
    ),
  };
}

describe('SaveLabelInstructionsCard', () => {
  it('registers itself with the card service', () => {
    const { save, resources } = fakes();
    save.onModuleInit();
    expect(resources.register).toHaveBeenCalledWith(save);
  });

  it('refuses a label already set in that scope before any card', async () => {
    const f = fakes();
    f.labels.assertSavable.mockRejectedValueOnce(
      new ConflictException('LABEL_INSTRUCTION_EXISTS', 'already exists'),
    );
    const result = await f.save.prepare({ label: 'bug', instructions: 'x' });
    expect(result).toEqual({
      ok: false,
      code: 'LABEL_INSTRUCTION_EXISTS',
      message: 'already exists',
    });
  });

  it('refuses a change that changes nothing', async () => {
    const f = fakes();
    const result = await f.save.prepare({
      id: 'li-1',
      label: 'bug',
      projectId: 'p-1',
      instructions: 'Check the logs first.',
    });
    expect(result).toMatchObject({ ok: false, code: 'NOTHING_TO_SAVE' });
    expect(f.labels.assertSavable).not.toHaveBeenCalled();
  });

  it('refuses an unknown id before any card', async () => {
    const f = fakes();
    f.labels.get.mockRejectedValueOnce(
      new NotFoundException('LABEL_INSTRUCTION_NOT_FOUND', 'no such row'),
    );
    const result = await f.save.prepare({
      id: 'li-9',
      label: 'bug',
      instructions: 'x',
    });
    expect(result).toMatchObject({
      ok: false,
      code: 'LABEL_INSTRUCTION_NOT_FOUND',
    });
  });

  it('shows the whole instruction text on a create card and a change card, never cut', async () => {
    const f = fakes();
    const long = 'Answer in one short line and cite the failing file. '.repeat(
      12,
    );
    const created = await f.save.prepare({
      label: 'urgent',
      instructions: long,
    });
    const changed = await f.save.prepare({
      id: 'li-1',
      label: 'bug',
      projectId: 'p-1',
      instructions: long,
    });
    if (!created.ok || !changed.ok) {
      throw new Error('expected both cards');
    }
    expect(created.card.input.rows).toContainEqual({
      label: 'Instructions',
      value: long,
    });
    expect(changed.card.input.changes).toContainEqual(
      expect.objectContaining({
        label: 'Instructions',
        was: 'Check the logs first.',
        becomes: long,
      }),
    );
  });

  it('saves a change to the row the card showed', async () => {
    const f = fakes();
    const prepared = await f.save.prepare({
      id: 'li-1',
      label: 'bug',
      projectId: null,
      instructions: 'Check the logs and the queue.',
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    const outcome = await f.save.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(f.labels.update).toHaveBeenCalledWith('li-1', {
      label: 'bug',
      projectId: null,
      instructions: 'Check the logs and the queue.',
    });
    expect(outcome).toEqual({ status: 'saved', id: 'li-1' });
  });

  it('answers not-saved when the row moved after the card was shown', async () => {
    const f = fakes();
    const prepared = await f.save.prepare({
      id: 'li-1',
      label: 'bug',
      projectId: null,
      instructions: 'Check the logs and the queue.',
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    f.labels.get.mockResolvedValueOnce({
      ...ROW,
      instructions: 'Edited elsewhere.',
    });
    const outcome = await f.save.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(f.labels.update).not.toHaveBeenCalled();
  });

  it('creates through the service when no id is given', async () => {
    const f = fakes();
    const prepared = await f.save.prepare({
      label: 'deploy',
      projectId: 'p-1',
      instructions: 'Ask before a deploy.',
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    const outcome = await f.save.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(f.labels.create).toHaveBeenCalledWith({
      label: 'deploy',
      projectId: 'p-1',
      instructions: 'Ask before a deploy.',
    });
    expect(outcome).toEqual({ status: 'saved', id: 'li-2' });
  });
});

describe('DeleteLabelInstructionsCard', () => {
  it('answers not-saved, and removes nothing, when the row moved', async () => {
    const f = fakes();
    const prepared = await f.remove.prepare({ id: 'li-1' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    f.labels.get.mockResolvedValueOnce({ ...ROW, label: 'renamed' });
    const outcome = await f.remove.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(f.labels.remove).not.toHaveBeenCalled();
  });

  it('removes the row the card showed', async () => {
    const f = fakes();
    const prepared = await f.remove.prepare({ id: 'li-1' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    const outcome = await f.remove.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(f.labels.remove).toHaveBeenCalledWith('li-1');
    expect(outcome).toEqual({ status: 'saved', id: 'li-1' });
  });
});

describe('a new label instructions card', () => {
  it('is answered with Apply, the button that saves the instructions', async () => {
    const f = fakes();
    expect(
      await f.save.prepare({
        label: 'bug',
        projectId: null,
        instructions: 'Check the logs and the queue.',
      }),
    ).toMatchObject({ ok: true, card: { input: { primary: 'Apply' } } });
  });
});
