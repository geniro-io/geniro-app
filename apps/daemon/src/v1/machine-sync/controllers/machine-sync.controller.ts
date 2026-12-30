import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../../auth/main-only.guard';
import { ACCESS_ID_HEADER } from '../../../auth/remote-marker';
import {
  SyncEraseDto,
  SyncGivenDto,
  SyncPlaceDto,
  SyncThereDto,
} from '../dto/machine-sync.dto';
import type { SyncThere } from '../machine-sync.types';
import { SyncIntake } from '../services/sync-intake.service';

/** What a Mac of the owner's shares with its chats on this machine. A Mac refuses all of it. */
@Controller('v1/machine-sync/homes')
@UseGuards(DesktopOnlyGuard)
@ApiTags('machineSetup')
@ApiBearerAuth()
export class MachineSyncController {
  constructor(private readonly intake: SyncIntake) {}

  @Get(':home/:part')
  @ApiOperation({ operationId: 'readSharedPart' })
  @ZodResponse({ status: 200, type: SyncThereDto })
  async read(
    @Param() { home, part }: SyncPlaceDto,
    @Headers(ACCESS_ID_HEADER) access?: string,
  ): Promise<SyncThere> {
    return (await this.intake.read(home, part, access)) as SyncThere;
  }

  @Put(':home/:part')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveSharedPart' })
  take(
    @Param() { home, part }: SyncPlaceDto,
    @Body() { given }: SyncGivenDto,
  ): Promise<void> {
    return this.intake.take(home, part, given);
  }

  /** Only the service here knows who is let in. Without `access` nobody is any more, and all of it goes. */
  @Delete()
  @UseGuards(MainOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'eraseSharedParts' })
  erase(@Query() { access }: SyncEraseDto): Promise<void> {
    return this.intake.erase(access ?? null);
  }
}
