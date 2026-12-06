import { describe, expect, it, vi } from 'vitest';

import type { McpCallContext, McpTool } from '../mcp.types';
import { gatedForToolsMode } from './tools-mode-gate';

const LISTING = { name: 'list_tasks', description: 'List.', inputSchema: {} };

function tool(): McpTool {
  return {
    names: () => ['list_tasks'],
    handles: (name) => name === 'list_tasks',
    list: () => [LISTING],
    call: vi.fn(() =>
      Promise.resolve({
        content: [{ type: 'text' as const, text: 'ok' }],
        isError: false,
      }),
    ),
  };
}

function toolNamed(...names: string[]): McpTool {
  return {
    names: () => names,
    handles: (name) => names.includes(name),
    list: () =>
      names.map((name) => ({ name, description: `${name}.`, inputSchema: {} })),
    call: vi.fn(() =>
      Promise.resolve({
        content: [{ type: 'text' as const, text: 'ok' }],
        isError: false,
      }),
    ),
  };
}

const LIST = { runId: 'r', memberId: 'm', conversationId: null };

describe('gatedForToolsMode', () => {
  it('lists the tool only on classic, and still serves a call by name on code', async () => {
    const mode = { mode: 'code' as 'code' | 'classic' };
    const inner = tool();
    const gated = gatedForToolsMode(inner, mode);

    expect(gated.list(LIST)).toEqual([]);
    expect(gated.names()).toEqual(['list_tasks']);
    expect(gated.handles('list_tasks')).toBe(true);
    await gated.call('list_tasks', {}, { ...LIST } as McpCallContext);
    expect(inner.call).toHaveBeenCalledOnce();

    mode.mode = 'classic';
    expect(gated.list(LIST)).toEqual([LISTING]);
  });

  it.each(['call_agent', 'message_agent', 'await_agent'])(
    'lists the team call tool %s on code as on classic',
    (name) => {
      const mode = { mode: 'code' as 'code' | 'classic' };
      const listing = { name, description: `${name}.`, inputSchema: {} };
      const gated = gatedForToolsMode(toolNamed(name), mode);

      expect(gated.list(LIST)).toEqual([listing]);
      mode.mode = 'classic';
      expect(gated.list(LIST)).toEqual([listing]);
    },
  );

  it('keeps a tool that mixes a team call tool with another name off the code listing', () => {
    const mode = { mode: 'code' as 'code' | 'classic' };
    const gated = gatedForToolsMode(
      toolNamed('call_agent', 'answer_agent'),
      mode,
    );

    expect(gated.list(LIST)).toEqual([]);
  });
});
