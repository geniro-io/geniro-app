import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type {
  ChangeChatsWire,
  RunWire,
  SystemChatLookupWire,
} from '../../agents/chat.types';
import {
  ChangeChatsDto,
  RunDto,
  SystemChatLookupDto,
} from '../../agents/dto/chat.dto';
import {
  ProjectChatsDiscardedDto,
  StartProjectChatDto,
} from '../dto/project-chat.dto';
import { ProjectChatService } from '../services/project-chat.service';

@Controller('v1/projects')
@ApiTags('projects')
@ApiBearerAuth()
export class ProjectChatController {
  constructor(private readonly chats: ProjectChatService) {}

  /**
   * The one of the project's own chats its page follows, archived ones
   * included — the one at work, else the last used — or `chat: null` while there is none. Never
   * creates one; `POST …/chats` does.
   */
  @Get(':projectId/chat')
  @ApiOperation({ operationId: 'getProjectChat' })
  @ZodResponse({ status: 200, type: SystemChatLookupDto })
  async find(
    @Param('projectId') projectId: string,
  ): Promise<SystemChatLookupWire> {
    return { chat: await this.chats.find(projectId) };
  }

  /** Every chat about the project, archived ones included, newest first. */
  @Get(':projectId/chats')
  @ApiOperation({ operationId: 'listProjectChats' })
  @ZodResponse({ status: 200, type: ChangeChatsDto })
  async list(@Param('projectId') projectId: string): Promise<ChangeChatsWire> {
    return { chats: await this.chats.list(projectId) };
  }

  /** A new chat about the project, whatever chats it already has; they stay. */
  @Post(':projectId/chats')
  @ApiOperation({ operationId: 'startProjectChat' })
  @ZodResponse({ status: 201, type: RunDto })
  start(
    @Param('projectId') projectId: string,
    @Body() dto: StartProjectChatDto,
  ): Promise<RunWire> {
    return this.chats.start(projectId, dto);
  }

  /** An earlier chat about the project, briefed on the project as it stands before the user comes back to it. */
  @Post(':projectId/chats/:runId/reopen')
  @ApiOperation({ operationId: 'reopenProjectChat' })
  @ZodResponse({ status: 201, type: RunDto })
  reopen(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ): Promise<RunWire> {
    return this.chats.reopen(projectId, runId);
  }

  /**
   * **Destructive and irreversible**: throw the project's conversation away so
   * the next open starts a fresh one. The project itself is untouched.
   */
  @Delete(':projectId/chat')
  @ApiOperation({ operationId: 'discardProjectChat' })
  @ZodResponse({ status: 200, type: ProjectChatsDiscardedDto })
  discard(@Param('projectId') projectId: string): Promise<{ deleted: number }> {
    return this.chats.discard(projectId);
  }
}
