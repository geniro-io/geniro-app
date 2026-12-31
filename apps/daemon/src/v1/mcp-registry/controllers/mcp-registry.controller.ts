import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  AccountConnectionsDto,
  AccountConnectionsQueryDto,
  AccountConnectionSwitchDto,
  McpDiscoveredListDto,
  McpDiscoverRequestDto,
  McpMatchingCopiesDto,
  McpMatchingCopiesRequestDto,
  McpMoveRequestDto,
  McpMoveResultDto,
  McpOAuthClientRequestDto,
  McpProjectDisabledDto,
  McpProjectDisabledRequestDto,
  McpRegistryListDto,
  McpRegistryOverviewDto,
  McpRegistryServerDto,
  McpServerAddRequestDto,
  McpServerAddToProjectRequestDto,
  McpServerApproveRequestDto,
  McpServerCopyRequestDto,
  McpServerEditRequestDto,
  McpServerEnabledRequestDto,
  McpServerMoveRequestDto,
  McpServerRemovedDto,
  McpServerSecretsRequestDto,
  McpSignInStartDto,
  McpSignInStateDto,
  TrackerConnectedDto,
  TrackerKindParamDto,
} from '../dto/mcp-registry.dto';
import type {
  AccountConnectionsList,
  McpDiscoveredList,
  McpMatchingCopies,
  McpMoveResult,
  McpRegistryOverview,
  McpRegistryServer,
  McpSignInStart,
  McpSignInState,
} from '../mcp-registry.types';
import { AccountConnectionsListService } from '../services/account-connections-list.service';
import { McpDiscoveryService } from '../services/mcp-discovery.service';
import { McpOAuthService } from '../services/mcp-oauth.service';
import { McpRegistryService } from '../services/mcp-registry.service';

/**
 * Geniro's own MCP server list. `:scope` is `global` or a project id. Adding,
 * editing and setting a server's keys are the Mac's alone (they take secret
 * values); the list, switches, moves and Copy key are open to paired devices.
 */
@Controller('v1/mcp-registry')
@ApiTags('mcp-registry')
@ApiBearerAuth()
export class McpRegistryController {
  constructor(
    private readonly registry: McpRegistryService,
    private readonly discovery: McpDiscoveryService,
    private readonly oauth: McpOAuthService,
    private readonly accounts: AccountConnectionsListService,
  ) {}

  @Get('servers')
  @ApiOperation({ operationId: 'listMcpRegistryServers' })
  @ApiQuery({ name: 'projectId', required: false, type: String })
  @ZodResponse({ status: 200, type: McpRegistryListDto })
  list(@Query('projectId') projectId?: string) {
    return this.registry.list(projectId || null);
  }

  /** Every place's servers at once; reads files and the Keychain, never a server. */
  @Get('overview')
  @ApiOperation({ operationId: 'getMcpRegistryOverview' })
  @ZodResponse({ status: 200, type: McpRegistryOverviewDto })
  overview(): Promise<McpRegistryOverview> {
    return this.registry.overview();
  }

  @Post('servers')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'addMcpRegistryServer' })
  @ZodResponse({ status: 201, type: McpRegistryServerDto })
  add(@Body() body: McpServerAddRequestDto): Promise<McpRegistryServer> {
    const { name, projectId, ...input } = body;
    return this.registry.add(projectId, name, input);
  }

  /** Adds the tracker's global connection unless there is one; its row starts the sign-in. */
  @Post('trackers/:kind/connect')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'connectIssueTracker' })
  @ZodResponse({ status: 200, type: TrackerConnectedDto })
  connectTracker(
    @Param() { kind }: TrackerKindParamDto,
  ): Promise<{ name: string }> {
    return this.registry.connectTracker(kind);
  }

  @Put('servers/:scope/:name')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'editMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  edit(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerEditRequestDto,
  ): Promise<McpRegistryServer> {
    const { baseHash, ...input } = body;
    return this.registry.edit(projectOf(scope), name, baseHash, input);
  }

  @Delete('servers/:scope/:name')
  @ApiOperation({ operationId: 'removeMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpServerRemovedDto })
  async remove(
    @Param('scope') scope: string,
    @Param('name') name: string,
  ): Promise<{ removed: boolean }> {
    return { removed: await this.registry.remove(projectOf(scope), name) };
  }

  @Post('servers/:scope/:name/approve')
  @HttpCode(200)
  @ApiOperation({ operationId: 'approveMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  approve(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerApproveRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.approve(projectOf(scope), name, body.hash);
  }

  /** Into a project, or to the global list, with its keys and approval. */
  @Post('servers/:scope/:name/move')
  @HttpCode(200)
  @ApiOperation({ operationId: 'moveMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  moveServer(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerMoveRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.moveServer(projectOf(scope), name, body.projectId);
  }

  /** A project's own server written from this one, with its own keys. */
  @Post('servers/:scope/:name/add-to-project')
  @HttpCode(200)
  @ApiOperation({ operationId: 'addMcpRegistryServerToProject' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  addToProject(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerAddToProjectRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.addToProject(
      projectOf(scope),
      name,
      body.projectId,
      body.keepKeys,
    );
  }

  /** On or off for every agent; the file's approval is kept. */
  @Put('servers/:scope/:name/enabled')
  @ApiOperation({ operationId: 'setMcpRegistryServerEnabled' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  setEnabled(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerEnabledRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.setEnabled(projectOf(scope), name, body.enabled);
  }

  /** One CLI copy of the server: on or off on Geniro's turns, or no longer its copy. */
  @Put('servers/:scope/:name/copies')
  @ApiOperation({ operationId: 'setMcpRegistryServerCopy' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  setCopy(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerCopyRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.setCopy(projectOf(scope), name, body.copy, body.on);
  }

  /** New values for keys its file already names, into the Keychain; then a check with them. */
  @Put('servers/:scope/:name/secrets')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'setMcpRegistryServerSecrets' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  setSecrets(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpServerSecretsRequestDto,
  ): Promise<McpRegistryServer> {
    return this.registry.setSecrets(projectOf(scope), name, body);
  }

  @Post('servers/:scope/:name/copy-secrets')
  @HttpCode(200)
  @ApiOperation({ operationId: 'copyMcpRegistryServerSecrets' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  copySecrets(
    @Param('scope') scope: string,
    @Param('name') name: string,
  ): Promise<McpRegistryServer> {
    return this.registry.copySecrets(projectOf(scope), name);
  }

  /** Connect and list what the server offers: an outbound call on the user's press. */
  @Post('servers/:scope/:name/check')
  @HttpCode(200)
  @ApiOperation({ operationId: 'checkMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  check(
    @Param('scope') scope: string,
    @Param('name') name: string,
  ): Promise<McpRegistryServer> {
    return this.registry.check(projectOf(scope), name, { press: true });
  }

  /** Start Geniro's own sign-in: the answer names the page to open in the browser. */
  @Post('servers/:scope/:name/sign-in')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'signInMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpSignInStartDto })
  signIn(
    @Param('scope') scope: string,
    @Param('name') name: string,
  ): Promise<McpSignInStart> {
    return this.oauth.start(projectOf(scope), name);
  }

  @Get('sign-ins/:signInId')
  @ApiOperation({ operationId: 'getMcpSignIn' })
  @ZodResponse({ status: 200, type: McpSignInStateDto })
  signInState(@Param('signInId') signInId: string): McpSignInState {
    return this.oauth.status(signInId);
  }

  /** Stop a sign-in still waiting on the browser: a late return to its page signs nothing in. */
  @Delete('sign-ins/:signInId')
  @ApiOperation({ operationId: 'cancelMcpSignIn' })
  @ZodResponse({ status: 200, type: McpSignInStateDto })
  cancelSignIn(@Param('signInId') signInId: string): McpSignInState {
    this.oauth.cancel(signInId);
    return this.oauth.status(signInId);
  }

  @Post('servers/:scope/:name/sign-out')
  @HttpCode(200)
  @ApiOperation({ operationId: 'signOutMcpRegistryServer' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  async signOut(
    @Param('scope') scope: string,
    @Param('name') name: string,
  ): Promise<McpRegistryServer> {
    await this.oauth.signOut(projectOf(scope), name);
    return this.registry.get(projectOf(scope), name);
  }

  /** A client id (and secret) registered by hand, for a server that registers no client itself. */
  @Post('servers/:scope/:name/client')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'setMcpRegistryServerClient' })
  @ZodResponse({ status: 200, type: McpRegistryServerDto })
  async setClient(
    @Param('scope') scope: string,
    @Param('name') name: string,
    @Body() body: McpOAuthClientRequestDto,
  ): Promise<McpRegistryServer> {
    await this.oauth.setManualClient(
      projectOf(scope),
      name,
      body.clientId,
      body.clientSecret ?? null,
    );
    return this.registry.get(projectOf(scope), name);
  }

  @Post('discovered')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listDiscoveredMcpServers' })
  @ZodResponse({ status: 200, type: McpDiscoveredListDto })
  discovered(@Body() body: McpDiscoverRequestDto): Promise<McpDiscoveredList> {
    return this.discovery.list(body.profiles, body.only ?? null);
  }

  /** The CLI copies of a URL or command line, for Add's "switch off the copy" ticks. */
  @Post('matching-copies')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listMatchingMcpCopies' })
  @ZodResponse({ status: 200, type: McpMatchingCopiesDto })
  matchingCopies(
    @Body() body: McpMatchingCopiesRequestDto,
  ): Promise<McpMatchingCopies> {
    const { profiles, ...definition } = body;
    return this.registry.matchingCopies(profiles, definition);
  }

  @Post('move')
  @HttpCode(200)
  @ApiOperation({ operationId: 'moveDiscoveredMcpServers' })
  @ZodResponse({ status: 200, type: McpMoveResultDto })
  move(@Body() body: McpMoveRequestDto): Promise<McpMoveResult> {
    return this.registry.move(body.items, body.profiles);
  }

  /** The delete-project dialog's "move them to the global list instead". */
  @Post('projects/:projectId/to-global')
  @HttpCode(200)
  @ApiOperation({ operationId: 'moveProjectMcpServersToGlobal' })
  @ZodResponse({ status: 200, type: McpMoveResultDto })
  toGlobal(@Param('projectId') projectId: string): Promise<McpMoveResult> {
    return this.registry.moveProjectToGlobal(projectId);
  }

  /** What the agent apps' accounts bring, and which of it is off for every agent. */
  @Get('account-connections')
  @ApiOperation({ operationId: 'listAccountConnections' })
  @ZodResponse({ status: 200, type: AccountConnectionsDto })
  accountConnections(
    @Query() query: AccountConnectionsQueryDto,
  ): AccountConnectionsList {
    return this.accounts.list(query.refresh);
  }

  @Put('account-connections')
  @ApiOperation({ operationId: 'switchAccountConnection' })
  @ZodResponse({ status: 200, type: AccountConnectionsDto })
  switchAccountConnection(
    @Body() body: AccountConnectionSwitchDto,
  ): AccountConnectionsList {
    return this.accounts.set(body.agent, body.name, body.off);
  }

  @Put('projects/:projectId/disabled')
  @ApiOperation({ operationId: 'setProjectMcpRegistryDisabled' })
  @ZodResponse({ status: 200, type: McpProjectDisabledDto })
  async setProjectDisabled(
    @Param('projectId') projectId: string,
    @Body() body: McpProjectDisabledRequestDto,
  ): Promise<{ names: string[] }> {
    return {
      names: await this.registry.setProjectDisabled(projectId, body.names),
    };
  }
}

const projectOf = (scope: string): string | null =>
  scope === 'global' ? null : scope;
