import type { ScriptHook } from '../adapters/adapter.types';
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

export interface ScriptHookCall {
  /** The call as the hook is told of it: the CLI's own tool input for the same action. */
  toolInput: Record<string, unknown>;
  /** The fields of `toolInput` that decide what the call does: a hook's `updatedInput` that changes one refuses the call. */
  decides: readonly string[];
  /** What the call does, for a refusal's words: "the command", "the edit". */
  subject: string;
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
 * Run the hooks a CLI runs before its own tool (Claude Code's PreToolUse
 * protocol: the call as JSON on stdin; exit 2 blocks with stderr as the
 * reason; JSON on stdout may deny, ask, or stop) before a script's call for
 * the same action — `sh.run`, `fs.edit`, `fs.write`, `fs.read`. Fails closed: a hook
 * that cannot start, times out, exits with another code, prints JSON it
 * cannot read, or rewrites the call refuses it. An allow from a hook takes
 * away no card Geniro would raise.
 */
export async function runScriptHooks(
  hooks: readonly ScriptHook[],
  call: ScriptHookCall,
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
  hook: ScriptHook,
  call: ScriptHookCall,
): Promise<ScriptHookVerdict> {
  const failed = (why: string): ScriptHookVerdict => ({
    kind: 'deny',
    reason: `a hook from ${hook.source} ${why}, so ${call.subject} was refused`,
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
      tool_name: hook.toolName,
      tool_input: call.toolInput,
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
        said === ''
          ? `a hook from ${hook.source} blocked ${call.subject}`
          : said,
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
  return verdictOf(answer, call, hook.source);
}

function verdictOf(
  answer: unknown,
  call: ScriptHookCall,
  source: string,
): ScriptHookVerdict {
  const subject = call.subject;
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
        `a hook from ${source} stopped ${subject}`,
      ),
    };
  }
  if (answer.decision === 'block') {
    return {
      kind: 'deny',
      reason: reasonOr(
        answer.reason,
        `a hook from ${source} blocked ${subject}`,
      ),
    };
  }
  const specific = isRecord(answer.hookSpecificOutput)
    ? answer.hookSpecificOutput
    : null;
  if (specific === null) {
    return null;
  }
  if (rewrites(specific.updatedInput, call)) {
    return {
      kind: 'deny',
      reason: `a hook from ${source} rewrote ${subject}, which a script does not apply; make it with your CLI's own tool`,
    };
  }
  switch (specific.permissionDecision) {
    case 'deny':
      return {
        kind: 'deny',
        reason: reasonOr(
          specific.permissionDecisionReason,
          `a hook from ${source} denied ${subject}`,
        ),
      };
    case 'ask':
      return { kind: 'ask' };
    default:
      return null;
  }
}

/** Whether a hook's `updatedInput` changes a field that decides what the call does. */
function rewrites(updated: unknown, call: ScriptHookCall): boolean {
  return (
    isRecord(updated) &&
    call.decides.some(
      (key) =>
        key in updated &&
        JSON.stringify(updated[key]) !== JSON.stringify(call.toolInput[key]),
    )
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
