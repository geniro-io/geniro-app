import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { ChangeChatSummary, RunWire } from '../../agents/chat.types';
import { ChatService } from '../../agents/services/chat.service';
import type { ProjectWire } from '../../projects/projects.types';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ProjectsService } from '../../projects/services/projects.service';
import type { StartProjectChatInput } from '../teams.types';
import {
  composeProjectChatInstructions,
  type ProjectChatTarget,
} from '../utils/project-chat-instructions';
import { changesText } from '../utils/team-overlay';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The conversation behind a project page's chat panel: the user asks in prose
 * for a change to the project — its instruction blocks, or what its default
 * team does in it (the overlay) — and the agent puts it on a card.
 *
 * An ORDINARY CHAT in the project's folder, like `TeamChatService`'s, marked
 * by `Run.editsProjectId` with no team slug. `ChatService` re-briefs it before
 * each turn and installs its standing to change the project
 * (`ProjectChatBroker`) from the source this service installs.
 */
@Injectable()
export class ProjectChatService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ProjectChatService.name);
  private subscription: { unsubscribe(): void } | null = null;

  constructor(
    private readonly chats: ChatService,
    private readonly projects: ProjectsService,
    private readonly store: TeamStoreService,
    private readonly overlays: TeamOverlayService,
    private readonly projectEvents: ProjectEventBus,
  ) {}

  onModuleInit(): void {
    this.chats.useProjectChat({
      brief: (projectId, cwd) => this.briefFor(projectId, cwd),
    });
    this.subscription = this.projectEvents
      .allChanges()
      .subscribe(({ projectId }) => {
        void this.discardIfProjectGone(projectId);
      });
  }

  /** A project deleted while the daemon was down leaves its chat behind — swept once per boot, off the ready path. */
  onApplicationBootstrap(): void {
    void this.sweepOrphans();
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** The project's own chat, archived ones included, or null — never creates one. */
  find(projectId: string): Promise<RunWire | null> {
    return this.chats.findProjectChat(projectId);
  }

  /** Every own chat of the project, newest first, archived ones included; 404 for a project that does not exist. */
  async list(projectId: string): Promise<ChangeChatSummary[]> {
    await this.projects.get(projectId);
    return this.chats.listProjectChats(projectId);
  }

  /**
   * A new chat about the project, started with the composer settings given —
   * the earlier ones stay as they are.
   */
  async start(
    projectId: string,
    input: StartProjectChatInput,
  ): Promise<RunWire> {
    return this.create(await this.projects.get(projectId), input);
  }

  /** **Destructive and irreversible**: throw the project's chat away so the next open starts afresh. */
  discard(projectId: string): Promise<{ deleted: number }> {
    return this.chats.deleteProjectChats(projectId);
  }

  /**
   * An earlier chat about the project, briefed on the project as it stands
   * before the user comes back to it. 404 for a chat about another project.
   */
  async reopen(projectId: string, runId: string): Promise<RunWire> {
    const project = await this.projects.get(projectId);
    const chat = await this.chats.findProjectChat(projectId, runId);
    if (chat === null) {
      throw new NotFoundException(
        'PROJECT_CHAT_NOT_FOUND',
        `no chat ${runId} about project ${projectId}`,
      );
    }
    await this.chats.refreshTeamInstructions(
      chat.id,
      await this.briefFor(projectId, chat.cwd ?? project.folder),
    );
    return chat;
  }

  private async create(
    project: ProjectWire,
    input: StartProjectChatInput,
  ): Promise<RunWire> {
    const projectId = project.id;
    return this.chats.createChat({
      ...input,
      approval: this.chats.offeredApproval(input.agentKind, input.approval),
      cwd: project.folder,
      title: `Project: ${project.name}`,
      projectId,
      editsProjectId: projectId,
      teamInstructions: await this.briefFor(projectId, project.folder),
    });
  }

  private async briefFor(projectId: string, cwd: string): Promise<string> {
    const project = await this.projects.get(projectId);
    return composeProjectChatInstructions({
      project: {
        id: project.id,
        name: project.name,
        folder: project.folder,
        description: project.description,
        blocks: project.instructionBlocks,
        revision: project.instructionsRevision,
      },
      target: await this.targetOf(project),
      inFolder: canonical(cwd) === canonical(project.folder),
    });
  }

  private async targetOf(project: ProjectWire): Promise<ProjectChatTarget> {
    const slug = project.teamSlug;
    if (slug !== null && slug !== '' && (await this.store.has(slug))) {
      const {
        slug: base,
        base: team,
        overlay,
      } = await this.overlays.effectiveBySlug(slug, project.id);
      return {
        kind: 'team',
        slug: base,
        team,
        own:
          overlay === null
            ? null
            : {
                name: overlay.name ?? base,
                overlayYaml: changesText(overlay.overlay),
              },
      };
    }
    if (project.agentId !== null) {
      const agent = await this.store.agents
        .get(project.agentId)
        .catch(() => null);
      if (agent !== null) {
        return { kind: 'saved-agent', id: agent.id, name: agent.agent.name };
      }
    }
    return { kind: 'nobody' };
  }

  private async discardIfProjectGone(projectId: string): Promise<void> {
    try {
      await this.projects.get(projectId);
      return;
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        this.logger.warn(
          `project ${projectId}'s chat kept: the project could not be read: ${messageOf(error)}`,
        );
        return;
      }
    }
    try {
      await this.discard(projectId);
    } catch (error) {
      this.logger.warn(
        `project ${projectId}'s chat could not be deleted with it: ${messageOf(error)}`,
      );
    }
  }

  private async sweepOrphans(): Promise<void> {
    try {
      for (const projectId of await this.chats.projectChatProjectIds()) {
        await this.discardIfProjectGone(projectId);
      }
    } catch (error) {
      this.logger.warn(`orphaned project chats not swept: ${messageOf(error)}`);
    }
  }
}
