import { vi } from 'vitest';

import type { ManagedCommandResult } from '../../agents/utils/managed-command';
import type { CodeToolName } from '../code-accounts.types';
import {
  type CodeToolRunOptions,
  CodeToolsService,
} from '../services/code-tools.service';

export interface ToolCall extends CodeToolRunOptions {
  tool: CodeToolName;
  line: string;
}

/** What a stand-in `gh` or `glab` does for one command; undefined leaves it to the next rule. */
type Answer = (
  call: ToolCall,
) =>
  | Partial<ManagedCommandResult>
  | Promise<Partial<ManagedCommandResult>>
  | undefined;

/** The tools service with nothing spawned: every command is answered by the first rule that knows it. */
export function fakeTools(...answers: Answer[]): {
  tools: CodeToolsService;
  calls: ToolCall[];
} {
  const calls: ToolCall[] = [];
  const tools = new CodeToolsService(() => {
    throw new Error('nothing is spawned here');
  });
  vi.spyOn(tools, 'describe').mockResolvedValue({
    state: 'ready',
    canInstall: true,
    installing: false,
    installError: null,
  });
  vi.spyOn(tools, 'run').mockImplementation(async (tool, args, options) => {
    const call = { tool, line: args.join(' '), ...options };
    calls.push(call);
    for (const answer of answers) {
      const result = answer(call);
      if (result !== undefined) {
        return {
          code: 0,
          stdout: '',
          stderr: '',
          timedOut: false,
          ...(await result),
        };
      }
    }
    throw new Error(`no answer for ${tool} ${call.line}`);
  });
  return { tools, calls };
}
