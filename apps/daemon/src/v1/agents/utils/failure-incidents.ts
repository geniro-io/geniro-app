import {
  clippedError,
  errorCodeOf,
  errorSignature,
  type FailedCall,
} from './failure-groups';
import { asRecord } from './json-util';

/**
 * What stopped a script, as its `execute` answer says (`ExecuteAnswer.error`
 * in `v1/mcp/code-mode/code-mode.service.ts`, which `v1/agents` may not import):
 * a script's own error, or the error answer of a call it made, handed on.
 */
export interface ScriptFailure {
  kind: string;
  message: string;
  /** The row id of the call whose error the script handed on; absent from an answer written before it was recorded. */
  callId?: string;
}

/** The error kinds a script reports when it hands on the error answer of a call it made. */
const PASSED_ON_KINDS: ReadonlySet<string> = new Set(['tool', 'denied']);

/** The error an `execute` answer ended in; null for any other text, including an answer cut short. */
export function scriptFailureOf(text: string): ScriptFailure | null {
  if (!text.startsWith('{')) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const answer = asRecord(parsed);
  const error = asRecord(answer?.error);
  if (
    answer === null ||
    error === null ||
    !Array.isArray(answer.logs) ||
    typeof answer.calls !== 'number' ||
    typeof error.kind !== 'string' ||
    typeof error.message !== 'string'
  ) {
    return null;
  }
  return typeof error.callId === 'string'
    ? { kind: error.kind, message: error.message, callId: error.callId }
    : { kind: error.kind, message: error.message };
}

/** Whether the script ended by handing on the error answer of a call it made, rather than by an error of its own. */
export function handsOnCall(failure: ScriptFailure): boolean {
  return PASSED_ON_KINDS.has(failure.kind);
}

/**
 * The call whose error answer a script handed on: of the failed calls it made
 * (`own`), the one whose row id the answer names; for an answer written before
 * it named one, the only one that failed with its message, two alike linking
 * to neither. None for a script's own error.
 */
export function handedOnCallOf<
  T extends { callId: string | null; error: string },
>(failure: ScriptFailure, own: readonly T[]): T | undefined {
  if (!handsOnCall(failure)) {
    return undefined;
  }
  if (failure.callId !== undefined) {
    return own.find((call) => call.callId === failure.callId);
  }
  const sameText = own.filter((call) => call.error === failure.message);
  return sameText.length === 1 ? sameText[0] : undefined;
}

/** One failed call with what links it to the `execute` call that made or carried it. */
export interface IncidentCall extends FailedCall {
  /** The call's id as its result row names it; null when the row names none. */
  callId: string | null;
  /** The `execute` call a script made this call in. */
  parentCallId: string | null;
  /** What an `execute` answer ended in; null for any other call. */
  scriptFailure: ScriptFailure | null;
}

/** Every incident of one root tool failing for one reason. */
export interface FailureIncident {
  /** The tool that failed first: the one a script's call was refused by, or `execute` for a script's own error. */
  rootTool: string;
  /** The error's own code: a body's or a leading one, else the kind of a script's own error. */
  errorCode: string | null;
  signature: string;
  /** Causes: a refusal a script passed on is one, though its call and the `execute` that carried it are two failed calls. */
  incidents: number;
  /** The failed calls that recorded them. */
  calls: number;
  threads: number;
  /** The first incident's root call. */
  example: { runId: string; seq: number };
  /** The `execute` call that carried the example's error, null when none did. */
  wrapperSeq: number | null;
  error: string;
}

interface Root {
  call: IncidentCall;
  wrapper: IncidentCall | null;
}

/**
 * The calls that began an incident. An `execute` that ended by handing on the
 * error answer of a call it made — its kind `tool` or `denied` — is that
 * call's wrapper: the call of its own `parentCallId` whose row id the answer
 * names. An answer written before it named one is matched by its message, and
 * only when exactly one of its calls failed with that message; two alike link
 * to neither. A script's own error (any other kind) is a root of its own,
 * whatever its message says.
 */
function rootsOf(calls: readonly IncidentCall[]): Root[] {
  const byRun = new Map<string, IncidentCall[]>();
  for (const call of calls) {
    const list = byRun.get(call.runId) ?? [];
    list.push(call);
    byRun.set(call.runId, list);
  }
  const roots: Root[] = [];
  for (const runCalls of byRun.values()) {
    const ordered = [...runCalls].sort((a, b) => a.seq - b.seq);
    const children = new Map<string, IncidentCall[]>();
    for (const call of ordered) {
      if (call.parentCallId !== null) {
        const list = children.get(call.parentCallId) ?? [];
        list.push(call);
        children.set(call.parentCallId, list);
      }
    }
    const carriedBy = new Map<IncidentCall, IncidentCall>();
    for (const wrapper of ordered) {
      const failure = wrapper.scriptFailure;
      if (failure === null || wrapper.callId === null) {
        continue;
      }
      const child = handedOnCallOf(failure, children.get(wrapper.callId) ?? []);
      if (child !== undefined) {
        carriedBy.set(child, wrapper);
      }
    }
    const carriers = new Set(carriedBy.values());
    for (const call of ordered) {
      if (!carriers.has(call)) {
        roots.push({ call, wrapper: carriedBy.get(call) ?? null });
      }
    }
  }
  return roots;
}

/**
 * The failed calls grouped by what began them, the most incidents first; ties
 * by calls, then tool and signature. Every call is counted. The signature is
 * read from `error`, which for an `execute` is the message it ended in.
 */
export function groupIncidents(
  calls: readonly IncidentCall[],
  errorChars: number,
): FailureIncident[] {
  const groups = new Map<
    string,
    { incident: FailureIncident; runs: Set<string> }
  >();
  for (const { call, wrapper } of rootsOf(calls)) {
    const signature = errorSignature(call.error);
    const key = `${call.tool}\u0000${signature}`;
    const entry = groups.get(key) ?? {
      incident: {
        rootTool: call.tool,
        errorCode: call.scriptFailure?.kind ?? errorCodeOf(call.error),
        signature,
        incidents: 0,
        calls: 0,
        threads: 0,
        example: { runId: call.runId, seq: call.seq },
        wrapperSeq: wrapper?.seq ?? null,
        error: clippedError(call, errorChars),
      },
      runs: new Set<string>(),
    };
    entry.incident.incidents += 1;
    entry.incident.calls += wrapper === null ? 1 : 2;
    entry.runs.add(call.runId);
    groups.set(key, entry);
  }
  return [...groups.values()]
    .map(({ incident, runs }) => ({ ...incident, threads: runs.size }))
    .sort(
      (a, b) =>
        b.incidents - a.incidents ||
        b.calls - a.calls ||
        a.rootTool.localeCompare(b.rootTool) ||
        a.signature.localeCompare(b.signature),
    );
}
