import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { GeniroToolsConfigDto } from '../dto/geniro-tools.dto';
import { GeniroToolsModeService } from '../services/geniro-tools-mode.service';

/**
 * Code mode or the classic tools, and the script bridges, pushed by Electron
 * main from settings.json.
 * Desktop only, like `PUT /v1/agents/options`.
 */
@Controller('v1/agents/geniro-tools')
@ApiTags('agents')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class GeniroToolsController {
  constructor(private readonly tools: GeniroToolsModeService) {}

  @Put()
  @ApiOperation({ operationId: 'setGeniroTools' })
  @ZodResponse({ status: 200, type: GeniroToolsConfigDto })
  set(@Body() body: GeniroToolsConfigDto): GeniroToolsConfigDto {
    this.tools.set(body.mode, body.bridges);
    return { mode: this.tools.mode, bridges: this.tools.bridges };
  }
}
