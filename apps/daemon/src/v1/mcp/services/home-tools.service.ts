import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import type { HomeAskOf } from '../../machines/machines.types';
import { HomeAsks } from '../../machines/services/home-asks.service';
import { callerKey } from '../../teams/utils/caller-key';
import type { McpTool, McpToolResult } from '../mcp.types';
import { HOME_TOOLS } from '../tools/home-gate';
import { MCP_TOOLS } from '../tools/mcp-tools';

/** Answers here the tools a chat of this Geniro calls on the machine it runs on. */
@Injectable()
export class HomeToolsService implements OnModuleInit {
  constructor(
    @Inject(MCP_TOOLS) private readonly tools: readonly McpTool[],
    private readonly home: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.home.answers('tool', (runId, ask) => this.call(runId, ask));
  }

  private call(
    runId: string,
    { name, args, memberId, conversationId, late, once }: HomeAskOf<'tool'>,
  ): Promise<McpToolResult> {
    const tool = HOME_TOOLS.has(name)
      ? this.tools.find((candidate) => candidate.handles(name))
      : undefined;
    if (tool === undefined) {
      throw new BadRequestException(
        'NOT_A_HOME_TOOL',
        `${name} is not asked of the Mac`,
      );
    }
    return tool.call(name, args, {
      runId,
      memberId,
      conversationId,
      caller: callerKey(memberId, conversationId),
      requestId: 0,
      remote: false,
      offeredThere: true,
      late: late === undefined ? undefined : new Date(Date.now() - late),
      once,
      whileCancellable: (call) => call(new AbortController().signal),
    });
  }
}
