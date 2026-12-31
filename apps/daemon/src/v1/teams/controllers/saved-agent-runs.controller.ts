import { Body, Controller, Delete, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type { RunWire } from '../../agents/chat.types';
import { RunDto } from '../../agents/dto/chat.dto';
import { typedAtOf } from '../../agents/utils/typed-words';
import {
  JoinRunAgentDto,
  RunAgentsChangedDto,
  StartSavedAgentRunDto,
} from '../dto/saved-agent-runs.dto';
import { AgentCallsService } from '../services/agent-calls.service';
import { TeamExecutorService } from '../services/team-executor.service';

/** Chats with a saved agent, and the agents the user adds to a chat or takes out of it. */
@ApiTags('agent-library')
@ApiBearerAuth()
@Controller('v1')
export class SavedAgentRunsController {
  constructor(
    private readonly executor: TeamExecutorService,
    private readonly calls: AgentCallsService,
  ) {}

  @Post('agent-library/:id/runs')
  @ApiOperation({ operationId: 'startSavedAgentRun' })
  @ZodResponse({ status: 201, type: RunDto })
  start(
    @Param('id') id: string,
    @Body() dto: StartSavedAgentRunDto,
  ): Promise<RunWire> {
    return this.executor.startAgentRun(id, {
      ...dto,
      typedAt: typedAtOf(undefined),
    });
  }

  /** Add a saved agent to one chat; the team it was started from stays as it is. */
  @Post('teams/runs/:runId/agents')
  @ApiOperation({ operationId: 'addAgentToRun' })
  @ZodResponse({ status: 201, type: RunAgentsChangedDto })
  async join(
    @Param('runId') runId: string,
    @Body() dto: JoinRunAgentDto,
  ): Promise<{ changed: boolean }> {
    await this.calls.addByUser(runId, dto.agentId);
    return { changed: true };
  }

  /** Take back an agent the chat was about to start. */
  @Delete('chats/:runId/agent-starts/:launchId')
  @ApiOperation({ operationId: 'dropAgentStart' })
  @ZodResponse({ status: 200, type: RunAgentsChangedDto })
  async dropStart(
    @Param('runId') runId: string,
    @Param('launchId') launchId: string,
  ): Promise<{ changed: boolean }> {
    await this.calls.dontStart(runId, launchId);
    return { changed: true };
  }

  /** Take an agent that joined a chat out of it. */
  @Delete('teams/runs/:runId/agents/:memberId')
  @ApiOperation({ operationId: 'removeAgentFromRun' })
  @ZodResponse({ status: 200, type: RunAgentsChangedDto })
  async leave(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
  ): Promise<{ changed: boolean }> {
    await this.calls.removeByUser(runId, memberId);
    return { changed: true };
  }
}
