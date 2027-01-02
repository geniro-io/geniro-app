import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { SavedLoginService } from '../../agents/services/saved-login.service';
import type {
  KnownAccounts,
  LoginSession,
  LogoutResult,
  NeededSignIns,
  SavedLoginCheck,
} from '../auth.types';
import {
  AccountReadingsDto,
  CliAuthQueryDto,
  KnownAccountsDto,
  LoginCodeBodyDto,
  LoginReturnBodyDto,
  LoginSessionDto,
  LogoutResultDto,
  McpLoginQueryDto,
  NeededSignInsDto,
  NeededSignInsQueryDto,
  SavedLoginCheckBodyDto,
  SavedLoginCheckDto,
  StartLoginQueryDto,
} from '../dto/cli-auth.dto';
import { CliAuthService } from '../services/cli-auth.service';
import { NeededSignInsService } from '../services/needed-sign-ins.service';

/**
 * Signing a CLI in and out WITHOUT a terminal window (token-gated by the global
 * LoopbackTokenGuard).
 *
 * Separate from `/v1/handoff`, which stays resolve-only and is still the fallback
 * — that surface answers "what would I type", this one runs it. Keeping them apart
 * is what lets the resolve-only promise on the handoff routes remain literally
 * true, rather than becoming "resolve-only except sometimes".
 *
 * POST, not GET, and unlike every handoff route: these change machine state.
 */
@Controller('v1/auth')
@ApiTags('cliAuth')
@ApiBearerAuth()
export class CliAuthController {
  constructor(
    private readonly auth: CliAuthService,
    private readonly needed: NeededSignInsService,
    private readonly savedLogins: SavedLoginService,
    private readonly signIns: AccountSignIns,
  ) {}

  /**
   * Which of these accounts, and which of their CLIs' own MCP servers, need
   * the user to sign in — from what is already known, starting nothing. A
   * POST only because a team's accounts do not fit a query string.
   */
  @Post('needed')
  @ApiOperation({ operationId: 'readNeededSignIns' })
  @ZodResponse({ status: 200, type: NeededSignInsDto })
  readNeeded(@Body() body: NeededSignInsQueryDto): NeededSignIns {
    return this.needed.read(body);
  }

  /**
   * What the app's detection of the CLIs read of each account's login, from
   * Settings, onboarding, the launch or a sign-in alike, answered with what is
   * now known of those accounts: the app draws that, so a newer refusal or
   * sign-in reads the same on every screen. Desktop only: Electron main alone
   * probes the CLIs.
   */
  @Put('accounts/readings')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'reportAccountReadings' })
  @ZodResponse({ status: 200, type: KnownAccountsDto })
  reportAccountReadings(@Body() body: AccountReadingsDto): KnownAccounts {
    this.signIns.readAccounts(body.accounts, body.at);
    return { accounts: this.signIns.knownOf(body.accounts) };
  }

  /**
   * Ask macOS once more for an account's saved login. Handed over again, the
   * account stops reading as signed out on every client.
   */
  @Post('saved-login/check')
  @ApiOperation({ operationId: 'checkSavedLogin' })
  @ZodResponse({ status: 200, type: SavedLoginCheckDto })
  async checkSavedLogin(
    @Body() body: SavedLoginCheckBodyDto,
  ): Promise<SavedLoginCheck> {
    return {
      loginUnreadable: await this.savedLogins.recheck(
        body.agent,
        body.configDir,
      ),
    };
  }

  /** Desktop only: a paired device may sign an account in, never out (user decision 2026-12-25). */
  @Post('logout')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'cliLogout' })
  @ZodResponse({ status: 200, type: LogoutResultDto })
  logout(@Query() query: CliAuthQueryDto): Promise<LogoutResult> {
    return this.auth.logout(query);
  }

  @Post('login')
  @ApiOperation({ operationId: 'startCliLogin' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  startLogin(@Query() query: StartLoginQueryDto): Promise<LoginSession> {
    return this.auth.startLogin(query);
  }

  /** What the browser of the owner's other computer brought back, for the CLI that waits for it here. */
  @Post('login/:id/return')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'returnToCliLogin' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  returned(
    @Param('id') id: string,
    @Body() { query }: LoginReturnBodyDto,
  ): Promise<LoginSession> {
    return this.auth.returned(id, query);
  }

  /**
   * Sign in to one MCP server, here, without a terminal window.
   *
   * Its state is read and cancelled through the SAME `login/:id` routes below:
   * one session shape, one map, one lifecycle — a parallel set would be two
   * places for a cancel to be got wrong.
   */
  @Post('mcp-login')
  @ApiOperation({ operationId: 'startMcpLogin' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  startMcpLogin(@Query() query: McpLoginQueryDto): Promise<LoginSession> {
    return this.auth.startMcpLogin(query);
  }

  @Get('login/:id')
  @ApiOperation({ operationId: 'getCliLogin' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  getLogin(@Param('id') id: string): LoginSession {
    return this.auth.status(id);
  }

  @Post('login/:id/code')
  @ApiOperation({ operationId: 'submitCliLoginCode' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  submitCode(
    @Param('id') id: string,
    @Body() body: LoginCodeBodyDto,
  ): LoginSession {
    return this.auth.submitCode(id, body.code);
  }

  @Post('login/:id/cancel')
  @ApiOperation({ operationId: 'cancelCliLogin' })
  @ZodResponse({ status: 200, type: LoginSessionDto })
  cancel(@Param('id') id: string): LoginSession {
    return this.auth.cancelLogin(id);
  }
}
