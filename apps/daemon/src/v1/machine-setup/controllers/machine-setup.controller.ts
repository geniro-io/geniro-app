import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ForbiddenException } from '@packages/common';
import { ZodResponse } from 'nestjs-zod';

import { cameViaRemote } from '../../../auth/remote-marker';
import {
  MachineSetupsDto,
  SetupCodeDto,
  SetupPressDto,
} from '../dto/machine-setup.dto';
import type { MachineSetups, SetupPress } from '../machine-setup.types';
import { MachineSetup } from '../services/machine-setup.service';

/** What a paired device presses in a chat: these open nothing on the Mac. */
const DEVICE_PRESSES: ReadonlySet<SetupPress['kind']> = new Set([
  'sign-in',
  'retry',
  'cancel',
]);

/** What each of the user's machines has of what it needs. A paired device reads it, and signs an agent in for a chat there. */
@Controller('v1/machine-setup')
@ApiTags('machineSetup')
@ApiBearerAuth()
export class MachineSetupController {
  constructor(private readonly setup: MachineSetup) {}

  @Get()
  @ApiOperation({ operationId: 'readMachineSetups' })
  @ZodResponse({ status: 200, type: MachineSetupsDto })
  read(): MachineSetups {
    return this.setup.read();
  }

  @Post(':machineId/press')
  @HttpCode(204)
  @ApiOperation({ operationId: 'pressMachineSetup' })
  press(
    @Param('machineId') machineId: string,
    @Body() body: SetupPressDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): void {
    const isRemote = cameViaRemote(headers);
    if (isRemote && !DEVICE_PRESSES.has(body.kind)) {
      throw new ForbiddenException(
        'DESKTOP_ONLY',
        'this is only available on the Mac, not from a paired device',
      );
    }
    this.setup.press(machineId, body, isRemote ? 'device' : 'mac');
  }

  @Post(':machineId/code')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveMachineSetupCode' })
  giveCode(
    @Param('machineId') machineId: string,
    @Body() body: SetupCodeDto,
  ): Promise<void> {
    return this.setup.giveCode(machineId, body);
  }
}
