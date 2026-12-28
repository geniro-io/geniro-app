import { Controller, Delete, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { PluginKeptDataListDto } from '../dto/plugins.dto';
import type { PluginKeptData } from '../plugins.types';
import { PluginsService } from '../services/plugins.service';

/** Settings → Storage's rows of what plugins keep between runs. Desktop only, as the rest of that page. */
@Controller('v1/plugin-data')
@ApiTags('plugins')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class PluginDataController {
  constructor(private readonly plugins: PluginsService) {}

  @Get()
  @ApiOperation({ operationId: 'listPluginData' })
  @ZodResponse({ status: 200, type: PluginKeptDataListDto })
  list(): Promise<{ plugins: PluginKeptData[] }> {
    return this.plugins.keptData();
  }

  /** **Irreversible.** */
  @Delete(':id')
  @ApiOperation({ operationId: 'deletePluginData' })
  @ZodResponse({ status: 200, type: PluginKeptDataListDto })
  remove(@Param('id') id: string): Promise<{ plugins: PluginKeptData[] }> {
    return this.plugins.deleteData(id);
  }
}
