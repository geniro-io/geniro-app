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
  McpDiscoveredListDto,
  McpDiscoverRequestDto,
  McpMoveRequestDto,
  McpMoveResultDto,
  McpProjectDisabledDto,
  McpProjectDisabledRequestDto,
  McpRegistryListDto,
  McpRegistryServerDto,
  McpServerAddRequestDto,
  McpServerApproveRequestDto,
  McpServerEditRequestDto,
  McpServerRemovedDto,
} from '../dto/mcp-registry.dto';
import type {
  McpDiscoveredList,
  McpMoveResult,
  McpRegistryServer,
} from '../mcp-registry.types';
import { McpDiscoveryService } from '../services/mcp-discovery.service';
import { McpRegistryService } from '../services/mcp-registry.service';

/**
 * Geniro's own MCP server list. `:scope` is `global` or a project id. Adding a
 * server or editing one is the Mac's alone (both take secret values); the list, switches,
 * moves and Copy key are open to paired devices.
 */
@Controller('v1/mcp-registry')
@ApiTags('mcp-registry')
@ApiBearerAuth()
export class McpRegistryController {
  constructor(
    private readonly registry: McpRegistryService,
    private readonly discovery: McpDiscoveryService,
  ) {}

  @Get('servers')
  @ApiOperation({ operationId: 'listMcpRegistryServers' })
  @ApiQuery({ name: 'projectId', required: false, type: String })
  @ZodResponse({ status: 200, type: McpRegistryListDto })
  list(@Query('projectId') projectId?: string) {
    return this.registry.list(projectId || null);
  }

  @Post('servers')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'addMcpRegistryServer' })
  @ZodResponse({ status: 201, type: McpRegistryServerDto })
  add(@Body() body: McpServerAddRequestDto): Promise<McpRegistryServer> {
    const { name, projectId, ...input } = body;
    return this.registry.add(projectId, name, input);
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
    return this.registry.check(projectOf(scope), name);
  }

  @Post('discovered')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listDiscoveredMcpServers' })
  @ZodResponse({ status: 200, type: McpDiscoveredListDto })
  discovered(@Body() body: McpDiscoverRequestDto): Promise<McpDiscoveredList> {
    return this.discovery.list(body.profiles);
  }

  @Post('move')
  @HttpCode(200)
  @ApiOperation({ operationId: 'moveDiscoveredMcpServers' })
  @ZodResponse({ status: 200, type: McpMoveResultDto })
  move(@Body() body: McpMoveRequestDto): Promise<McpMoveResult> {
    return this.registry.move(body.keys, body.toGlobal ?? false, body.profiles);
  }

  /** The delete-project dialog's "move them to the global list instead". */
  @Post('projects/:projectId/to-global')
  @HttpCode(200)
  @ApiOperation({ operationId: 'moveProjectMcpServersToGlobal' })
  @ZodResponse({ status: 200, type: McpMoveResultDto })
  toGlobal(@Param('projectId') projectId: string): Promise<McpMoveResult> {
    return this.registry.moveProjectToGlobal(projectId);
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
