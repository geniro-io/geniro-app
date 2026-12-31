import { BaseException } from '@packages/common';

import {
  HOST_ATTACH_TASK_TOOL,
  HOST_BOARD_TOOLS,
  HOST_DETACH_TASK_TOOL,
  HOST_LIST_SCHEDULES_TOOL,
  HOST_LIST_THREADS_TOOL,
  HOST_PLAN_EPIC_TOOL,
  HOST_READ_CHAT_CONTEXT_TOOL,
  HOST_READ_SETTINGS_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
  HOST_SEARCH_CHATS_TOOL,
} from '../../agents/chat.types';
import type { HomeAsks } from '../../machines/services/home-asks.service';
import type { KeptReports } from '../../machines/services/kept-reports.service';
import type { McpTool, McpToolResult } from '../mcp.types';

/**
 * The tools about the board and its initiatives, the other threads, the saved
 * chats, the settings, teams and schedules of the Geniro a chat was started from. None writes a row of the chat that calls it:
 * its rows are written where it runs. `message_thread` does, so it asks by
 * itself (`ThreadDeliveryService.send`).
 */
export const HOME_TOOLS: ReadonlySet<string> = new Set([
  ...HOST_BOARD_TOOLS,
  HOST_ATTACH_TASK_TOOL,
  HOST_DETACH_TASK_TOOL,
  HOST_LIST_THREADS_TOOL,
  HOST_SEARCH_CHATS_TOOL,
  HOST_READ_CHAT_CONTEXT_TOOL,
  HOST_READ_SETTINGS_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_LIST_SCHEDULES_TOOL,
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
]);

export type AsksHome = Pick<HomeAsks, 'isAway' | 'ask'> & {
  /** What an agent says of its card, kept while that Geniro is away. */
  report: KeptReports['send'];
};

/** Has a call of such a tool answered where the chat was started. */
export function askedAtHome(tool: McpTool, home: AsksHome): McpTool {
  if (!tool.names().some((name) => HOME_TOOLS.has(name))) {
    return tool;
  }
  return {
    names: () => tool.names(),
    handles: (name) => tool.handles(name),
    list: (context) => tool.list(context),
    indexHint: (name) => tool.indexHint?.(name) ?? null,
    call: async (name, args, context): Promise<McpToolResult> => {
      const { runId, memberId, conversationId } = context;
      if (!home.isAway(runId)) {
        return tool.call(name, args, context);
      }
      try {
        const ask = {
          kind: 'tool' as const,
          name,
          args,
          memberId,
          conversationId,
        };
        return await (name === 'update_task'
          ? home.report(runId, ask)
          : home.ask(runId, ask));
      } catch (error) {
        const refused = error instanceof BaseException;
        return {
          content: [
            {
              type: 'text',
              text: refused
                ? `${error.errorCode}: ${error.message}`
                : `${name} failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
          ...(refused ? {} : { failure: 'internal' as const }),
        };
      }
    },
  };
}
