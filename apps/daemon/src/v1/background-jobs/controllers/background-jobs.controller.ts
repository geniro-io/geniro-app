import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type {
  BackgroundAllowance,
  BackgroundJobList,
  BackgroundJobsRun,
} from '../background-jobs.types';
import {
  BackgroundAllowancesDto,
  BackgroundAllowancesQueryDto,
  BackgroundJobListDto,
  BackgroundJobListQueryDto,
  BackgroundJobsRunDto,
  RunBackgroundJobsDto,
} from '../dto/background-jobs.dto';
import { BackgroundJobsRegistry } from '../services/background-jobs.registry';

/** What runs, waits and ran in the background, and running it on another account. Open to paired devices, like "Save lessons now". */
@Controller('v1/background-jobs')
@ApiTags('background-jobs')
@ApiBearerAuth()
export class BackgroundJobsController {
  constructor(private readonly registry: BackgroundJobsRegistry) {}

  @Get()
  @ApiOperation({ operationId: 'listBackgroundJobs' })
  @ZodResponse({ status: 200, type: BackgroundJobListDto })
  list(@Query() query: BackgroundJobListQueryDto): Promise<BackgroundJobList> {
    return this.registry.list(query);
  }

  @Post('run')
  @ApiOperation({ operationId: 'runBackgroundJobs' })
  @ZodResponse({ status: 201, type: BackgroundJobsRunDto })
  run(@Body() dto: RunBackgroundJobsDto): Promise<BackgroundJobsRun> {
    return this.registry.run(dto);
  }

  /** What is known of these accounts' allowances. A read: the folders do not fit a query. */
  @Post('allowances')
  @ApiOperation({ operationId: 'readBackgroundAllowances' })
  @ZodResponse({ status: 201, type: BackgroundAllowancesDto })
  allowances(@Body() dto: BackgroundAllowancesQueryDto): {
    allowances: BackgroundAllowance[];
  } {
    return { allowances: this.registry.allowances(dto) };
  }
}
