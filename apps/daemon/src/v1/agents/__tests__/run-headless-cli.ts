import type { AgentEvent, AgentTurnHandle } from '../adapters/adapter.types';
import type {
  CliTurnOptions,
  SessionLogger,
  SpawnFn,
} from '../utils/spawn-cli';
import { runCliSession } from '../utils/spawn-cli';

interface RunCliOptions {
  command: string;
  args: string[];
  cwd: string;
  /** Extra env merged over `process.env` for the child. */
  env?: Record<string, string>;
  /**
   * Written to the child's stdin before stdin is closed. When undefined, stdin
   * is closed immediately with no payload (so a CLI that reads its prompt from
   * args never blocks waiting on stdin).
   */
  stdinPayload?: string;
  /**
   * Keep stdin open after the payload so the turn can carry a mid-turn
   * dialogue (the approval control protocol). Stdin is closed as soon as a
   * terminal event is emitted, letting the CLI exit; without that close a
   * stream-json CLI waits on stdin forever.
   */
  keepStdinOpen?: boolean;
  buildApprovalResponse?: CliTurnOptions['buildApprovalResponse'];
  buildFollowUpPayload?: CliTurnOptions['buildFollowUpPayload'];
  buildApprovalModePayload?: CliTurnOptions['buildApprovalModePayload'];
  /** Maps each parsed stream-json object to zero or more normalized events. */
  mapper: (obj: unknown) => AgentEvent[];
  onStdinReady?: CliTurnOptions['onStdinReady'];
  onEvent: (event: AgentEvent) => void;
  spawn?: SpawnFn;
  logger?: SessionLogger;
}

/**
 * One CLI process serving exactly one turn — a thin façade over {@link runCliSession} for
 * the specs.
 *
 * `done` still resolves only once the PROCESS is gone and its stdout has
 * drained, which is what callers of this form rely on.
 */
export function runHeadlessCli(opts: RunCliOptions): AgentTurnHandle {
  const session = runCliSession({
    command: opts.command,
    args: opts.args,
    cwd: opts.cwd,
    env: opts.env,
    stdinLifetime: opts.keepStdinOpen ? 'turn' : 'payload',
    mapper: opts.mapper,
    spawn: opts.spawn,
    logger: opts.logger,
  });
  const handle = session.startTurn({
    stdinPayload: opts.stdinPayload,
    onEvent: opts.onEvent,
    buildApprovalResponse: opts.buildApprovalResponse,
    buildFollowUpPayload: opts.buildFollowUpPayload,
    buildApprovalModePayload: opts.buildApprovalModePayload,
    onStdinReady: opts.onStdinReady,
  });
  // A fresh session always accepts its first turn — the session was created on
  // the line above, so nothing can have taken the slot. Asserted rather than
  // non-null-asserted so a future change to `startTurn`'s guards surfaces here
  // instead of as a null handle inside an adapter.
  if (!handle) {
    throw new Error(`failed to open a turn on ${opts.command}`);
  }
  return handle;
}
