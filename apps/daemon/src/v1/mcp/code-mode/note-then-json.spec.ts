import { describe, expect, it } from 'vitest';

import type { McpCallContext, McpTool } from '../mcp.types';
import { BoardTools } from '../tools/board/board.tools';
import { CheckMcpServerTool } from '../tools/check-mcp-server/check-mcp-server.tool';
import { ListThreadsTool } from '../tools/list-threads/list-threads.tool';
import { ReadCommandCenterTool } from '../tools/read-command-center/read-command-center.tool';
import { ReadMcpServersTool } from '../tools/read-mcp-servers/read-mcp-servers.tool';
import { ReadSettingsTool } from '../tools/read-settings/read-settings.tool';
import { ReadTeamsTool } from '../tools/read-teams/read-teams.tool';
import { SearchChatsTool } from '../tools/search-chats/search-chats.tool';
import { readScriptResult } from './script-result';

const CONTEXT = {
  runId: 'r1',
  memberId: null,
  conversationId: null,
} as unknown as McpCallContext;

const fake = <T>(value: unknown): T => value as T;

const PRODUCERS: [string, McpTool, Record<string, unknown>][] = [
  [
    'list_tasks',
    new BoardTools(
      fake({
        call: () =>
          Promise.resolve({
            text: '1 card matches.\n\n[{"key":"A-1"}]',
            isError: false,
          }),
      }),
    ),
    {},
  ],
  [
    'search_chats',
    new SearchChatsTool(fake({ search: () => Promise.resolve({ hits: [] }) })),
    { query: 'login' },
  ],
  [
    'list_threads',
    new ListThreadsTool(
      fake({
        senderTarget: () => Promise.resolve({}),
        listThreads: () => Promise.resolve({ threads: [] }),
      }),
      fake({}),
    ),
    {},
  ],
  [
    'read_command_center',
    new ReadCommandCenterTool(
      fake({}),
      fake({ read: () => Promise.resolve({ threads: [] }) }),
    ),
    {},
  ],
  [
    'read_settings',
    new ReadSettingsTool(
      fake({ canPropose: () => true }),
      fake({
        read: () => ({
          revision: 1,
          settings: {
            runConfigs: [],
            configProfiles: [],
            lessons: { reflector: null, checker: null },
          },
        }),
      }),
    ),
    {},
  ],
  [
    'check_mcp_server',
    new CheckMcpServerTool(
      fake({
        check: () =>
          Promise.resolve({
            ok: true,
            server: {
              name: 'x',
              status: 'ready',
              tools: 1,
              problem: null,
              onlyThroughCliCopy: [],
            },
          }),
      }),
    ),
    { name: 'x' },
  ],
  [
    'read_mcp_servers',
    new ReadMcpServersTool(
      fake({
        read: () =>
          Promise.resolve({ ok: true, list: { project: null, servers: [] } }),
      }),
    ),
    {},
  ],
  [
    'read_teams',
    new ReadTeamsTool(
      fake({ canPropose: () => true }),
      fake({
        list: () =>
          Promise.resolve([
            {
              slug: 'dev',
              name: 'Dev',
              description: '',
              memberCount: 1,
              stageCount: 0,
              agentCounts: {},
            },
          ]),
      }),
      fake({}),
      fake({}),
    ),
    {},
  ],
];

describe('an answer of a note and then JSON', () => {
  it.each(PRODUCERS)(
    'gives a script the document of %s',
    async (name, tool, args) => {
      const result = await tool.call(name, args, CONTEXT);

      expect(result.isError).toBe(false);
      const { value, note } = readScriptResult(
        result.content[0]!.text,
        result.noteThenJson,
      );
      expect(typeof value).toBe('object');
      expect(note).not.toBeNull();
    },
  );
});
