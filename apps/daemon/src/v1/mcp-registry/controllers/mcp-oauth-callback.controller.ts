import { Controller, Get, Logger, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';

import { sendSignInReturnPage } from '../../../utils/sign-in-return-page';
import { McpOAuthCallbackQueryDto } from '../dto/mcp-registry.dto';
import { McpOAuthService } from '../services/mcp-oauth.service';
import { McpRegistryService } from '../services/mcp-registry.service';

/**
 * Where the user's browser returns from an MCP server's sign-in page. Public
 * (the browser holds no token): the single-use `state` a signed-in request
 * started is the credential, and nothing else is answered here.
 */
@Controller('v1/mcp/oauth')
@ApiExcludeController()
export class McpOAuthCallbackController {
  private readonly logger = new Logger(McpOAuthCallbackController.name);

  constructor(
    private readonly oauth: McpOAuthService,
    private readonly registry: McpRegistryService,
  ) {}

  @Get('callback')
  async callback(
    @Query() query: McpOAuthCallbackQueryDto,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const done = await this.oauth.complete(query);
    if (done.ok && done.server !== null) {
      const { projectId, name } = done.server;
      void this.registry
        .checkAfterSignIn(projectId, name)
        .catch((error: unknown) =>
          this.logger.warn(
            `could not reach MCP server ${name} after its sign-in: ${String(error)}`,
          ),
        );
    }
    sendSignInReturnPage(reply, {
      ok: done.ok,
      title: done.ok ? 'Signed in' : 'Sign-in not finished',
      message: done.message,
    });
  }
}
