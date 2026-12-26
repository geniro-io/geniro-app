import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  SuggestedRepliesConfigAckDto,
  SuggestedRepliesConfigDto,
} from '../dto/suggested-replies.dto';
import { SuggestedRepliesConfigService } from '../services/suggested-replies-config.service';
import type { SuggestedRepliesConfig } from '../suggested-replies.types';

/**
 * The suggested replies settings. Desktop only: they choose which provider
 * reads the user's threads and what that spends, and the value is Electron
 * main's to push from settings.json.
 */
@Controller('v1/suggested-replies')
@ApiTags('suggested-replies')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class SuggestedRepliesConfigController {
  constructor(private readonly config: SuggestedRepliesConfigService) {}

  @Put('config')
  @ApiOperation({ operationId: 'setSuggestedRepliesConfig' })
  @ZodResponse({ status: 200, type: SuggestedRepliesConfigAckDto })
  setConfig(@Body() body: SuggestedRepliesConfigDto): SuggestedRepliesConfig {
    return this.config.set(body);
  }
}
