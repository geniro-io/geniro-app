import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  DuePullRequestFollowsDto,
  ListPullRequestFollowsQueryDto,
  PullRequestFixConfigDto,
  ReportMergeFromGeniroDto,
  ReportPullRequestFollowsDto,
  RunPullRequestFollowsDto,
  SendPullRequestNewsDto,
  SetPullRequestFixDto,
} from '../dto/pull-request-follows.dto';
import type { DueFollows, RunFollows } from '../pull-requests.types';
import { PullRequestFollowService } from '../services/pull-request-follow.service';

/**
 * What geniro does about the pull requests its threads opened. Reading the
 * hosts and the general switch are Electron main's alone; a thread's own list
 * and presses are open to a paired device.
 */
@Controller('v1/pull-requests/follows')
@ApiTags('pull-requests')
@ApiBearerAuth()
export class PullRequestFollowsController {
  constructor(private readonly follows: PullRequestFollowService) {}

  @Get()
  @ApiOperation({ operationId: 'listPullRequestFollows' })
  @ZodResponse({ status: 200, type: RunPullRequestFollowsDto })
  async list(
    @Query() query: ListPullRequestFollowsQueryDto,
  ): Promise<RunFollows> {
    return { follows: await this.follows.list(query.runId) };
  }

  @Get('due')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'listPullRequestFollowsDue' })
  @ZodResponse({ status: 200, type: DuePullRequestFollowsDto })
  due(): Promise<DueFollows> {
    return this.follows.due();
  }

  @Post('readings')
  @HttpCode(204)
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'reportPullRequestFollows' })
  report(@Body() dto: ReportPullRequestFollowsDto): Promise<void> {
    return this.follows.report(dto);
  }

  /** Written by Electron main alone: a phone's own merge goes through it too. */
  @Post('merged')
  @HttpCode(204)
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'reportMergeFromGeniro' })
  merged(@Body() dto: ReportMergeFromGeniroDto): Promise<void> {
    return this.follows.merged(dto);
  }

  @Put('config')
  @HttpCode(204)
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'setPullRequestFixConfig' })
  setConfig(@Body() dto: PullRequestFixConfigDto): Promise<void> {
    return this.follows.setConfig(dto);
  }

  @Put('fix')
  @ApiOperation({ operationId: 'setPullRequestFix' })
  @ZodResponse({ status: 200, type: RunPullRequestFollowsDto })
  async setFix(@Body() dto: SetPullRequestFixDto): Promise<RunFollows> {
    return {
      follows: await this.follows.setFix(dto.runId, dto.url, dto.on),
    };
  }

  @Post('send')
  @ApiOperation({ operationId: 'sendPullRequestNews' })
  @ZodResponse({ status: 200, type: RunPullRequestFollowsDto })
  async send(@Body() dto: SendPullRequestNewsDto): Promise<RunFollows> {
    return { follows: await this.follows.send(dto.runId, dto.url) };
  }
}
