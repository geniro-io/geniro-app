import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  CancelSlackCompanyTaskDto,
  JoinSlackCompanyDto,
  SlackCompanyAppDto,
  SlackStatusDto,
} from '../dto/slack.dto';
import { SlackCompanyService } from '../services/slack-company.service';
import { SlackStatusService } from '../services/slack-status.service';
import type { SlackStatus } from '../slack.types';

/** A bot of the user's own through their company's app, and that app. The Mac's alone; no answer ever carries a key. */
@Controller('v1/slack/company')
@ApiTags('slack')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
export class SlackCompanyController {
  constructor(
    private readonly company: SlackCompanyService,
    private readonly status: SlackStatusService,
  ) {}

  /** Remember the app the user made for their colleagues. */
  @Put()
  @ApiOperation({ operationId: 'setSlackCompanyApp' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async setApp(@Body() { clientId }: SlackCompanyAppDto): Promise<SlackStatus> {
    await this.company.setApp(clientId);
    return this.status.read();
  }

  /** Give Slack's page with Allow; once it was pressed the bot is made and connected. */
  @Post('join')
  @HttpCode(200)
  @ApiOperation({ operationId: 'joinSlackCompany' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async join(
    @Body() { clientId, name }: JoinSlackCompanyDto,
  ): Promise<SlackStatus> {
    await this.company.join(clientId, name);
    return this.status.read();
  }

  /** Ask Slack whether an admin approved the bot that waits for it. */
  @Post('check')
  @HttpCode(200)
  @ApiOperation({ operationId: 'checkSlackCompanyBot' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async check(): Promise<SlackStatus> {
    await this.company.check();
    return this.status.read();
  }

  /** Have the company's app let go of the connected bot now. */
  @Post('release')
  @HttpCode(200)
  @ApiOperation({ operationId: 'releaseSlackCompanyBot' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async release(): Promise<SlackStatus> {
    await this.company.release();
    return this.status.read();
  }

  /** Delete a bot Geniro uses no more from Slack. */
  @Delete('bots/:id')
  @HttpCode(200)
  @ApiOperation({ operationId: 'deleteSlackCompanyBot' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async deleteBot(@Param('id') id: string): Promise<SlackStatus> {
    await this.company.deleteLeft(id);
    return this.status.read();
  }

  /** Give up what waits for the browser or for an admin. */
  @Post('cancel')
  @HttpCode(200)
  @ApiOperation({ operationId: 'cancelSlackCompanyTask' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async cancel(
    @Body() { botId }: CancelSlackCompanyTaskDto,
  ): Promise<SlackStatus> {
    await this.company.cancel(botId);
    return this.status.read();
  }

  /** The user saw to the permissions Slack never said it had taken back. */
  @Delete('owed/:id')
  @HttpCode(200)
  @ApiOperation({ operationId: 'dismissSlackOwedPermissions' })
  @ZodResponse({ status: 200, type: SlackStatusDto })
  async seenTo(@Param('id') id: string): Promise<SlackStatus> {
    await this.company.seenTo(id);
    return this.status.read();
  }
}
