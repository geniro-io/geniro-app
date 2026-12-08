import {
  type CallEnvelope,
  MAX_AWAIT_TIMEOUT_MS,
  MIN_AWAIT_TIMEOUT_MS,
} from '../../../teams/teams.types';
import { invalidArgsEnvelope, unknownArgsEnvelope } from '../call-mcp-tool';

/** Every argument `await_agent` reads — see `call-agent.reader.ts`. */
const AWAIT_AGENT_ARGS = ['call_id', 'timeout_ms'];

/** The arguments a wait goes out with, and what the reader changed to send them. */
export interface CheckedAwaitAgentArgs {
  args: Record<string, unknown>;
  /** Set when a timeout was brought into its range. */
  note?: string;
}

/** The arguments a wait goes out with, or the refusal of them. Never throws. */
export function validateAwaitAgentArgs(
  args: Record<string, unknown>,
): CallEnvelope | CheckedAwaitAgentArgs {
  const unknown = unknownArgsEnvelope(args, AWAIT_AGENT_ARGS);
  if (unknown) {
    return unknown;
  }
  if (
    args.call_id !== undefined &&
    (typeof args.call_id !== 'string' || args.call_id.length === 0)
  ) {
    return invalidArgsEnvelope(
      "'call_id' must be a non-empty string, or omitted to wait on all of your calls",
    );
  }
  const timeout = args.timeout_ms;
  if (timeout === undefined) {
    return { args };
  }
  // Integer-checked rather than merely numeric: `setTimeout` takes a
  // fractional or non-finite delay without complaint and fires immediately,
  // so a NaN — which is what a model's "5 seconds" parses to — would answer
  // `pending` on every call and read as a callee that never progresses.
  if (typeof timeout !== 'number' || !Number.isInteger(timeout)) {
    return invalidArgsEnvelope(
      `'timeout_ms' must be a whole number of milliseconds between ${MIN_AWAIT_TIMEOUT_MS} and ${MAX_AWAIT_TIMEOUT_MS}`,
    );
  }
  if (timeout >= MIN_AWAIT_TIMEOUT_MS && timeout <= MAX_AWAIT_TIMEOUT_MS) {
    return { args };
  }
  const used = Math.min(
    Math.max(timeout, MIN_AWAIT_TIMEOUT_MS),
    MAX_AWAIT_TIMEOUT_MS,
  );
  const bound =
    timeout > MAX_AWAIT_TIMEOUT_MS
      ? `past the ${MAX_AWAIT_TIMEOUT_MS} limit`
      : `below the ${MIN_AWAIT_TIMEOUT_MS} minimum`;
  return {
    args: { ...args, timeout_ms: used },
    note: `timeout_ms ${timeout} is ${bound}, so the wait used ${used}`,
  };
}
