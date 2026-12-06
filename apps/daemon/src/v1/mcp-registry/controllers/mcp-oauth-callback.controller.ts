import { Controller, Get, Logger, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';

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
    void reply
      .code(done.ok ? 200 : 400)
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header(
        'content-security-policy',
        "default-src 'none'; style-src 'unsafe-inline'",
      )
      .send(
        pageOf(done.ok ? 'Signed in' : 'Sign-in not finished', done.message),
      );
  }
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

function pageOf(title: string, message: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)} — Geniro</title><style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f6f4;color:#1d1d1b}@media(prefers-color-scheme:dark){body{background:#1b1b1a;color:#ececea}}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}</style></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`;
}
