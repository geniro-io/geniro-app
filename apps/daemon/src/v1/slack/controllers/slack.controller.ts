import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  SaveSlackTokensDto,
  SlackChannelsDto,
  SlackStatusDto,
} from '../dto/slack.dto';
import { SlackConnectionService } from '../services/slack-connection.service';
import type { SlackChannel, SlackStatus } from '../slack.types';

/** The user's own Slack app, set up on the Mac alone. No answer ever carries a token. */
@Controller('v1/slack')
@ApiTags('slack')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class SlackController {
  constructor(private readonly slack: SlackConnectionService) {}

  @Get()
  @ApiOperation({ operationId: 'slackStatus' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  status(): Promise<SlackStatus> {
    return this.slack.status();
  }

  @Put('tokens')
  @ApiOperation({ operationId: 'connectSlack' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  connect(@Body() dto: SaveSlackTokensDto): Promise<SlackStatus> {
    return this.slack.connect(dto);
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ operationId: 'disconnectSlack' })
  disconnect(): Promise<void> {
    return this.slack.disconnect();
  }

  /** A fresh one-time code; the next person to send it to the bot becomes the owner. */
  @Post('owner-code')
  @HttpCode(200)
  @ApiOperation({ operationId: 'issueSlackOwnerCode' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  issueCode(): Promise<SlackStatus> {
    return this.slack.issueCode();
  }

  @Get('channels')
  @ApiOperation({ operationId: 'listSlackChannels' })
  @ZodResponse({ status: 200, type: SlackChannelsDto })
  async channels(): Promise<{ channels: SlackChannel[] }> {
    return { channels: await this.slack.channels() };
  }
}
