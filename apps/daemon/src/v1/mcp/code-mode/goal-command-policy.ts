import { Injectable, Optional } from '@nestjs/common';

import { ChatGrants } from '../../agents/services/chat-grants';
import {
  CodeModeBroker,
  type CodeModeCallerPolicy,
} from '../../agents/services/code-mode.broker';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { McpCallContext } from '../mcp.types';
import { cliRulesOf, judgeAction } from './action-judge';

/** Whether an agent's check command may run at once, needs the user's card, or is refused. */
export type GoalCommandVerdict =
  { kind: 'allow' } | { kind: 'card' } | { kind: 'deny'; reason: string };

/**
 * May an agent's command run as a goal's check? Asked of the caller's own turn
 * when it sets the command, by the same rules as `sh.run`: `auto`, a grant and
 * an allow rule of the CLI let it run, a deny rule or hook of the CLI refuses
 * it. What the approval mode alone would refuse — planning, a read-only run,
 * Codex outside `auto` — and rules nobody can read go to the user instead: a
 * check runs in Geniro on the user's word, not in the agent's shell.
 */
@Injectable()
export class GoalCommandPolicy {
  constructor(
    private readonly codeMode: CodeModeBroker,
    private readonly processes: ProcessRegistry,
    @Optional() private readonly grants?: ChatGrants,
  ) {}

  async judge(
    context: Pick<
      McpCallContext,
      'runId' | 'memberId' | 'caller' | 'requestId' | 'gone'
    >,
    command: string,
    folder: string,
  ): Promise<GoalCommandVerdict> {
    const policy = this.codeMode
      .sinkFor(context.runId, context.memberId)
      ?.policy(context.caller);
    if (policy === undefined) {
      return { kind: 'card' };
    }
    const byMode = refusedByMode(policy);
    const verdict = await judgeAction({
      action: { class: 'command', command, cwd: folder },
      toolInput: { command },
      // Asked as if the mode only asked: the CLI's own rules and hooks are still heard.
      policy: {
        mode: byMode ? 'ask' : policy.mode,
        readOnly: false,
        shellRefusal: null,
      },
      rules: () => cliRulesOf(policy),
      hooks: (action) =>
        policy.place === null
          ? Promise.resolve([])
          : policy.adapter.readScriptHooks(policy.place, action),
      granted: this.grants?.allowsCommand(context.runId, command) ?? false,
      hostDecision: null,
      run: {
        runId: context.runId,
        callId: `goal-check:${String(context.requestId)}`,
        processes: this.processes,
        signal: context.gone ?? new AbortController().signal,
      },
    });
    if (verdict.kind === 'deny') {
      return verdict;
    }
    return verdict.kind === 'allow' && !byMode
      ? { kind: 'allow' }
      : { kind: 'card' };
  }
}

function refusedByMode(policy: CodeModeCallerPolicy): boolean {
  return (
    policy.readOnly ||
    policy.mode === 'plan' ||
    policy.adapter.scriptShellRefusal(policy.mode) !== null
  );
}
