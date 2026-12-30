import { vi } from 'vitest';

import type { CodeAccountService } from '../../agents/services/code-account.service';
import type { ManagedCommandResult } from '../../agents/utils/managed-command';
import type { CodeToolName } from '../code-accounts.types';
import { CodeAccountsService } from '../services/code-accounts.service';
import { CodeSignInService } from '../services/code-sign-in.service';
import {
  type CodeToolRunOptions,
  CodeToolsService,
} from '../services/code-tools.service';
import type { GithubAccountService } from '../services/github-account.service';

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

/** The list and the sign-in over `tools`, with no account chosen anywhere. */
export function fakeAccounts(tools: CodeToolsService): {
  accounts: CodeAccountsService;
  github: GithubAccountService;
  signIns: CodeSignInService;
  prepared: string[];
} {
  const prepared: string[] = [];
  const github = {
    defaultLogin: async () => null,
    keepsInFile: async () => false,
    forgetAccess: () => undefined,
    prepare: async (login: string) => {
      prepared.push(login);
      return { login, folder: `/data/${login}`, problem: null };
    },
  } as unknown as GithubAccountService;
  const accounts = new CodeAccountsService(
    tools,
    github,
    {} as CodeAccountService,
  );
  return {
    accounts,
    github,
    signIns: new CodeSignInService(tools, accounts, github),
    prepared,
  };
}
