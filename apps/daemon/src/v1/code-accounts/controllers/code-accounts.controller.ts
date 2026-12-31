import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BadRequestException } from '@packages/common';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  type CodeAccess,
  type CodeAccounts,
  type CodeActionResult,
  type CodeSignInSession,
  CodeTokenSignInSchema,
  type CodeTool,
  type ResolvedCodeAccounts,
} from '../code-accounts.types';
import {
  CodeAccessDto,
  CodeAccessQueryDto,
  CodeAccountsDto,
  CodeActionResultDto,
  CodeDefaultAccountDto,
  CodeSignInSessionDto,
  CodeSignOutDto,
  CodeTokenSignInDto,
  CodeToolInstallDto,
  CodeToolParamsDto,
  ResolveCodeAccountsDto,
  ResolvedCodeAccountsDto,
  StartCodeSignInDto,
} from '../dto/code-accounts.dto';
import { CodeAccountsService } from '../services/code-accounts.service';
import { CodeSignInService } from '../services/code-sign-in.service';
import { CodeToolsService } from '../services/code-tools.service';
import { GithubAccountService } from '../services/github-account.service';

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
    private readonly github: GithubAccountService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listCodeAccounts' })
  @ZodResponse({ status: 200, type: CodeAccountsDto })
  list(): Promise<CodeAccounts> {
    return this.accounts.list();
  }

  @Put('default')
  @ApiOperation({ operationId: 'setDefaultCodeAccount' })
  @ZodResponse({ status: 200, type: CodeAccountsDto })
  async setDefault(@Body() body: CodeDefaultAccountDto): Promise<CodeAccounts> {
    await this.github.setDefaultLogin(body.github);
    return this.accounts.list();
  }

  @Get('access')
  @ApiOperation({ operationId: 'readCodeAccess' })
  @ZodResponse({ status: 200, type: CodeAccessDto })
  access(@Query() { repository }: CodeAccessQueryDto): Promise<CodeAccess> {
    return this.accounts.access(repository);
  }

  @Post('resolve')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'resolveCodeAccounts' })
  @ZodResponse({ status: 201, type: ResolvedCodeAccountsDto })
  async resolve(
    @Body() body: ResolveCodeAccountsDto,
  ): Promise<ResolvedCodeAccounts> {
    return { accounts: await this.accounts.resolve(body.target) };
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
  @ApiBody({ type: CodeTokenSignInDto })
  signInWithToken(
    // Untyped, so the global pipe, whose refusal repeats the value it refuses, never reads it.
    @Body() body: unknown,
  ): Promise<CodeActionResult> {
    const read = CodeTokenSignInSchema.safeParse(body);
    if (!read.success) {
      throw new BadRequestException(
        'CODE_TOKEN_INVALID',
        'A token sign-in names a server and a token.',
      );
    }
    return this.signIns.signInWithToken(read.data);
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
