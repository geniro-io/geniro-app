import { Controller, Delete, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type { AgentLibraryMigrationReport } from '../agent-library.types';
import { LibraryMigrationReportDto } from '../dto/agent-library.dto';
import { LibraryMigrationReportService } from '../services/library-migration-report.service';

@ApiTags('agent-library')
@ApiBearerAuth()
@Controller('v1/library-migration')
export class LibraryMigrationController {
  constructor(private readonly reports: LibraryMigrationReportService) {}

  /** What the move to saved agents did; `report` is null once the user has closed it. */
  @Get()
  @ApiOperation({ operationId: 'getLibraryMigrationReport' })
  @ZodResponse({ status: 200, type: LibraryMigrationReportDto })
  async read(): Promise<{ report: AgentLibraryMigrationReport | null }> {
    return { report: await this.reports.read() };
  }

  @Delete()
  @ApiOperation({ operationId: 'dismissLibraryMigrationReport' })
  @ZodResponse({ status: 200, type: LibraryMigrationReportDto })
  async dismiss(): Promise<{ report: null }> {
    await this.reports.dismiss();
    return { report: null };
  }
}
