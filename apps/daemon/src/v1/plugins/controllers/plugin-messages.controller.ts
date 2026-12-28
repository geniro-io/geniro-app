import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  PluginItemPressDto,
  PluginItemStartDto,
  PluginMessageViewDto,
} from '../dto/plugins.dto';
import type { PluginMessageView } from '../plugins.types';
import { PluginItemsService } from '../services/plugin-items.service';

/**
 * A plugin's message in the manager's chat, read by its id for the screen that
 * draws it, and the user's presses on its items. Open to paired devices, as the
 * plugins' own buttons are.
 */
@Controller('v1/plugin-messages')
@ApiTags('plugins')
@ApiBearerAuth()
export class PluginMessagesController {
  constructor(private readonly items: PluginItemsService) {}

  @Get(':messageId')
  @ApiOperation({ operationId: 'readPluginMessage' })
  @ZodResponse({ status: 200, type: PluginMessageViewDto })
  read(@Param('messageId') messageId: string): Promise<PluginMessageView> {
    return this.items.read(messageId);
  }

  @Post(':messageId/items/:number/press')
  @HttpCode(200)
  @ApiOperation({ operationId: 'pressPluginMessageItem' })
  @ZodResponse({ status: 200, type: PluginMessageViewDto })
  press(
    @Param('messageId') messageId: string,
    @Param('number') number: string,
    @Body() { button }: PluginItemPressDto,
  ): Promise<PluginMessageView> {
    return this.items.press(messageId, Number(number), button);
  }

  @Post(':messageId/items/:number/start')
  @HttpCode(200)
  @ApiOperation({ operationId: 'startPluginMessageItem' })
  @ZodResponse({ status: 200, type: PluginMessageViewDto })
  start(
    @Param('messageId') messageId: string,
    @Param('number') number: string,
    @Body() { projectId }: PluginItemStartDto,
  ): Promise<PluginMessageView> {
    return this.items.start(messageId, Number(number), projectId);
  }
}
