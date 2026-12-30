import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import type {
  CodeAccounts,
  CodeActionResult,
  CodeSignInSession,
  CodeTool,
} from '../code-accounts.types';
import {
  CodeAccountsDto,
  CodeActionResultDto,
  CodeSignInSessionDto,
  CodeSignOutDto,
  CodeTokenSignInDto,
  CodeToolInstallDto,
  CodeToolParamsDto,
  StartCodeSignInDto,
} from '../dto/code-accounts.dto';
import { CodeAccountsService } from '../services/code-accounts.service';
import { CodeSignInService } from '../services/code-sign-in.service';
import { CodeToolsService } from '../services/code-tools.service';

/**
 * The user's GitHub and GitLab logins, kept by `gh` and `glab`. A paired device
 * may sign in with a code and install the tools; signing out (user decision)
 * and a pasted token, which would cross the home network unencrypted, stay on
 * the Mac.
 */
@Controller('v1/code-accounts')
@ApiTags('code-accounts')
@ApiBearerAuth()
export class CodeAccountsController {
  constructor(
    private readonly accounts: CodeAccountsService,
    private readonly signIns: CodeSignInService,
    private readonly tools: CodeToolsService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listCodeAccounts' })
  @ZodResponse({ status: 200, type: CodeAccountsDto })
  list(): Promise<CodeAccounts> {
    return this.accounts.list();
  }

  @Post('sign-ins')
  @ApiOperation({ operationId: 'startCodeSignIn' })
  @ZodResponse({ status: 201, type: CodeSignInSessionDto })
  start(@Body() body: StartCodeSignInDto): Promise<CodeSignInSession> {
    return this.signIns.start(body.target);
  }

  @Get('sign-ins/:signInId')
  @ApiOperation({ operationId: 'readCodeSignIn' })
  @ZodResponse({ status: 200, type: CodeSignInSessionDto })
  status(@Param('signInId') signInId: string): CodeSignInSession {
    return this.signIns.status(signInId);
  }

  @Delete('sign-ins/:signInId')
  @ApiOperation({ operationId: 'cancelCodeSignIn' })
  @ZodResponse({ status: 200, type: CodeSignInSessionDto })
  cancel(@Param('signInId') signInId: string): CodeSignInSession {
    return this.signIns.cancel(signInId);
  }

  @Post('token-sign-ins')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'signInWithCodeToken' })
  @ZodResponse({ status: 201, type: CodeActionResultDto })
  signInWithToken(@Body() body: CodeTokenSignInDto): Promise<CodeActionResult> {
    return this.signIns.signInWithToken(body);
  }

  @Post('sign-out')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'signOutCodeAccount' })
  @ZodResponse({ status: 201, type: CodeActionResultDto })
  signOut(@Body() body: CodeSignOutDto): Promise<CodeActionResult> {
    return this.accounts.signOut(body.target);
  }

  @Post('tools/:tool/install')
  @ApiOperation({ operationId: 'installCodeTool' })
  @ZodResponse({ status: 201, type: CodeToolInstallDto })
  async install(
    @Param() { tool }: CodeToolParamsDto,
  ): Promise<{ tool: CodeTool }> {
    return { tool: await this.tools.install(tool) };
  }
}
