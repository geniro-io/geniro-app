import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  DuePullRequestDto,
  ReportPullRequestStandingsDto,
} from '../dto/pull-request-standings.dto';
import { PullRequestStandings } from '../services/pull-request-standings';

/**
 * Where Electron main learns which pull requests the threads at work need the
 * state of, and says what the user's own `gh` or `glab` answered.
 */
@Controller('v1/pull-requests')
@ApiTags('agents')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class PullRequestStandingsController {
  constructor(private readonly standings: PullRequestStandings) {}

  @Get('due')
  @ApiOperation({ operationId: 'listPullRequestsDue' })
  @ZodResponse({ status: 200, type: [DuePullRequestDto] })
  due() {
    return this.standings.due();
  }

  @Post('standings')
  @HttpCode(204)
  @ApiOperation({ operationId: 'reportPullRequestStandings' })
  report(@Body() dto: ReportPullRequestStandingsDto): void {
    this.standings.report(dto.readings);
  }
}
