import { describe, expect, it } from 'vitest';

import { readGrokLaunchInput, tagSubagentLaunch } from './grok-subagent.utils';

function sessionUpdate(update: Record<string, unknown>): unknown {
  return {
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: 's-1', update },
  };
}

const BRIEF = { prompt: 'Survey the repo', description: 'Survey' };

describe('tagSubagentLaunch', () => {
  it('marks a tool call whose input is a brief and a description, with no command (documented shape)', () => {
    expect(
      tagSubagentLaunch(
        sessionUpdate({
          sessionUpdate: 'tool_call',
          toolCallId: 'sub-1',
          status: 'pending',
          rawInput: BRIEF,
        }),
      ),
    ).toEqual(
      sessionUpdate({
        sessionUpdate: 'tool_call',
        toolCallId: 'sub-1',
        status: 'pending',
        rawInput: { ...BRIEF, _toolName: 'spawn_subagent' },
      }),
    );
  });

  it('marks a tool call whose _meta names spawn_subagent, wherever it sits (documented shape)', () => {
    expect(
      tagSubagentLaunch(
        sessionUpdate({
          sessionUpdate: 'tool_call',
          toolCallId: 'sub-2',
          rawInput: { command: 'ls' },
          _meta: { grok: { tool: { name: 'spawn_subagent' } } },
        }),
      ),
    ).toEqual(
      sessionUpdate({
        sessionUpdate: 'tool_call',
        toolCallId: 'sub-2',
        rawInput: { command: 'ls', _toolName: 'spawn_subagent' },
        _meta: { grok: { tool: { name: 'spawn_subagent' } } },
      }),
    );
  });

  it('leaves an ordinary tool call with a command alone (documented shape)', () => {
    const frame = sessionUpdate({
      sessionUpdate: 'tool_call',
      toolCallId: 't-1',
      rawInput: { command: 'ls' },
    });
    expect(tagSubagentLaunch(frame)).toBe(frame);
  });

  it('leaves a tool_call_update and every other frame alone (documented shape)', () => {
    const update = sessionUpdate({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'sub-1',
      status: 'completed',
      rawInput: BRIEF,
    });
    const message = sessionUpdate({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'done' },
      rawInput: BRIEF,
    });
    expect(tagSubagentLaunch(update)).toBe(update);
    expect(tagSubagentLaunch(message)).toBe(message);
  });
});

describe('readGrokLaunchInput', () => {
  it('reads the label from the description and the brief from the prompt (documented shape)', () => {
    expect(readGrokLaunchInput(BRIEF)).toEqual({
      label: 'Survey',
      prompt: 'Survey the repo',
    });
  });

  it('reads whichever of the two the input carries (documented shape)', () => {
    expect(readGrokLaunchInput({ prompt: 'Survey the repo' })).toEqual({
      label: null,
      prompt: 'Survey the repo',
    });
  });

  it('answers null for an input with neither, or none at all (documented shape)', () => {
    expect(readGrokLaunchInput({ command: 'ls' })).toBeNull();
    expect(readGrokLaunchInput(null)).toBeNull();
    expect(readGrokLaunchInput('Survey')).toBeNull();
  });
});
