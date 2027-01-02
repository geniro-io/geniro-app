import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type { KnowledgeReferenceSource } from '../../knowledge/knowledge.types';
import { mentionsHandle } from '../../knowledge/utils/knowledge-audience';
import { ProjectDao } from '../../projects/dao/project.dao';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { LabelInstruction } from '../entity/label-instruction.entity';
import type { Task } from '../entity/task.entity';
import {
  type InstructionKind,
  type LabelInstructionWire,
  TaskTypeSchema,
} from '../tasks.types';
import type { TaskInstructionParts } from '../utils/label-instructions-prompt';
import { parseLabels } from '../utils/task-labels';

/**
 * Instructions a task's LABELS attach automatically — pick a label from a
 * list or create one, and every task carrying it picks up whatever is
 * attached to it (`TaskRunsService.start` reads `forTask`, and
 * `composeTaskInstructions` joins the result into the run).
 */
@Injectable()
export class LabelInstructionsService {
  private epicBrief: (task: Task) => Promise<string | null> = () =>
    Promise.resolve(null);

  constructor(
    private readonly em: EntityManager,
    private readonly dao: LabelInstructionDao,
    private readonly projectDao: ProjectDao,
  ) {}

  /**
   * With a project: that board's own rows plus every GLOBAL one. Without:
   * every row on the machine — the task board's unscoped caller (the
   * all-projects view, and label suggestions), which has no one board to
   * scope to.
   *
   * Global first, then by label — the wider rule read before the board's own
   * override of it.
   */
  async list(projectId?: string): Promise<LabelInstructionWire[]> {
    const em = this.em.fork();
    if (projectId !== undefined) {
      await this.requireProject(projectId, em);
    }
    const rows = await this.dao.listForScope(projectId ?? null, em);
    return [...rows].sort(compareForList).map(toWire);
  }

  async get(id: string): Promise<LabelInstructionWire> {
    return toWire(await this.require(id, this.em.fork()));
  }

  /** The checks {@link create} and {@link update} make, asked before a card is raised. */
  async assertSavable(input: {
    id: string | null;
    kind: InstructionKind;
    label: string;
    projectId: string | null;
  }): Promise<void> {
    const em = this.em.fork();
    if (input.id !== null) {
      await this.require(input.id, em);
    }
    if (input.projectId !== null) {
      await this.requireProject(input.projectId, em);
    }
    await this.refuseDuplicate(
      input.projectId,
      input.kind,
      input.label,
      input.id,
      em,
    );
  }

  async create(input: {
    kind?: InstructionKind;
    label: string;
    projectId?: string | null;
    instructions: string;
  }): Promise<LabelInstructionWire> {
    const em = this.em.fork();
    const projectId = input.projectId ?? null;
    if (projectId !== null) {
      await this.requireProject(projectId, em);
    }
    const kind = input.kind ?? 'label';
    await this.refuseDuplicate(projectId, kind, input.label, null, em);
    const created = await this.dao.create(
      { projectId, kind, label: input.label, instructions: input.instructions },
      em,
    );
    return toWire(created);
  }

  /**
   * Change a row's label, project scope or text. An explicit `projectId: null`
   * moves it to global; an omitted key leaves that field alone.
   */
  async update(
    id: string,
    patch: {
      label?: string;
      projectId?: string | null;
      instructions?: string;
    },
  ): Promise<LabelInstructionWire> {
    const em = this.em.fork();
    const row = await this.require(id, em);
    const nextProjectId =
      patch.projectId === undefined ? row.projectId : patch.projectId;
    const nextLabel = patch.label ?? row.label;
    if (row.kind === 'type' && !TaskTypeSchema.safeParse(nextLabel).success) {
      throw new BadRequestException(
        'LABEL_INSTRUCTION_NOT_A_TYPE',
        `"${nextLabel}" is not a task type`,
      );
    }
    if (nextProjectId !== null) {
      await this.requireProject(nextProjectId, em);
    }
    if (patch.label !== undefined || patch.projectId !== undefined) {
      await this.refuseDuplicate(nextProjectId, row.kind, nextLabel, id, em);
    }
    if (patch.label !== undefined) {
      row.label = patch.label;
    }
    if (patch.projectId !== undefined) {
      row.projectId = patch.projectId;
    }
    if (patch.instructions !== undefined) {
      row.instructions = patch.instructions;
    }
    await em.flush();
    return toWire(row);
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const em = this.em.fork();
    await this.require(id, em);
    await this.dao.deleteById(id, em);
    return { deleted: true };
  }

  /** Install the reader of what a task of an epic is told about the whole; `EpicsService` owns it and depends on this service. */
  useEpicBrief(read: (task: Task) => Promise<string | null>): void {
    this.epicBrief = read;
  }

  /** What an agent on this card is handed: its type's texts, then each label's in the card's order, every project's before this one's. */
  async forTask(task: Task): Promise<TaskInstructionParts> {
    return {
      type: task.type,
      rows: await this.rowsFor(task),
      epicBrief: await this.epicBrief(task),
    };
  }

  async rowsFor(
    task: Pick<Task, 'projectId' | 'type' | 'labels'>,
  ): Promise<LabelInstructionWire[]> {
    const labels = parseLabels(task.labels);
    const names = labels.map((label) => label.toLowerCase());
    const placeOf = (row: LabelInstruction): number =>
      row.kind === 'type' ? -1 : names.indexOf(row.label.toLowerCase());
    const rows = await this.dao.listForScope(task.projectId, this.em.fork());
    return rows
      .filter((row) =>
        row.kind === 'type' ? row.label === task.type : placeOf(row) !== -1,
      )
      .sort((a, b) => placeOf(a) - placeOf(b) || scopeRank(a) - scopeRank(b))
      .map(toWire);
  }

  /** The instructions of any board naming one of the knowledge `handles`, each with the runs that read it. */
  async knowledgeReferences(
    handles: readonly string[],
    em: EntityManager,
  ): Promise<KnowledgeReferenceSource[]> {
    const rows = await this.dao.listForScope(null, em);
    return rows.flatMap((row) =>
      handles
        .filter((handle) => mentionsHandle(row.instructions, handle))
        .map((handle) => ({
          kind: row.kind === 'type' ? 'task_type' : 'label',
          label:
            row.kind === 'type' && row.label === 'epic'
              ? 'initiative'
              : row.label,
          id: row.id,
          audience:
            row.projectId === null
              ? null
              : { projectId: row.projectId, teamSlug: null },
          handle,
        })),
    );
  }

  private async refuseDuplicate(
    projectId: string | null,
    kind: InstructionKind,
    label: string,
    exceptId: string | null,
    em: EntityManager,
  ): Promise<void> {
    const existing = await this.dao.findByScopeAndLabel(
      projectId,
      kind,
      label,
      em,
    );
    if (existing && existing.id !== exceptId) {
      throw new ConflictException(
        'LABEL_INSTRUCTION_EXISTS',
        `an instruction for ${kind} "${label}" already exists in that scope as id ${existing.id}; pass that id to change it`,
      );
    }
  }

  private async require(
    id: string,
    em: EntityManager,
  ): Promise<LabelInstruction> {
    const row = await this.dao.getById(id, em);
    if (!row) {
      throw new NotFoundException(
        'LABEL_INSTRUCTION_NOT_FOUND',
        `no label instruction with id ${id}`,
      );
    }
    return row;
  }

  private async requireProject(
    projectId: string,
    em: EntityManager,
  ): Promise<void> {
    const project = await this.projectDao.getById(projectId, em);
    if (!project) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${projectId}`,
      );
    }
  }
}

function scopeRank(row: LabelInstruction): number {
  return row.projectId === null ? 0 : 1;
}

function compareForList(a: LabelInstruction, b: LabelInstruction): number {
  const scope = scopeRank(a) - scopeRank(b);
  return scope !== 0 ? scope : a.label.localeCompare(b.label);
}

function toWire(row: LabelInstruction): LabelInstructionWire {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind,
    label: row.label,
    instructions: row.instructions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
