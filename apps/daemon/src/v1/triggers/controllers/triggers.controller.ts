import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  CreateTriggerDto,
  DueTriggerStartsDto,
  FinishedTriggerWorktreesDto,
  FinishedTriggerWorktreesQueryDto,
  StartTriggerRunDto,
  TriggerDto,
  TriggerRunStartedDto,
  TriggersDto,
  TriggerStartFailedDto,
  UpdateTriggerDto,
} from '../dto/triggers.dto';
import { TriggerChatsService } from '../services/trigger-chats.service';
import { TriggerPorts } from '../services/trigger-ports.registry';
import { TriggersService } from '../services/triggers.service';
import type { DueTriggerStart, TriggerWire } from '../triggers.types';

/** Which messages from outside start work. Set up on the Mac alone; the chats they start are ordinary ones. */
@Controller('v1/triggers')
@ApiTags('triggers')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class TriggersController {
  constructor(
    private readonly triggers: TriggersService,
    private readonly chats: TriggerChatsService,
    private readonly ports: TriggerPorts,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listTriggers' })
  @ZodResponse({ status: 200, type: TriggersDto })
  async list(): Promise<{ triggers: TriggerWire[] }> {
    return { triggers: await this.triggers.list() };
  }

  @Post()
  @ApiOperation({ operationId: 'createTrigger' })
  @ZodResponse({ status: 201, type: TriggerDto })
  create(@Body() dto: CreateTriggerDto): Promise<TriggerWire> {
    return this.triggers.create(dto);
  }

  /** The chats waiting for main to cut a worktree and start them. */
  @Post('due')
  @HttpCode(200)
  @ApiOperation({ operationId: 'dueTriggerStarts' })
  @ZodResponse({ status: 200, type: DueTriggerStartsDto })
  async due(): Promise<{ starts: DueTriggerStart[]; listening: boolean }> {
    return {
      starts: await this.chats.due(),
      listening: this.ports.listening,
    };
  }

  /** Which starts' worktrees may be collected. */
  @Post('worktrees/finished')
  @HttpCode(200)
  @ApiOperation({ operationId: 'finishedTriggerWorktrees' })
  @ZodResponse({ status: 200, type: FinishedTriggerWorktreesDto })
  async finishedWorktrees(
    @Body() dto: FinishedTriggerWorktreesQueryDto,
  ): Promise<{ finished: string[] }> {
    return { finished: await this.chats.finishedStarts(dto.startIds) };
  }

  @Post('starts/:startId/runs')
  @ApiOperation({ operationId: 'startTriggerRun' })
  @ZodResponse({ status: 201, type: TriggerRunStartedDto })
  start(
    @Param('startId') startId: string,
    @Body() dto: StartTriggerRunDto,
  ): Promise<{ runId: string }> {
    return this.chats.start(startId, dto);
  }

  @Post('starts/:startId/failed')
  @HttpCode(204)
  @ApiOperation({ operationId: 'reportTriggerStartFailed' })
  failed(
    @Param('startId') startId: string,
    @Body() dto: TriggerStartFailedDto,
  ): Promise<void> {
    return this.chats.startFailed(startId, dto.reason);
  }

  @Patch(':triggerId')
  @ApiOperation({ operationId: 'updateTrigger' })
  @ZodResponse({ status: 200, type: TriggerDto })
  update(
    @Param('triggerId') triggerId: string,
    @Body() dto: UpdateTriggerDto,
  ): Promise<TriggerWire> {
    return this.triggers.update(triggerId, dto);
  }

  @Delete(':triggerId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteTrigger' })
  remove(@Param('triggerId') triggerId: string): Promise<void> {
    return this.triggers.remove(triggerId);
  }
}
