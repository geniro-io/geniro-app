import { Body, Controller, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  RunPullRequestFixAnswerDto,
  SetRunPullRequestFixDto,
} from '../dto/pull-request-follows.dto';
import type { RunFixAnswer } from '../pull-requests.types';
import { PullRequestFollowService } from '../services/pull-request-follow.service';

/** A thread's own switch for fixing its pull requests, a chat's and a team's alike. */
@Controller('v1/chats')
@ApiTags('pull-requests')
@ApiBearerAuth()
export class RunPullRequestFixController {
  constructor(private readonly follows: PullRequestFollowService) {}

  @Put(':runId/pull-request-fix')
  @ApiOperation({ operationId: 'setRunPullRequestFix' })
  @ZodResponse({ status: 200, type: RunPullRequestFixAnswerDto })
  set(
    @Param('runId') runId: string,
    @Body() dto: SetRunPullRequestFixDto,
  ): Promise<RunFixAnswer> {
    return this.follows.setChatFix(runId, dto.on);
  }
}
