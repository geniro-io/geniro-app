import type { ScriptShellHook } from '../adapters/adapter.types';
import type { ChatApprovalMode } from '../chat.types';
import type { ProcessRegistry } from '../services/process-registry';
import {
  type ManagedCommandOptions,
  runManagedCommand,
} from './managed-command';
import type { ScriptHookVerdict } from './script-action-policy';

/**
 * The `permission_mode` a PreToolUse hook reads, in Claude Code's own words
 * for the approval mode the turn runs under.
 */
const HOOK_PERMISSION_MODES: Record<ChatApprovalMode, string> = {
  auto: 'bypassPermissions',
  ask: 'default',
  acceptEdits: 'acceptEdits',
  plan: 'plan',
  autoReview: 'default',
};

/** Exit code by which a PreToolUse hook blocks the call, its stderr the reason. */
const HOOK_BLOCK_EXIT_CODE = 2;

export interface ShellHookCall {
  command: string;
  cwd: string;
  mode: ChatApprovalMode;
  /** The row id of the script's call, given to the hook as `tool_use_id`. */
  callId: string;
  /** The run tag every process Geniro starts for the run carries. */
  env: Record<string, string>;
  processes: ProcessRegistry;
  signal: AbortSignal;
  spawn?: ManagedCommandOptions['spawn'];
}

/**
 * Run the hooks a CLI runs before its own shell command (Claude Code's
 * PreToolUse protocol: the call as JSON on stdin; exit 2 blocks with stderr
 * as the reason; JSON on stdout may deny, ask, or stop) before a script's
 * `sh.run`. Fails closed: a hook that cannot start, times out, exits with
 * another code, prints JSON it cannot read, or rewrites the command refuses
 * the command. An allow from a hook takes away no card Geniro would raise.
 */
export async function runShellHooks(
  hooks: readonly ScriptShellHook[],
  call: ShellHookCall,
): Promise<ScriptHookVerdict> {
  let asked = false;
  for (const hook of hooks) {
    const verdict = await runOne(hook, call);
    if (verdict?.kind === 'deny') {
      return verdict;
    }
    asked ||= verdict?.kind === 'ask';
  }
  return asked ? { kind: 'ask' } : null;
}

async function runOne(
  hook: ScriptShellHook,
  call: ShellHookCall,
): Promise<ScriptHookVerdict> {
  const failed = (why: string): ScriptHookVerdict => ({
    kind: 'deny',
    reason: `a hook from ${hook.source} ${why}, so the command was not run`,
  });
  const result = await runManagedCommand({
    label: 'code-mode:hook',
    command: '/bin/sh',
    args: ['-c', hook.command],
    stdin: JSON.stringify({
      session_id: '',
      transcript_path: '',
      cwd: call.cwd,
      permission_mode: HOOK_PERMISSION_MODES[call.mode],
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: call.command },
      tool_use_id: call.callId,
    }),
    timeoutMs: hook.timeoutMs,
    processes: call.processes,
    cwd: call.cwd,
    env: { ...hook.env, CLAUDE_PROJECT_DIR: call.cwd, ...call.env },
    signal: call.signal,
    endGroupOnExit: true,
    ...(call.spawn === undefined ? {} : { spawn: call.spawn }),
  });
  if (result.spawnError !== undefined) {
    return failed(`could not start (${result.spawnError})`);
  }
  if (result.timedOut) {
    return failed(
      `did not answer within ${Math.round(hook.timeoutMs / 1000)} s`,
    );
  }
  if (result.code === HOOK_BLOCK_EXIT_CODE) {
    const said = result.stderr.trim();
    return {
      kind: 'deny',
      reason:
        said === '' ? `a hook from ${hook.source} blocked the command` : said,
    };
  }
  if (result.code !== 0) {
    return failed(`exited with code ${String(result.code)}`);
  }
  const printed = result.stdout.trim();
  if (!printed.startsWith('{')) {
    return null;
  }
  let answer: unknown;
  try {
    answer = JSON.parse(printed);
  } catch {
    return failed('printed JSON Geniro could not read');
  }
  return verdictOf(answer, call.command, hook.source);
}

function verdictOf(
  answer: unknown,
  command: string,
  source: string,
): ScriptHookVerdict {
  if (!isRecord(answer)) {
    return null;
  }
  const reasonOr = (value: unknown, fallback: string): string =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
  if (answer.continue === false) {
    return {
      kind: 'deny',
      reason: reasonOr(
        answer.stopReason,
        `a hook from ${source} stopped the command`,
      ),
    };
  }
  if (answer.decision === 'block') {
    return {
      kind: 'deny',
      reason: reasonOr(
        answer.reason,
        `a hook from ${source} blocked the command`,
      ),
    };
  }
  const specific = isRecord(answer.hookSpecificOutput)
    ? answer.hookSpecificOutput
    : null;
  if (specific === null) {
    return null;
  }
  const updated = isRecord(specific.updatedInput)
    ? specific.updatedInput.command
    : undefined;
  if (updated !== undefined && updated !== command) {
    return {
      kind: 'deny',
      reason: `a hook from ${source} rewrote the command, which a script's sh.run does not apply; run it with your own shell tool`,
    };
  }
  switch (specific.permissionDecision) {
    case 'deny':
      return {
        kind: 'deny',
        reason: reasonOr(
          specific.permissionDecisionReason,
          `a hook from ${source} denied the command`,
        ),
      };
    case 'ask':
      return { kind: 'ask' };
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
