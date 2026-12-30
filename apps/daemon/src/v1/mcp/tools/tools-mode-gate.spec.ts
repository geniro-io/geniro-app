import { describe, expect, it, vi } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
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
    const mode = new GeniroToolsModeService();
    const inner = tool();
    const gated = gatedForToolsMode(inner, mode);

    expect(gated.list(LIST)).toEqual([]);
    expect(gated.names()).toEqual(['list_tasks']);
    expect(gated.handles('list_tasks')).toBe(true);
    await gated.call('list_tasks', {}, { ...LIST } as McpCallContext);
    expect(inner.call).toHaveBeenCalledOnce();

    mode.set('classic');
    expect(gated.list(LIST)).toEqual([LISTING]);
  });

  it.each(['call_agent', 'message_agent', 'await_agent'])(
    'lists the team call tool %s on code as on classic',
    (name) => {
      const mode = new GeniroToolsModeService();
      const listing = { name, description: `${name}.`, inputSchema: {} };
      const gated = gatedForToolsMode(toolNamed(name), mode);

      expect(gated.list(LIST)).toEqual([listing]);
      mode.set('classic');
      expect(gated.list(LIST)).toEqual([listing]);
    },
  );

  it('lists by the pick of the Mac a chat was started from, whatever was picked here', () => {
    const mode = new GeniroToolsModeService();
    mode.set('code');
    mode.useHomes((runId) =>
      runId === 'theirs'
        ? { mode: 'classic', bridges: { files: true, shell: true } }
        : null,
    );
    const gated = gatedForToolsMode(tool(), mode);

    expect(gated.list({ ...LIST, runId: 'theirs' })).toEqual([LISTING]);
    expect(gated.list(LIST)).toEqual([]);
  });

  it('keeps a tool that mixes a team call tool with another name off the code listing', () => {
    const mode = new GeniroToolsModeService();
    const gated = gatedForToolsMode(
      toolNamed('call_agent', 'answer_agent'),
      mode,
    );

    expect(gated.list(LIST)).toEqual([]);
  });
});
