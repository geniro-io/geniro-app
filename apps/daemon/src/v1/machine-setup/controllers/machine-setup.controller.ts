import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  LoginsForgottenDto,
  MachineSetupsDto,
  SetupCodeDto,
  SetupPressDto,
} from '../dto/machine-setup.dto';
import type { LoginsForgotten, MachineSetups } from '../machine-setup.types';
import { MachineSetup } from '../services/machine-setup.service';

/** What each of the user's machines has of what it needs. A paired device reads it; the presses are the Mac's. */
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
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'pressMachineSetup' })
  press(
    @Param('machineId') machineId: string,
    @Body() body: SetupPressDto,
  ): void {
    this.setup.press(machineId, body);
  }

  @Post(':machineId/code')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveMachineSetupCode' })
  giveCode(
    @Param('machineId') machineId: string,
    @Body() body: SetupCodeDto,
  ): Promise<void> {
    return this.setup.giveCode(machineId, body);
  }

  /** Before the machine leaves the list: what this Mac gave it is erased there. */
  @Delete(':machineId')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'takeBackMachineLogins' })
  @ZodResponse({ status: 200, type: LoginsForgottenDto })
  takeBack(@Param('machineId') machineId: string): Promise<LoginsForgotten> {
    return this.setup.takeBack(machineId);
  }
}
