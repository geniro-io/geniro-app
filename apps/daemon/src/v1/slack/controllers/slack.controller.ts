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
  SlackCodeDto,
  SlackSignOutDto,
  SlackStatusDto,
} from '../dto/slack.dto';
import { SlackCompanyService } from '../services/slack-company.service';
import { SlackConnectionService } from '../services/slack-connection.service';
import { SlackSetupService } from '../services/slack-setup.service';
import { SlackStatusService } from '../services/slack-status.service';
import type { SlackChannel, SlackStatus } from '../slack.types';

/** The user's own Slack app, set up on the Mac alone. No answer ever carries a token. */
@Controller('v1/slack')
@ApiTags('slack')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class SlackController {
  constructor(
    private readonly slack: SlackConnectionService,
    private readonly setup: SlackSetupService,
    private readonly company: SlackCompanyService,
    private readonly whole: SlackStatusService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'slackStatus' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  status(): Promise<SlackStatus> {
    return this.whole.read();
  }

  @Put('tokens')
  @ApiOperation({ operationId: 'connectSlack' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async connect(@Body() dto: SaveSlackTokensDto): Promise<SlackStatus> {
    this.company.giveWay();
    await this.slack.connect(dto);
    this.setup.cancel();
    this.company.connectedOtherwise();
    return this.status();
  }

  /** Fetch Slack's own command-line tool and give the command that signs it in. */
  @Post('setup')
  @HttpCode(200)
  @ApiOperation({ operationId: 'startSlackSetup' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async startSetup(): Promise<SlackStatus> {
    this.company.giveWay();
    await this.setup.start();
    return this.status();
  }

  /** The code Slack showed for the command: with it the app is made, installed and connected. */
  @Post('setup/code')
  @HttpCode(200)
  @ApiOperation({ operationId: 'finishSlackSetup' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  finishSetup(@Body() { code }: SlackCodeDto): Promise<SlackStatus> {
    this.setup.submit(code);
    return this.status();
  }

  /** Slack did not say that its tool is signed out: ask it again, or go on without its word. */
  @Post('setup/sign-out')
  @HttpCode(200)
  @ApiOperation({ operationId: 'settleSlackSignOut' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  settleSignOut(@Body() { again }: SlackSignOutDto): Promise<SlackStatus> {
    this.setup.settleSignOut(again);
    return this.status();
  }

  @Delete('setup')
  @HttpCode(200)
  @ApiOperation({ operationId: 'cancelSlackSetup' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  cancelSetup(): Promise<SlackStatus> {
    this.setup.cancel();
    return this.status();
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ operationId: 'disconnectSlack' })
  async disconnect(): Promise<void> {
    await this.company.disconnect();
    this.setup.cancel();
  }

  /** A fresh one-time code; the next person to send it to the bot becomes the owner. */
  @Post('owner-code')
  @HttpCode(200)
  @ApiOperation({ operationId: 'issueSlackOwnerCode' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async issueCode(): Promise<SlackStatus> {
    await this.slack.issueCode();
    return this.status();
  }

  @Get('channels')
  @ApiOperation({ operationId: 'listSlackChannels' })
  @ZodResponse({ status: 200, type: SlackChannelsDto })
  async channels(): Promise<{ channels: SlackChannel[] }> {
    return { channels: await this.slack.channels() };
  }
}
