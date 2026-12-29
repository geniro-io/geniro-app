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

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  MachineKeyDto,
  MachineKeyLoadDto,
  MachineKeyParamsDto,
} from '../dto/machine-keys.dto';
import type { MachineKey } from '../machine-keys.types';
import { MachineKeys } from '../services/machine-keys.service';

/** For Electron main alone, which runs `ssh`. No answer carries a key's private half. */
@Controller('v1/machines/keys')
@ApiTags('machines')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class MachineKeysController {
  constructor(private readonly keys: MachineKeys) {}

  @Post()
  @ApiOperation({ operationId: 'createMachineKey' })
  @ZodResponse({ status: 201, type: MachineKeyDto })
  create(): Promise<MachineKey> {
    return this.keys.create();
  }

  @Post('load')
  @HttpCode(204)
  @ApiOperation({ operationId: 'loadMachineKey' })
  load(@Body() body: MachineKeyLoadDto): Promise<void> {
    return this.keys.load(body);
  }

  @Delete(':keyId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteMachineKey' })
  remove(@Param() { keyId }: MachineKeyParamsDto): Promise<void> {
    return this.keys.delete(keyId);
  }
}
