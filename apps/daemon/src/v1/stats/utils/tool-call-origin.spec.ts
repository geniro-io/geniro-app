import { describe, expect, it } from 'vitest';

import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { journaledOrigin, toolCallOrigin } from './tool-call-origin';

const adapters = {
  all: () =>
    new Map([
      [
        'claude',
        {
          isCodeModeCall: (id: string) => id.startsWith('toolu_cc_'),
        } as unknown as AgentAdapter,
      ],
      ['codex', { isCodeModeCall: () => false } as unknown as AgentAdapter],
    ]),
} as unknown as AgentAdapterRegistry;

describe('toolCallOrigin', () => {
  it("names a sub-agent's call a sub-agent's, whatever its id looks like", () => {
    expect(toolCallOrigin(adapters, 'claude', 'exec-1#0', 'toolu_task')).toBe(
      'subagent',
    );
    expect(toolCallOrigin(adapters, 'claude', 'toolu_cc_1', 'toolu_task')).toBe(
      'subagent',
    );
  });

  it("names a Geniro script's call by its row id, for any agent", () => {
    expect(toolCallOrigin(adapters, 'codex', 'exec-1#3', null)).toBe('script');
    expect(toolCallOrigin(adapters, null, 'exec-1#3', null)).toBe('script');
  });

  it("names a call of the CLI's own code mode only when that agent's adapter says so", () => {
    expect(toolCallOrigin(adapters, 'claude', 'toolu_cc_1', null)).toBe(
      'cliScript',
    );
    expect(toolCallOrigin(adapters, 'codex', 'toolu_cc_1', null)).toBe(
      'direct',
    );
    expect(toolCallOrigin(adapters, null, 'toolu_cc_1', null)).toBe('direct');
    expect(toolCallOrigin(adapters, 'grok', 'toolu_cc_1', null)).toBe('direct');
  });

  it('journals only the script origins', () => {
    expect(journaledOrigin('script')).toBe('script');
    expect(journaledOrigin('cliScript')).toBe('cliScript');
    expect(journaledOrigin('direct')).toBeNull();
    expect(journaledOrigin('subagent')).toBeNull();
  });
});
