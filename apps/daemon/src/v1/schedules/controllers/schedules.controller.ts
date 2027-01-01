import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  CreateScheduleDto,
  DueScheduleFiresDto,
  FinishedScheduleWorktreesDto,
  FinishedScheduleWorktreesQueryDto,
  ListSchedulesQueryDto,
  ScheduleDto,
  ScheduleFireDto,
  ScheduleFireFailedDto,
  ScheduleFiresDto,
  ScheduleFiresQueryDto,
  ScheduleNotifiedDto,
  SchedulesDto,
  StartScheduleFireDto,
  UpdateScheduleDto,
} from '../dto/schedules.dto';
import type {
  DueScheduleFire,
  ScheduleFireWire,
  ScheduleWire,
} from '../schedules.types';
import { ScheduleFiresService } from '../services/schedule-fires.service';
import { SchedulesService } from '../services/schedules.service';

/**
 * Scheduled tasks. Everything a person does is open to a paired phone; the
 * four routes that claim, start and collect fires are Electron main's alone,
 * since only it cuts worktrees.
 */
@Controller('v1/schedules')
@ApiTags('schedules')
@ApiBearerAuth()
export class SchedulesController {
  constructor(
    private readonly schedules: SchedulesService,
    private readonly fires: ScheduleFiresService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listSchedules' })
  @ZodResponse({ status: 200, type: SchedulesDto })
  async list(
    @Query() query: ListSchedulesQueryDto,
  ): Promise<{ schedules: ScheduleWire[] }> {
    return { schedules: await this.schedules.list(query.projectId) };
  }

  @Post()
  @ApiOperation({ operationId: 'createSchedule' })
  @ZodResponse({ status: 201, type: ScheduleDto })
  create(@Body() dto: CreateScheduleDto): Promise<ScheduleWire> {
    return this.schedules.createOnce(dto);
  }

  /** Claim every fire that has come due — desktop only: Electron main starts them. */
  @Post('due')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'claimScheduleFires' })
  @ZodResponse({ status: 200, type: DueScheduleFiresDto })
  claimDue(): Promise<{ fires: DueScheduleFire[]; anyEnabled: boolean }> {
    return this.fires.claimDue();
  }

  /** Which fires' worktrees may be collected — desktop only: main owns them. */
  @Post('worktrees/finished')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'finishedScheduleWorktrees' })
  @ZodResponse({ status: 200, type: FinishedScheduleWorktreesDto })
  async finishedWorktrees(
    @Body() dto: FinishedScheduleWorktreesQueryDto,
  ): Promise<{ finished: string[] }> {
    return { finished: await this.fires.finishedWorktrees(dto.fireIds) };
  }

  /** Start a claimed fire in the worktree main cut — desktop only. */
  @Post('fires/:fireId/runs')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'startScheduleFire' })
  @ZodResponse({ status: 201, type: ScheduleFireDto })
  start(
    @Param('fireId') fireId: string,
    @Body() dto: StartScheduleFireDto,
  ): Promise<ScheduleFireWire> {
    return this.fires.start(fireId, dto);
  }

  /** Main could not cut a fire's worktree — desktop only. */
  @Post('fires/:fireId/failed')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'reportScheduleFireFailed' })
  failed(
    @Param('fireId') fireId: string,
    @Body() dto: ScheduleFireFailedDto,
  ): Promise<void> {
    return this.fires.failed(fireId, dto.reason);
  }

  @Get(':scheduleId')
  @ApiOperation({ operationId: 'readSchedule' })
  @ZodResponse({ status: 200, type: ScheduleDto })
  read(@Param('scheduleId') scheduleId: string): Promise<ScheduleWire> {
    return this.schedules.read(scheduleId);
  }

  @Patch(':scheduleId')
  @ApiOperation({ operationId: 'updateSchedule' })
  @ZodResponse({ status: 200, type: ScheduleDto })
  update(
    @Param('scheduleId') scheduleId: string,
    @Body() dto: UpdateScheduleDto,
  ): Promise<ScheduleWire> {
    return this.schedules.update(scheduleId, dto);
  }

  /** Delete a schedule; its chats, branches and history stay. */
  @Delete(':scheduleId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteSchedule' })
  remove(@Param('scheduleId') scheduleId: string): Promise<void> {
    return this.schedules.remove(scheduleId);
  }

  @Get(':scheduleId/fires')
  @ApiOperation({ operationId: 'listScheduleFires' })
  @ZodResponse({ status: 200, type: ScheduleFiresDto })
  fireHistory(
    @Param('scheduleId') scheduleId: string,
    @Query() query: ScheduleFiresQueryDto,
  ): Promise<{ fires: ScheduleFireWire[]; more: boolean }> {
    return this.fires.page(
      scheduleId,
      query.before === undefined ? null : new Date(query.before),
      query.limit,
    );
  }

  /** Start it now; 409 SCHEDULE_RUN_ACTIVE while its last run still works. */
  @Post(':scheduleId/run-now')
  @ApiOperation({ operationId: 'runScheduleNow' })
  @ZodResponse({ status: 201, type: ScheduleFireDto })
  runNow(@Param('scheduleId') scheduleId: string): Promise<ScheduleFireWire> {
    return this.fires.runNow(scheduleId);
  }

  @Post(':scheduleId/missed/dismiss')
  @HttpCode(200)
  @ApiOperation({ operationId: 'dismissMissedSchedule' })
  @ZodResponse({ status: 200, type: ScheduleDto })
  dismissMissed(
    @Param('scheduleId') scheduleId: string,
  ): Promise<ScheduleWire> {
    return this.schedules.dismissMissed(scheduleId);
  }

  /** Record that a missed or paused notification was posted, so it is posted once. */
  @Post(':scheduleId/notified')
  @HttpCode(200)
  @ApiOperation({ operationId: 'markScheduleNotified' })
  @ZodResponse({ status: 200, type: ScheduleDto })
  notified(
    @Param('scheduleId') scheduleId: string,
    @Body() dto: ScheduleNotifiedDto,
  ): Promise<ScheduleWire> {
    return this.schedules.markNotified(scheduleId, dto.kind);
  }
}
