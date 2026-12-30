import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../../auth/main-only.guard';
import {
  SyncGivenDto,
  SyncHomeDto,
  SyncPlaceDto,
  SyncThereDto,
} from '../dto/machine-sync.dto';
import type { SyncThere } from '../machine-sync.types';
import { SyncIntake } from '../services/sync-intake.service';

/** What a Mac of the owner's shares with its chats on this machine. A Mac refuses all of it. */
@Controller('v1/machine-sync/homes/:home')
@UseGuards(DesktopOnlyGuard)
@ApiTags('machineSetup')
@ApiBearerAuth()
export class MachineSyncController {
  constructor(private readonly intake: SyncIntake) {}

  @Get(':part')
  @ApiOperation({ operationId: 'readSharedPart' })
  @ZodResponse({ status: 200, type: SyncThereDto })
  async read(@Param() { home, part }: SyncPlaceDto): Promise<SyncThere> {
    return (await this.intake.read(home, part)) as SyncThere;
  }

  @Put(':part')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveSharedPart' })
  take(
    @Param() { home, part }: SyncPlaceDto,
    @Body() { given }: SyncGivenDto,
  ): Promise<void> {
    return this.intake.take(home, part, given);
  }

  /** Only the service here knows who is let in. */
  @Delete()
  @UseGuards(MainOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'eraseSharedParts' })
  erase(@Param() { home }: SyncHomeDto): Promise<void> {
    return this.intake.erase(home);
  }
}
