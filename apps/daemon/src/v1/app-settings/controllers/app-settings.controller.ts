import {
  Body,
  Controller,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  AppSettingsRevisionDto,
  AppSettingsSnapshotDto,
} from '../dto/app-settings.dto';
import { AppSettingsSnapshotService } from '../services/app-settings-snapshot.service';

/**
 * The app's settings copy, pushed by Electron main.
 *
 * TWIN PARSER: `AppSettingsSnapshotPush` in apps/ui/src/main/app-settings-push.ts
 * sends the snapshot body, and `announceSettingsWritten` in
 * apps/ui/src/main/app-settings-announce.ts calls `changed`.
 */
@Controller('v1/app-settings')
@ApiTags('app-settings')
@ApiBearerAuth()
export class AppSettingsController {
  constructor(private readonly snapshots: AppSettingsSnapshotService) {}

  /** Desktop only: a paired phone may not replace what the agents read. */
  @Put('snapshot')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'putAppSettingsSnapshot' })
  @ZodResponse({ status: 200, type: AppSettingsRevisionDto })
  put(@Body() dto: AppSettingsSnapshotDto): AppSettingsRevisionDto {
    this.snapshots.replace(dto);
    return { revision: dto.revision };
  }

  /** Desktop only: main wrote settings.json; paired devices read it again. */
  @Post('changed')
  @HttpCode(204)
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'announceAppSettingsChanged' })
  changed(): void {
    this.snapshots.announce();
  }
}
