import { Controller, Delete, Get, Param, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { McpGatewayEndpointService } from '../services/mcp-gateway-endpoint.service';
import { McpServerService } from '../services/mcp-server.service';

/**
 * Routes for the per-run MCP endpoint (`/v1/mcp/<runId>/<callerNodeId>`, and
 * `/v1/mcp/<runId>/<callerNodeId>/<conversationId>` for a turn answering a
 * call — the conversation is part of WHO calls, see `utils/caller-key.ts`).
 * Route + delegation only — the whole MCP protocol (SDK server, transport,
 * tool dispatch, in-protocol error mapping) lives in McpServerService.
 *
 * Kept OUT of the OpenAPI document: this is a JSON-RPC channel spoken by
 * caller agents over a per-member token, not a REST resource the renderer's
 * generated client should ever see. Its payloads are the MCP wire protocol and
 * its handlers write through `@Res()`, so there is no response shape for
 * swagger to describe either.
 */
@ApiExcludeController()
@Controller('v1/mcp')
export class McpController {
  constructor(
    private readonly mcpServer: McpServerService,
    private readonly gateway: McpGatewayEndpointService,
  ) {}

  /**
   * One of Geniro's registry servers for this member (`geniro_<name>`). The
   * member's call token opens it, as it opens the member's own endpoint (the
   * guard binds the first two segments).
   */
  @Post(':runId/:memberId/servers/:serverName')
  async handleGateway(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('serverName') serverName: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.gateway.handlePost(runId, memberId, serverName, req, reply);
  }

  /** GET on a gateway server — 405, on the member route's terms. */
  @Get(':runId/:memberId/servers/:serverName')
  getGatewayNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }

  /** DELETE on a gateway server — 405, on the member route's terms. */
  @Delete(':runId/:memberId/servers/:serverName')
  deleteGatewayNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }

  @Post(':runId/:memberId')
  async handle(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.mcpServer.handlePost(runId, memberId, req, reply);
  }

  /**
   * The same endpoint for one CONVERSATION of the member — what every turn that
   * answers a call is handed, so the calls it makes are owned by that call's
   * conversation rather than by the member. The per-member call token opens it
   * exactly as it opens the member's own route (the guard binds the first two
   * segments).
   */
  @Post(':runId/:memberId/:conversationId')
  async handleConversation(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('conversationId') conversationId: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.mcpServer.handlePost(
      runId,
      memberId,
      req,
      reply,
      conversationId,
    );
  }

  /**
   * GET (a server-initiated SSE stream) is 405: a stateless streamable-http
   * server has none. Declared as its OWN handler — a single method stacking
   * `@Get`+`@Delete` keeps only the last-applied decorator's route (Nest
   * overwrites the `method` metadata), so DELETE would escape to the global
   * filter. `@All` is worse — it re-registers POST and trips Fastify's
   * duplicate-route check.
   */
  @Get(':runId/:memberId')
  getNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }

  /** DELETE (session teardown) is 405 — a stateless server has no session. */
  @Delete(':runId/:memberId')
  deleteNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }

  /** GET on a conversation's endpoint — 405, on the member route's terms. */
  @Get(':runId/:memberId/:conversationId')
  getConversationNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }

  /** DELETE on a conversation's endpoint — 405, on the member route's terms. */
  @Delete(':runId/:memberId/:conversationId')
  deleteConversationNotAllowed(@Res() reply: FastifyReply): void {
    this.mcpServer.methodNotAllowed(reply);
  }
}
