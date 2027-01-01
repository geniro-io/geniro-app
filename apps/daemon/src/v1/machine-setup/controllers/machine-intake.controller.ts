import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../../auth/main-only.guard';
import {
  GivenLoginDto,
  LoginsForgottenDto,
  LoginsThereDto,
  OwnerClockDto,
  UnendedSignInsDto,
} from '../dto/machine-setup.dto';
import type {
  LoginsForgotten,
  LoginsThere,
  UnendedSignInsThere,
} from '../machine-setup.types';
import { MachineClock } from '../services/machine-clock.service';
import { MachineLogins } from '../services/machine-logins.service';

/** What the owner's Mac asks of this machine about sign-ins. A Mac refuses all of it, and no answer holds a token. */
@Controller('v1/machine-intake')
@UseGuards(DesktopOnlyGuard)
@ApiTags('machineSetup')
@ApiBearerAuth()
export class MachineIntakeController {
  constructor(
    private readonly logins: MachineLogins,
    private readonly clock: MachineClock,
  ) {}

  @Put('clock')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveMachineClock' })
  giveClock(@Body() body: OwnerClockDto): Promise<void> {
    return this.clock.take(body);
  }

  @Get()
  @ApiOperation({ operationId: 'readMachineLogins' })
  @ZodResponse({ status: 200, type: LoginsThereDto })
  read(): Promise<LoginsThere> {
    return this.logins.here();
  }

  @Put('logins/:id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveMachineLogin' })
  give(@Param('id') id: string, @Body() body: GivenLoginDto): Promise<void> {
    return this.logins.accept(id, body);
  }

  /** Answers once the CLI this sign-in goes by is there, or with why it is not. */
  @Post('logins/:id/equip')
  @HttpCode(204)
  @ApiOperation({ operationId: 'equipMachineLogin' })
  equip(@Param('id') id: string): Promise<void> {
    return this.logins.equip(id);
  }

  @Post('logins/:id/renew')
  @HttpCode(204)
  @ApiOperation({ operationId: 'renewMachineLogin' })
  renew(@Param('id') id: string): Promise<void> {
    return this.logins.renew(id);
  }

  /** Only the service here knows whether another Mac still works by them. */
  @Delete('logins')
  @UseGuards(MainOnlyGuard)
  @ApiOperation({ operationId: 'forgetMachineLogins' })
  @ZodResponse({ status: 200, type: LoginsForgottenDto })
  forget(): Promise<LoginsForgotten> {
    return this.logins.forgetAll();
  }

  @Get('unended')
  @UseGuards(MainOnlyGuard)
  @ApiOperation({ operationId: 'readUnendedSignIns' })
  @ZodResponse({ status: 200, type: UnendedSignInsDto })
  unended(): UnendedSignInsThere {
    return { signIns: this.logins.unendedHere() };
  }

  @Delete('unended/:id')
  @UseGuards(MainOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'dismissUnendedSignIn' })
  dismiss(@Param('id') id: string): Promise<void> {
    return this.logins.dismiss(id);
  }
}
