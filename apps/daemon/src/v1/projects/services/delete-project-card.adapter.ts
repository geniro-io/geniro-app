import { BaseException } from '@packages/common';

import {
  HOST_DELETE_PROJECT_TOOL,
  type HostResourceOutcome,
  type ResourceCardInput,
} from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import type {
  ResourceCardAdapter,
  ResourceCardPrepared,
} from '../../agents/services/resource-card.service';
import type { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import type { TaskDao } from '../../tasks/dao/task.dao';
import type { DeleteProjectArgs } from '../projects.types';
import type { ProjectsService } from './projects.service';

function plural(count: number, noun: string): string {
  return count === 1 ? '1 ' + noun : count + ' ' + noun + 's';
}

function reasonOf(error: BaseException): string {
  return error.code === 'PROJECT_NOT_FOUND'
    ? 'the project is already gone'
    : error.message;
}

/**
 * `delete_project` — the card that names what a project's removal takes with it
 * and what it keeps, and the write that is `ProjectsService.remove` (`global`:
 * its knowledge moves to Global). A project already gone is refused with no card.
 */
export class DeleteProjectCardAdapter implements ResourceCardAdapter<DeleteProjectArgs> {
  readonly toolName = HOST_DELETE_PROJECT_TOOL;

  constructor(
    private readonly projects: ProjectsService,
    private readonly taskDao: TaskDao,
    private readonly labels: LabelInstructionDao,
    private readonly runs: RunDao,
  ) {}

  async prepare(args: DeleteProjectArgs): Promise<ResourceCardPrepared> {
    try {
      return await this.cardOf(args.projectId);
    } catch (error) {
      if (error instanceof BaseException) {
        return { ok: false, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  async write(plan: Record<string, unknown>): Promise<HostResourceOutcome> {
    const projectId = String(plan.projectId);
    try {
      const removed = await this.projects.remove(projectId, 'global');
      return {
        status: 'saved',
        id: projectId,
        note:
          'Deleted project ' +
          String(plan.name) +
          ', with ' +
          plural(removed.tasksRemoved, 'board card') +
          '.',
      };
    } catch (error) {
      if (error instanceof BaseException) {
        return { status: 'not-saved', reason: reasonOf(error) };
      }
      throw error;
    }
  }

  private async cardOf(projectId: string): Promise<ResourceCardPrepared> {
    const project = await this.projects.get(projectId);
    const cards = await this.taskDao.countInProject(projectId);
    const chats = await this.runs.countInProject(projectId);
    const instructions = (await this.labels.listForScope(projectId)).filter(
      (instruction) => instruction.projectId === projectId,
    ).length;
    const input: ResourceCardInput = {
      resource: 'project',
      action: 'delete',
      name: project.name,
      summary: 'Delete project ' + project.name,
      primary: 'Delete project',
      consequences: [
        {
          kind: 'deleted',
          label: 'Board cards',
          detail: plural(cards, 'card'),
        },
        {
          kind: 'deleted',
          label: 'Label instructions',
          detail: plural(instructions, 'instruction'),
        },
        {
          kind: 'kept',
          label: plural(chats, 'chat'),
          detail: '— stay, no longer linked to the project',
        },
        {
          kind: 'kept',
          label: 'Folder',
          detail: project.folder + ' stays on disk, untouched',
          path: true,
        },
        { kind: 'kept', label: 'Knowledge', detail: 'moves to Global' },
      ],
    };
    return {
      ok: true,
      card: {
        toolName: HOST_DELETE_PROJECT_TOOL,
        plan: { projectId, name: project.name },
        input,
      },
    };
  }
}
