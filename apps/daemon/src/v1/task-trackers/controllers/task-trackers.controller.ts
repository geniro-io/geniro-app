import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { TaskDto } from '../../tasks/dto/task.dto';
import type { TaskWire } from '../../tasks/tasks.types';
import {
  RefreshCardsRequestDto,
  RefreshedCardsDto,
  TakeIssuesRequestDto,
  TakenIssuesDto,
  TrackerConnectionsDto,
  TrackerConnectionsQueryDto,
  TrackerIssuesDto,
  TrackerIssuesRequestDto,
  UnlinkCardRequestDto,
} from '../dto/task-trackers.dto';
import { TaskTrackersService } from '../services/task-trackers.service';
import type {
  RefreshedCardsWire,
  TakenIssuesWire,
  TrackerConnectionsWire,
  TrackerIssuesWire,
} from '../task-trackers.types';

/**
 * Issues of Linear and Jira on the board. `issues`, `take` and `refresh` each
 * read the tracker once, for the press that sent them; none is desktop only,
 * since on a paired phone the same person presses.
 */
@Controller('v1/task-trackers')
@ApiTags('task-trackers')
@ApiBearerAuth()
export class TaskTrackersController {
  constructor(private readonly trackers: TaskTrackersService) {}

  /** The trackers a project's cards can come from. Reaches no server. */
  @Get('connections')
  @ApiOperation({ operationId: 'listTrackerConnections' })
  @ZodResponse({ status: 200, type: TrackerConnectionsDto })
  connections(
    @Query() query: TrackerConnectionsQueryDto,
  ): Promise<TrackerConnectionsWire> {
    return this.trackers.connections(query.projectId);
  }

  @Post('issues')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listTrackerIssues' })
  @ZodResponse({ status: 200, type: TrackerIssuesDto })
  issues(@Body() dto: TrackerIssuesRequestDto): Promise<TrackerIssuesWire> {
    return this.trackers.issues(dto);
  }

  @Post('take')
  @HttpCode(200)
  @ApiOperation({ operationId: 'takeTrackerIssues' })
  @ZodResponse({ status: 200, type: TakenIssuesDto })
  take(@Body() dto: TakeIssuesRequestDto): Promise<TakenIssuesWire> {
    return this.trackers.take(dto);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ operationId: 'refreshTrackerCards' })
  @ZodResponse({ status: 200, type: RefreshedCardsDto })
  refresh(@Body() dto: RefreshCardsRequestDto): Promise<RefreshedCardsWire> {
    return this.trackers.refresh(dto.taskIds);
  }

  @Post('unlink')
  @HttpCode(200)
  @ApiOperation({ operationId: 'unlinkTrackerCard' })
  @ZodResponse({ status: 200, type: TaskDto })
  unlink(@Body() dto: UnlinkCardRequestDto): Promise<TaskWire> {
    return this.trackers.unlink(dto.taskId);
  }
}
