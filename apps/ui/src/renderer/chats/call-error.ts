import { payloadString } from './transcript-payload';

/** The code the broker puts ahead of a call's reason, for agents to branch on, with the class that may follow it. */
const CALL_ERROR_CODE = /^([A-Z][A-Z_]+)(?:\[([a-z_]+)\])?: /;

/**
 * What the broker adds to a failure for its CALLER to act on, none of which is
 * why the call failed. TWIN: `calleeFailedEnvelopeError` and `CallBroker`'s
 * reset wake in the daemon.
 */
const CALLER_HINTS: readonly RegExp[] = [
  / — geniro starts you again when it resets, to continue it; wait for that rather than setting a timer or retrying$/,
  / — its conversation survives: thread: '[^']*' continues it instead of starting over$/,
];

/** The longest a reason's line runs before it is cut: it is one line of a card. */
const LINE_MAX = 200;

/** A failure in words, with the raw text behind it when the words leave any of it out. */
export interface PlainError {
  text: string;
  detail: string | null;
  /** The call that failed, when its envelope names it. */
  callId?: string;
}

interface CallErrorParts {
  code: string | null;
  failureClass: string | null;
  /** The reason as the broker worded it, less its code and what it tells the caller to do. */
  reason: string;
}

function partsOf(error: string): CallErrorParts {
  const coded = CALL_ERROR_CODE.exec(error);
  let reason = (coded === null ? error : error.slice(coded[0].length)).trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const hint of CALLER_HINTS) {
      const stripped = reason.replace(hint, '').trim();
      changed ||= stripped !== reason;
      reason = stripped;
    }
  }
  return {
    code: coded?.[1] ?? null,
    failureClass: coded?.[2] ?? null,
    reason,
  };
}

/** `text`'s first line that says anything, cut to what a card's line holds. */
function oneLine(text: string): string {
  const first =
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? '';
  return first.length > LINE_MAX
    ? `${first.slice(0, LINE_MAX - 1).trimEnd()}…`
    : first;
}

/** When the window reopens, from the line of the whole reason that says so, however many lines the vendor wrote before it. */
function resetsOf(reason: string): string | undefined {
  return [...reason.matchAll(RESETS)]
    .map((found) => found[1] ?? '')
    .filter((time) => time !== '' && time.length <= RESETS_MAX)
    .at(-1);
}

/** What the last line of a CLI's stderr says, after `: `, or nothing. */
function afterColon(detail: string | undefined): string {
  const last = oneLine((detail ?? '').split('\n').reverse().join('\n'));
  return last === '' ? '' : `: ${last}`;
}

const BY_THE_USER =
  /^.+? was stopped by the user(?: — (.+?))?(?: while it was working)?$/s;
const BY_ITS_CALLER = /^.+? was stopped by (.+?) — (.+)$/s;
const WITH_ITS_PARENT =
  /^.+? was stopped because the call it was working for \('[^']*'\) was cancelled$/;

function stoppedLine(reason: string): string | null {
  if (reason === NO_STOP_REASON) {
    return 'Stopped';
  }
  const user = BY_THE_USER.exec(reason);
  if (user !== null) {
    return user[1] === undefined
      ? 'Stopped by you'
      : `Stopped by you — ${oneLine(user[1])}`;
  }
  const caller = BY_ITS_CALLER.exec(reason);
  if (caller !== null) {
    return `Stopped by ${caller[1]}: ${oneLine(caller[2] ?? '')}`;
  }
  return WITH_ITS_PARENT.test(reason)
    ? 'Stopped — the call it was working for was cancelled'
    : null;
}

const RESETS = /\bresets?\s+(.+?)\s*$/gim;
/** What follows "resets" is a time or a date; a longer remainder is a sentence that merely uses the word. */
const RESETS_MAX = 60;
const EXITED = /\bexited with code (\d+)(?::\s*([\s\S]*))?$/;
const ENDED_EARLY = /\bexited without completing the turn(?::\s*([\s\S]*))?$/;
const SILENT = /\bproduced nothing for (\d+) minutes?\b/;
const NETWORK =
  /\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|ENETDOWN)\b|fetch failed|socket hang up|Unable to connect|network (?:error|is unreachable|connection)|could not resolve host|getaddrinfo/i;
const DAEMON_STOPPED_AGAIN = /^the daemon stopped again \((.+?)\) while /;
const LOST_WITHOUT_A_MESSAGE = 'the callee turn ended without reporting why';

function failedLine(
  failureClass: string | null,
  reason: string,
): string | null {
  const first = oneLine(reason);
  switch (failureClass) {
    case 'rate_limited': {
      const resets = resetsOf(reason);
      return resets === undefined
        ? 'Usage limit reached'
        : `Usage limit reached · resets ${resets}`;
    }
    case 'auth_expired':
      return 'Signed out — sign in to this agent again';
    case 'daemon_restart': {
      const again = DAEMON_STOPPED_AGAIN.exec(reason);
      if (again !== null) {
        return `Cut off again — ${again[1]}`;
      }
      return reason.startsWith(LOST_WITHOUT_A_MESSAGE)
        ? 'Ended without a reason — Geniro’s own side, not the agent'
        : null;
    }
    default: {
      const exited = EXITED.exec(reason);
      if (exited !== null) {
        return `Agent app exited with code ${exited[1]}${afterColon(exited[2])}`;
      }
      const early = ENDED_EARLY.exec(reason);
      if (early !== null) {
        return `Agent app ended before it finished the turn${afterColon(early[1])}`;
      }
      const silent = SILENT.exec(first);
      if (silent !== null) {
        return `Timed out — nothing from the agent app for ${silent[1]} minutes`;
      }
      return NETWORK.test(first) ? `Network error — ${first}` : null;
    }
  }
}

/** Whether an update or a restart cut the call off a second time, which its caller is told in the message that continues it. */
export function wasCutOffAgain(error: string | null): boolean {
  const { failureClass, reason } = partsOf(error ?? '');
  return failureClass === 'daemon_restart' && DAEMON_STOPPED_AGAIN.test(reason);
}

/** The words a reason has of its own, or null when its message is the best there is. */
function plainLineOf({
  code,
  failureClass,
  reason,
}: CallErrorParts): string | null {
  switch (code) {
    case 'CALLEE_CANCELLED':
      return stoppedLine(reason);
    case 'CALLEE_FAILED': {
      const cut = /^interrupted — (.+)$/s.exec(reason);
      return cut !== null && failureClass === null
        ? `Cut off — ${oneLine(cut[1] ?? '')}`
        : failedLine(failureClass, reason);
    }
    case 'CALLEE_BLOCKED':
      return 'Its agent app does not trust this folder yet';
    case 'CALLEE_ENDED_ASKING':
      return 'Ended with a question nobody could answer';
    default:
      return null;
  }
}

/**
 * Why an agent call failed or was stopped, out of the error its result carries:
 * one plain line — a usage limit and when it resets, a CLI that exited and what
 * it last said, a silence that timed out, a stop and whose — with the whole text
 * behind it when the line leaves any of it out.
 *
 * TWIN PARSER of the wording `calleeFailedEnvelopeError` and `calleeFailedSummary`
 * (daemon `teams/utils/callee-failure.ts`), the broker's cancel reasons and
 * the interrupted call the boot writes (`run-state-folds.ts`).
 */
export function callErrorOf(error: string): PlainError {
  const parts = partsOf(error);
  if (parts.reason === '') {
    return { text: error, detail: null };
  }
  const text = plainLineOf(parts) ?? oneLine(parts.reason);
  return text === error ? { text, detail: null } : { text, detail: error };
}

/** What a cancel says when nobody gave a reason. TWIN PARSER: `toEnvelope` in the daemon's `call-broker.service.ts`. */
const NO_STOP_REASON = 'the callee turn was cancelled';

/** Who or what stopped a call, out of the error its result carries, or null when it says no more than that it stopped. */
export function callStopReasonOf(error: string | null): string | null {
  const reason = partsOf(error ?? '').reason.replace(/^interrupted — /, '');
  return reason === '' || reason === NO_STOP_REASON ? null : reason;
}

/**
 * Why an agent call failed, and which one, out of the JSON envelope its tool
 * answers with, or null for a message that is no such envelope.
 *
 * TWIN PARSER: the `error` arm of `CallEnvelope` in
 * `apps/daemon/src/v1/teams/teams.types.ts` and `calleeFailedEnvelopeError` in
 * `apps/daemon/src/v1/teams/utils/callee-failure.ts`.
 */
export function callFailureOf(
  message: string,
): { reason: string; callId: string | null } | null {
  if (!message.startsWith('{')) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(message);
  } catch {
    return null;
  }
  const error =
    payloadString(value, 'status') === 'error'
      ? payloadString(value, 'error')
      : null;
  return error === null || error.trim() === ''
    ? null
    : {
        reason: callErrorOf(error).text,
        callId: payloadString(value, 'call_id'),
      };
}
