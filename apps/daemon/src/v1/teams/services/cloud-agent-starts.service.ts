import { Injectable, type OnModuleInit } from '@nestjs/common';

import type { CloudSource, RunWire } from '../../agents/chat.types';
import { ChatService } from '../../agents/services/chat.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import {
  type StartAgentRunInput,
  TeamExecutorService,
} from './team-executor.service';
import { TeamOverlayService } from './team-overlay.service';

/**
 * Chats with a saved agent whose place is a vendor's cloud. Each is a plain
 * chat holding a copy of the agent, as the command center's manager is: nobody
 * can join it there, and it reaches none of Geniro's tools.
 */
@Injectable()
export class CloudAgentStartsService implements OnModuleInit {
  constructor(
    private readonly executor: TeamExecutorService,
    private readonly chats: ChatService,
    private readonly overlays: TeamOverlayService,
    private readonly scope: ProjectScopeService,
  ) {}

  onModuleInit(): void {
    this.executor.useCloudStarts((agentId, input) =>
      this.start(agentId, input),
    );
  }

  /** Null where the agent is to work on this Mac. */
  private async start(
    agentId: string,
    {
      settings,
      location,
      cloudSource,
      prompt,
      images,
      membersInAuto: _membersInAuto,
      ...input
    }: StartAgentRunInput & { cloudSource?: CloudSource | null },
  ): Promise<RunWire | null> {
    if (location === null) {
      return null;
    }
    const { projectId } = await this.scope.placeNewRun({
      taskId: input.taskId ?? null,
      cwd: input.cwd,
      projectId: input.projectId,
    });
    const alone = await this.overlays.agentAlone(agentId, projectId, settings);
    const place = location ?? alone.location;
    const [agent] = alone.team.members;
    if (place === null || agent === undefined) {
      return null;
    }
    const chat = await this.chats.startChat({
      ...input,
      location: place,
      cloudSource,
      agentKind: agent.agent,
      // The file's own model is one of the place its file names.
      model:
        place === alone.location ? agent.model : (settings?.model ?? undefined),
      effort: agent.effort,
      modelParameters: agent.modelParameters,
      configDir: agent.configDir,
      firstMessage: prompt,
      agent: {
        id: alone.agentId,
        copy: {
          name: agent.name,
          agent: agent.agent,
          instructions: agent.instructions,
          character: agent.character,
        },
      },
    });
    try {
      await this.chats.sendMessage(chat.id, prompt, images, {
        clientMessageId: chat.id,
      });
    } catch (error) {
      await this.chats.delete(chat.id);
      throw error;
    }
    return chat;
  }
}
