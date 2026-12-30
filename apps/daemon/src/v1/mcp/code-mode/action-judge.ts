import { realpath } from 'node:fs/promises';

import type {
  ScriptHook,
  ScriptHookedAction,
  ScriptPermissionRule,
  ScriptPermissionRules,
} from '../../agents/adapters/adapter.types';
import type { CodeModeCallerPolicy } from '../../agents/services/code-mode.broker';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import { currentRunOwner } from '../../agents/services/run-process-attribution.service';
import { runTagEnv } from '../../agents/utils/run-process-scan';
import {
  decideScriptAction,
  type ScriptAction,
  type ScriptHookVerdict,
  type ScriptVerdict,
} from '../../agents/utils/script-action-policy';
import { runScriptHooks } from '../../agents/utils/script-hooks';

/** `unread`: the CLI's own rules or hooks could not be read, so nobody knows whether it would refuse. */
export type JudgedAction = ScriptVerdict | { kind: 'unread'; reason: string };

export interface ActionToJudge {
  action: ScriptAction;
  toolInput: Record<string, unknown>;
  /** What the caller is held to now; `shellRefusal` is its CLI's own (`AgentAdapter.scriptShellRefusal`). */
  policy: Pick<CodeModeCallerPolicy, 'mode' | 'readOnly'> & {
    shellRefusal: string | null;
  };
  /** The CLI's own permission rules ({@link cliRulesOf}); rejects when they cannot be read. */
  rules: () => Promise<ScriptPermissionRules | null>;
  /** The hooks the CLI runs before its own tool for the action; rejects when they cannot be read. */
  hooks: (action: ScriptHookedAction) => Promise<ScriptHook[]>;
  granted: boolean;
  hostDecision: boolean | null;
  run: {
    runId: string;
    callId: string;
    /** What a hook gets beside the run's tag: the project's GitHub account. */
    env?: () => Promise<Record<string, string>>;
    processes: ProcessRegistry;
    signal: AbortSignal;
  };
  /** Bounds how many reads run hooks at once. */
  readSlot?: () => Promise<{ release: () => void } | null>;
}

/**
 * Hold one call beside `geniro` to the run's approval mode, the CLI's own
 * permission rules and hooks, and this chat's grants (`decideScriptAction`).
 * Rules or hooks that cannot be read say so, but for a listing or a search,
 * which goes ahead without rules and runs no hook.
 */
export async function judgeAction(input: ActionToJudge): Promise<JudgedAction> {
  const { action, policy, run } = input;
  let rules: ScriptPermissionRules | null;
  try {
    rules = await input.rules();
  } catch (err) {
    if (action.class !== 'read' || action.file !== undefined) {
      return { kind: 'unread', reason: unreadableRulesText(err) };
    }
    rules = null;
  }
  const decide = (hook: ScriptHookVerdict): ScriptVerdict =>
    decideScriptAction({
      action,
      mode: policy.mode,
      readOnly: policy.readOnly,
      shellRefusal: policy.shellRefusal,
      rules,
      hook,
      granted: input.granted,
      hostDecision: input.hostDecision,
    });
  const unhooked = decide(null);
  const hooked = hookedOf(action, input.toolInput);
  if (hooked === null || unhooked.kind === 'deny') {
    return unhooked;
  }
  let hooks: ScriptHook[];
  try {
    hooks = await input.hooks(hooked.action);
  } catch (err) {
    return {
      kind: 'unread',
      reason: `your CLI's hooks could not be read, so ${hooked.subject} was refused: ${errorText(err)}`,
    };
  }
  if (hooks.length === 0) {
    return unhooked;
  }
  const slot =
    action.class === 'read' ? ((await input.readSlot?.()) ?? null) : null;
  try {
    const env = {
      ...(await run.env?.()),
      ...runTagEnv(run.runId, currentRunOwner()),
    };
    let verdict: ScriptHookVerdict = null;
    for (const toolInput of hooked.inputs) {
      const said = await runScriptHooks(hooks, {
        toolInput,
        decides: hooked.decides,
        subject: hooked.subject,
        cwd: hooked.cwd,
        mode: policy.mode,
        callId: run.callId,
        env,
        processes: run.processes,
        signal: run.signal,
      });
      verdict = said ?? verdict;
      if (said?.kind === 'deny') {
        break;
      }
    }
    return decide(verdict);
  } finally {
    slot?.release();
  }
}

/**
 * The CLI's own tool a call is held to the hooks of: the inputs its hooks read
 * in turn, shaped as Claude Code's own tool input (a read through a link has
 * two, the path as written and where it leads); the fields a hook's
 * `updatedInput` may not change; what a refusal calls it and where the hooks
 * run. Null for a call no hook is run for.
 */
function hookedOf(
  action: ScriptAction,
  rowInput: Record<string, unknown>,
): {
  action: ScriptHookedAction;
  inputs: readonly Record<string, unknown>[];
  decides: readonly string[];
  subject: string;
  cwd: string;
} | null {
  switch (action.class) {
    case 'command':
      return {
        action: 'command',
        inputs: [{ command: action.command }],
        decides: ['command'],
        subject: 'the command',
        cwd: action.cwd,
      };
    case 'edit':
      return action.write
        ? {
            action: 'write',
            inputs: [{ file_path: action.path, content: rowInput.content }],
            decides: ['file_path', 'content'],
            subject: 'the write',
            cwd: action.folder,
          }
        : {
            action: 'edit',
            inputs: [
              {
                file_path: action.path,
                old_string: rowInput.old_string,
                new_string: rowInput.new_string,
                replace_all: rowInput.replace_all === true,
              },
            ],
            decides: ['file_path', 'old_string', 'new_string', 'replace_all'],
            subject: 'the edit',
            cwd: action.folder,
          };
    case 'read':
      return action.file === undefined
        ? null
        : {
            action: 'read',
            inputs: [...new Set([action.path, action.file.real])].map(
              (path) => ({ ...rowInput, file_path: path }),
            ),
            decides: ['file_path', 'offset', 'limit'],
            subject: 'the read',
            cwd: action.file.folder,
          };
    case 'mcp':
      return null;
  }
}

/** The CLI's own permission rules for the caller's turn; null when its CLI keeps none Geniro reads. */
export async function cliRulesOf(
  policy: CodeModeCallerPolicy,
): Promise<ScriptPermissionRules | null> {
  if (policy.place === null) {
    return null;
  }
  const reading = await policy.adapter.readScriptPermissionRules(policy.place);
  if (!('rules' in reading)) {
    return null;
  }
  const { allow, ask, deny } = reading.rules;
  return {
    allow: await withRealBases(allow),
    ask: await withRealBases(ask),
    deny: await withRealBases(deny),
  };
}

/**
 * Each read rule also under its folder's real path: a script's reads are
 * checked by real path (`/private/tmp` for `/tmp`), which the rule's own
 * folder must reach too.
 */
async function withRealBases(
  rules: readonly ScriptPermissionRule[],
): Promise<ScriptPermissionRule[]> {
  const out: ScriptPermissionRule[] = [];
  for (const rule of rules) {
    out.push(rule);
    if (rule.kind === 'read' || rule.kind === 'edit') {
      const real = await realpath(rule.base).catch(() => rule.base);
      if (real !== rule.base) {
        out.push({ ...rule, base: real });
      }
    }
  }
  return out;
}

function unreadableRulesText(err: unknown): string {
  return `your CLI's permission rules could not be read, so the call was not made: ${errorText(err)}`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
