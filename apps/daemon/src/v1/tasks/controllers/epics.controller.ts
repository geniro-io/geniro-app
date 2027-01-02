import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  ApproveEpicPlanDto,
  DeclineEpicPlanDto,
  DueEpicChecksDto,
  DueEpicChecksQueryDto,
  EpicDto,
  EpicOfThreadDto,
  EpicOfThreadQueryDto,
  StartEpicRunDto,
} from '../dto/epic.dto';
import { TaskDto } from '../dto/task.dto';
import type { EpicOfThread, EpicWire } from '../epics.types';
import { EpicsService } from '../services/epics.service';
import type { TaskWire } from '../tasks.types';

@Controller('v1/epics')
@ApiTags('epics')
@ApiBearerAuth()
export class EpicsController {
  constructor(private readonly epics: EpicsService) {}

  @Get('due-checks')
  @ApiOperation({ operationId: 'listDueEpicChecks' })
  @ZodResponse({ status: 200, type: DueEpicChecksDto })
  async dueChecks(
    @Query() query: DueEpicChecksQueryDto,
  ): Promise<{ epicIds: string[] }> {
    return { epicIds: await this.epics.dueChecks(query.projectId) };
  }

  @Get('of-thread')
  @ApiOperation({ operationId: 'readEpicOfThread' })
  @ZodResponse({ status: 200, type: EpicOfThreadDto })
  async ofThread(
    @Query() query: EpicOfThreadQueryDto,
  ): Promise<{ epic: EpicOfThread | null }> {
    return { epic: await this.epics.ofThread(query.runId, query.flagSeq) };
  }

  @Get(':epicId')
  @ApiOperation({ operationId: 'readEpic' })
  @ZodResponse({ status: 200, type: EpicDto })
  read(@Param('epicId') epicId: string): Promise<EpicWire> {
    return this.epics.read(epicId);
  }

  @Post(':epicId/plans/:revision/approve')
  @ApiOperation({ operationId: 'approveEpicPlan' })
  @ZodResponse({ status: 200, type: EpicDto })
  approve(
    @Param('epicId') epicId: string,
    @Param('revision', ParseIntPipe) revision: number,
    @Body() dto: ApproveEpicPlanDto,
  ): Promise<EpicWire> {
    return this.epics.approve(epicId, revision, dto.start);
  }

  @Post(':epicId/plans/:revision/decline')
  @ApiOperation({ operationId: 'declineEpicPlan' })
  @ZodResponse({ status: 200, type: EpicDto })
  decline(
    @Param('epicId') epicId: string,
    @Param('revision', ParseIntPipe) revision: number,
    @Body() dto: DeclineEpicPlanDto,
  ): Promise<EpicWire> {
    return this.epics.decline(epicId, revision, dto.answer || null);
  }

  /** Desktop only, as a card's start is: a paired device presses through Electron main, which cuts the check's worktree. */
  @Post(':epicId/runs')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'startEpicRun' })
  @ZodResponse({ status: 201, type: TaskDto })
  startRun(
    @Param('epicId') epicId: string,
    @Body() dto: StartEpicRunDto,
  ): Promise<TaskWire> {
    return this.epics.startRun(epicId, dto);
  }
}
