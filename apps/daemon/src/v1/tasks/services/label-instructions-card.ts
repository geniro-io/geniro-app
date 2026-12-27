import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  HOST_DELETE_LABEL_INSTRUCTIONS_TOOL,
  HOST_SAVE_LABEL_INSTRUCTIONS_TOOL,
  type HostResourceOutcome,
  type ResourceCardChange,
  type ResourceCardInput,
} from '../../agents/chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import {
  clipCardText,
  notSavedOf,
  refusalOf,
  resourceRowHash,
} from '../../agents/utils/resource-card-values';
import { ProjectDao } from '../../projects/dao/project.dao';
import { TaskDao } from '../dao/task.dao';
import type { InstructionKind, LabelInstructionWire } from '../tasks.types';
import { parseLabels } from '../utils/task-labels';
import { LabelInstructionsService } from './label-instructions.service';

export interface SaveLabelInstructionsArgs {
  id?: string;
  kind: InstructionKind;
  label: string;
  projectId?: string | null;
  instructions: string;
}

export interface DeleteLabelInstructionsArgs {
  id: string;
}

interface LabelFields {
  kind: InstructionKind;
  label: string;
  projectId: string | null;
  instructions: string;
}

interface SaveLabelPlan extends LabelFields {
  id: string | null;
  hash: string | null;
}

interface DeleteLabelPlan {
  id: string;
  hash: string;
}

function fieldsOf(row: LabelInstructionWire): LabelFields {
  return {
    kind: row.kind,
    label: row.label,
    projectId: row.projectId,
    instructions: row.instructions,
  };
}

function hashOf(row: LabelInstructionWire): string {
  return resourceRowHash({ ...fieldsOf(row) });
}

function sameFields(a: LabelFields, b: LabelFields): boolean {
  return (
    a.kind === b.kind &&
    a.label === b.label &&
    a.projectId === b.projectId &&
    a.instructions === b.instructions
  );
}

/** The project's name, or the words a global row's scope reads as. */
async function scopeNameOf(
  projects: ProjectDao,
  em: EntityManager,
  projectId: string | null,
): Promise<string> {
  if (projectId === null) {
    return 'Every project';
  }
  return (await projects.getById(projectId, em))?.name ?? projectId;
}

/**
 * The card a `save_label_instructions` call raises, and its write: a create
 * or a change of one label's instructions in one scope.
 */
@Injectable()
export class SaveLabelInstructionsCard
  implements ResourceCardAdapter<SaveLabelInstructionsArgs>, OnModuleInit
{
  readonly toolName = HOST_SAVE_LABEL_INSTRUCTIONS_TOOL;

  constructor(
    private readonly em: EntityManager,
    private readonly labels: LabelInstructionsService,
    private readonly projects: ProjectDao,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: SaveLabelInstructionsArgs,
  ): Promise<ResourceCardPrepared> {
    const id = args.id ?? null;
    const next: LabelFields = {
      kind: args.kind,
      label: args.label,
      projectId: args.projectId ?? null,
      instructions: args.instructions,
    };
    try {
      const current = id === null ? null : await this.labels.get(id);
      if (current !== null && sameFields(fieldsOf(current), next)) {
        return {
          ok: false,
          code: 'NOTHING_TO_SAVE',
          message: 'nothing differs from the saved instructions for that label',
        };
      }
      await this.labels.assertSavable({ id, ...next });
      const scope = await scopeNameOf(
        this.projects,
        this.em.fork(),
        next.projectId,
      );
      const plan: SaveLabelPlan = {
        id,
        ...next,
        hash: current === null ? null : hashOf(current),
      };
      const input: ResourceCardInput =
        current === null
          ? this.createInput(next, scope)
          : await this.changeInput(fieldsOf(current), next);
      return {
        ok: true,
        card: { toolName: this.toolName, plan: { ...plan }, input },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const saved = plan as unknown as SaveLabelPlan;
    const fields = {
      kind: saved.kind,
      label: saved.label,
      projectId: saved.projectId,
      instructions: saved.instructions,
    };
    try {
      if (saved.id === null) {
        const created = await this.labels.create(fields);
        return { status: 'saved', id: created.id };
      }
      const current = await this.labels.get(saved.id);
      if (hashOf(current) !== saved.hash) {
        return {
          status: 'not-saved',
          reason: 'the instructions changed since the card was shown',
        };
      }
      const updated = await this.labels.update(saved.id, fields);
      return { status: 'saved', id: updated.id };
    } catch (error) {
      return notSavedOf(error);
    }
  }

  private createInput(next: LabelFields, scope: string): ResourceCardInput {
    return {
      resource: 'label_instructions',
      action: 'create',
      name: next.label,
      summary: `Create ${next.kind} instructions for ${next.label}`,
      primary: 'Apply',
      rows: [
        {
          label: next.kind === 'type' ? 'Type' : 'Label',
          value: next.label,
        },
        { label: 'Scope', value: scope },
        { label: 'Instructions', value: next.instructions },
      ],
    };
  }

  private async changeInput(
    was: LabelFields,
    next: LabelFields,
  ): Promise<ResourceCardInput> {
    const em = this.em.fork();
    const changes: ResourceCardChange[] = [];
    if (was.label !== next.label) {
      changes.push({
        label: 'Label',
        was: was.label,
        becomes: next.label,
        tag: 'changed',
      });
    }
    if (was.projectId !== next.projectId) {
      changes.push({
        label: 'Scope',
        was: await scopeNameOf(this.projects, em, was.projectId),
        becomes: await scopeNameOf(this.projects, em, next.projectId),
        tag: 'changed',
      });
    }
    if (was.instructions !== next.instructions) {
      changes.push({
        label: 'Instructions',
        was: was.instructions,
        becomes: next.instructions,
        tag: 'changed',
      });
    }
    return {
      resource: 'label_instructions',
      action: 'change',
      name: next.label,
      summary: `Save changes to ${next.kind} instructions for ${next.label}`,
      primary: 'Save changes',
      changes,
    };
  }
}

/** The card a `delete_label_instructions` call raises, and its write. */
@Injectable()
export class DeleteLabelInstructionsCard
  implements ResourceCardAdapter<DeleteLabelInstructionsArgs>, OnModuleInit
{
  readonly toolName = HOST_DELETE_LABEL_INSTRUCTIONS_TOOL;

  constructor(
    private readonly em: EntityManager,
    private readonly labels: LabelInstructionsService,
    private readonly tasks: TaskDao,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: DeleteLabelInstructionsArgs,
  ): Promise<ResourceCardPrepared> {
    try {
      const row = await this.labels.get(args.id);
      const cards = (await this.tasks.listAll(this.em.fork())).filter(
        (task) =>
          (row.kind === 'type'
            ? task.type === row.label
            : parseLabels(task.labels).includes(row.label)) &&
          (row.projectId === null || task.projectId === row.projectId),
      ).length;
      const plan: DeleteLabelPlan = { id: row.id, hash: hashOf(row) };
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: { ...plan },
          input: {
            resource: 'label_instructions',
            action: 'delete',
            name: row.label,
            summary: `Delete ${row.kind} instructions for ${row.label}`,
            primary: 'Delete instructions',
            consequences: [
              {
                kind: 'deleted',
                label: `Instructions for ${row.kind} ${row.label}`,
                detail: clipCardText(row.instructions),
              },
              {
                kind: 'kept',
                label:
                  row.kind === 'type'
                    ? 'Board cards of the type'
                    : 'Board cards carrying the label',
                detail: `${cards} ${cards === 1 ? `card keeps its ${row.kind}` : `cards keep their ${row.kind}`} and stop getting these instructions`,
              },
            ],
          },
        },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const doomed = plan as unknown as DeleteLabelPlan;
    try {
      if (hashOf(await this.labels.get(doomed.id)) !== doomed.hash) {
        return {
          status: 'not-saved',
          reason: 'the instructions changed since the card was shown',
        };
      }
      await this.labels.remove(doomed.id);
      return { status: 'saved', id: doomed.id };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}
