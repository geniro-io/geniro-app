import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { MainOnlyGuard } from '../../../auth/main-only.guard';
import {
  MachineKeyAgentDto,
  MachineKeyAgentParamsDto,
  MachineKeyDto,
  MachineKeyLoadDto,
  MachineKeyParamsDto,
} from '../dto/machine-keys.dto';
import type { MachineKey, MachineKeyAgent } from '../machine-keys.types';
import { MachineKeys } from '../services/machine-keys.service';

/** For Electron main alone, which runs `ssh`. No answer carries a key's private half. */
@Controller('v1/machines/keys')
@ApiTags('machines')
@ApiBearerAuth()
@UseGuards(MainOnlyGuard)
export class MachineKeysController {
  constructor(private readonly keys: MachineKeys) {}

  @Post()
  @ApiOperation({ operationId: 'createMachineKey' })
  @ZodResponse({ status: 201, type: MachineKeyDto })
  create(): Promise<MachineKey> {
    return this.keys.create();
  }

  @Post('agents')
  @ApiOperation({ operationId: 'startMachineKeyAgent' })
  @ZodResponse({ status: 201, type: MachineKeyAgentDto })
  load(@Body() body: MachineKeyLoadDto): Promise<MachineKeyAgent> {
    return this.keys.load(body);
  }

  @Delete('agents/:agentId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'endMachineKeyAgent' })
  end(@Param() { agentId }: MachineKeyAgentParamsDto): void {
    this.keys.end(agentId);
  }

  @Delete(':keyId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteMachineKey' })
  remove(@Param() { keyId }: MachineKeyParamsDto): Promise<void> {
    return this.keys.delete(keyId);
  }
}
