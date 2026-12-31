import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import type { HomeAskOf } from '../../machines/machines.types';
import { HomeAsks } from '../../machines/services/home-asks.service';
import { callerKey } from '../../teams/utils/caller-key';
import type { McpTool, McpToolResult } from '../mcp.types';
import { HOME_TOOLS } from '../tools/home-gate';
import { MCP_TOOLS } from '../tools/mcp-tools';

const SAID_KEPT = 200;

/** Answers here the tools a chat of this Geniro calls on the machine it runs on. */
@Injectable()
export class HomeToolsService implements OnModuleInit {
  /** By `once`: a call whose answer was lost is asked again under the same one. */
  private readonly said = new Map<string, Promise<McpToolResult>>();

  constructor(
    @Inject(MCP_TOOLS) private readonly tools: readonly McpTool[],
    private readonly home: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.home.answers('tool', (runId, ask) => this.once(runId, ask));
  }

  private once(runId: string, ask: HomeAskOf<'tool'>): Promise<McpToolResult> {
    if (ask.once === undefined) {
      return this.call(runId, ask);
    }
    const said = this.said.get(ask.once) ?? this.call(runId, ask);
    this.said.set(ask.once, said);
    if (this.said.size > SAID_KEPT) {
      this.said.delete(this.said.keys().next().value!);
    }
    return said;
  }

  private call(
    runId: string,
    { name, args, memberId, conversationId, late }: HomeAskOf<'tool'>,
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
      late,
      whileCancellable: (call) => call(new AbortController().signal),
    });
  }
}
