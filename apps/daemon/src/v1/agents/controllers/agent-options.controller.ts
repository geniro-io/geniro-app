import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { AgentOptionsConfigDto } from '../dto/agent-options.dto';
import { AgentOptionsService } from '../services/agent-options.service';

/**
 * The user's agent switches, pushed by Electron main from settings.json.
 * Desktop only, like `PUT /v1/agents/sessions/config`: the value is Electron
 * main's to push, and a paired device may not change it.
 */
@Controller('v1/agents/options')
@ApiTags('agents')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class AgentOptionsController {
  constructor(private readonly options: AgentOptionsService) {}

  @Put()
  @ApiOperation({ operationId: 'setAgentOptions' })
  @ZodResponse({ status: 200, type: AgentOptionsConfigDto })
  set(@Body() body: AgentOptionsConfigDto): AgentOptionsConfigDto {
    this.options.set(body.options);
    return { options: this.options.current ?? {} };
  }
}
