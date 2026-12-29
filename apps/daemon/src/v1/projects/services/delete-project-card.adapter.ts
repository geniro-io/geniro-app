import { BaseException } from '@packages/common';

import {
  HOST_DELETE_PROJECT_TOOL,
  type HostResourceOutcome,
  type ResourceCardConsequence,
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

function orList(items: readonly string[]): string {
  return items.length < 2
    ? items.join('')
    : items.slice(0, -1).join(', ') + ' or ' + items.at(-1);
}

/**
 * What deleting a project takes and keeps, in the prototype's words. A kind of
 * thing the project has none of is not listed as lost: one quiet line names them.
 */
export function deleteProjectConsequences(counts: {
  cards: number;
  instructions: number;
  chats: number;
  /** The project's own chats, which go with it. */
  ownChats: number;
  folder: string;
}): ResourceCardConsequence[] {
  const consequences: ResourceCardConsequence[] = [];
  const none: string[] = [];
  if (counts.cards > 0) {
    consequences.push({
      kind: 'deleted',
      label: plural(counts.cards, 'card') + ' on its board',
    });
  } else {
    none.push('board cards');
  }
  if (counts.instructions > 0) {
    consequences.push({
      kind: 'deleted',
      label: 'Label instructions of this project (' + counts.instructions + ')',
    });
  } else {
    none.push('label instructions');
  }
  if (counts.ownChats > 0) {
    consequences.push({
      kind: 'deleted',
      label: plural(counts.ownChats, 'Edit by chatting chat'),
    });
  }
  if (counts.chats > 0) {
    consequences.push({
      kind: 'kept',
      label: plural(counts.chats, 'chat'),
      detail: '— stay, no longer linked to the project',
    });
  } else {
    none.push('chats');
  }
  consequences.push(
    {
      kind: 'kept',
      label: 'Folder',
      detail: counts.folder + ' on disk — not touched',
      path: true,
    },
    { kind: 'kept', label: 'Knowledge and memory', detail: 'move to Global' },
  );
  if (none.length > 0) {
    consequences.push({ kind: 'none', label: 'No ' + orList(none) });
  }
  return consequences;
}

function reasonOf(error: BaseException): string {
  return error.code === 'PROJECT_NOT_FOUND'
    ? 'the project is already gone'
    : error.message;
}

/**
 * `delete_project` — the card that names what a project's removal takes with it
 * and what it keeps, and the write that is `ProjectsService.remove` (`global`:
 * its knowledge and memory move to Global). A project already gone is refused with no card.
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
      const removed = await this.projects.remove(projectId, 'global', 'global');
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
    const chats = await this.runs.countKeptWithoutProject(projectId);
    const ownChats = await this.runs.countEditingProject(projectId);
    const instructions = (await this.labels.listForScope(projectId)).filter(
      (instruction) => instruction.projectId === projectId,
    ).length;
    const input: ResourceCardInput = {
      resource: 'project',
      action: 'delete',
      name: project.name,
      summary: 'Delete project ' + project.name,
      primary: 'Delete project',
      consequences: deleteProjectConsequences({
        cards,
        instructions,
        chats,
        ownChats,
        folder: project.folder,
      }),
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
