import type { DaemonHandle } from '../shared/contracts';
import { detailOfFields } from '../shared/error-detail';
import {
  SERVICE_SLOW,
  SERVICE_SLOW_AFTER_WRITE,
  SERVICE_UNREACHABLE,
} from '../shared/service-words';

/** How long any one daemon call may take before its caller gives up on it. */
const DAEMON_CALL_TIMEOUT_MS = 10_000;

/** How much of an unparseable error body one log line may carry. */
const MAX_DETAIL_CHARS = 300;

/**
 * A call the daemon answered with an error status — its message the log line,
 * and its status and `code` kept apart so a caller can branch on them rather
 * than on the wording.
 */
export class DaemonRefusal extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly reason: string | null = null,
    readonly technical: string | null = null,
  ) {
    super(message);
  }
}

/** A call to the daemon that got no answer: refused, or none in time. */
export class DaemonSilence extends Error {
  private readonly timedOut: boolean;

  constructor(
    cause: unknown,
    private readonly write: boolean,
  ) {
    super(messageOf(cause), { cause });
    this.timedOut = cause instanceof Error && cause.name === 'TimeoutError';
  }

  get said(): string {
    if (!this.timedOut) {
      return SERVICE_UNREACHABLE;
    }
    return this.write ? SERVICE_SLOW_AFTER_WRITE : SERVICE_SLOW;
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function daemonRead<T>(
  handle: DaemonHandle,
  path: string,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<T> {
  const res = await fetch(`http://${handle.host}:${handle.port}${path}`, {
    headers: { authorization: `Bearer ${handle.token}` },
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    throw new DaemonSilence(error, false);
  });
  if (!res.ok) {
    throw await refusalOf('GET', path, res);
  }
  return (await res.json()) as T;
}

export async function daemonPost(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<void> {
  await postJson(handle, path, body, timeoutMs);
}

/** {@link daemonPost} for a route that answers with a body. */
export async function daemonPostRead<T>(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<T> {
  const res = await postJson(handle, path, body, timeoutMs);
  return (await res.json()) as T;
}

async function postJson(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number,
): Promise<Response> {
  const res = await fetch(`http://${handle.host}:${handle.port}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${handle.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    throw new DaemonSilence(error, true);
  });
  if (!res.ok) {
    throw await refusalOf('POST', path, res);
  }
  return res;
}

/**
 * What a refused call actually said.
 *
 * The status code alone was all this logged, and it is not enough to act on:
 * `autopilot did not start "Feedback": POST … answered 400` was the ONLY record
 * of a project with no agent configured, repeated every twenty seconds for
 * hours. The daemon's refusals carry a `code` and a sentence written for the
 * user (`ValidationException` and friends put both in the body), so reading it
 * turns the same line into one naming the cause.
 *
 * Best-effort by construction: an unreadable or empty body degrades to the
 * status code, which is exactly what was logged before. Failing to read the
 * body must never become a second failure on top of the one being reported.
 */
async function refusalOf(
  method: string,
  path: string,
  res: Response,
): Promise<DaemonRefusal> {
  // Inside the chain, so even a `text` that throws synchronously degrades to
  // the status code: the refusal must come back whatever the body did.
  const body = await Promise.resolve()
    .then(() => res.text())
    .then((text) => bodyOf(text))
    .catch(() => null);
  const line =
    body === null
      ? `${method} ${path} answered ${res.status}`
      : `${method} ${path} answered ${res.status}: ${body.detail}`;
  return new DaemonRefusal(
    line,
    res.status,
    body?.code ?? null,
    body?.reason ?? null,
    body?.technical ?? null,
  );
}

/**
 * The human half of a daemon error body, and the code beside it.
 *
 * The shape is the vendored exception filter's (`{statusCode, code, message}`),
 * and it is read defensively rather than typed: this runs in the Electron main
 * process, which shares no code with the daemon and holds none of its
 * generated types, so the body is untrusted JSON. `errorCode`/`description`
 * are read as well, the exception's own field names. A body that is not the
 * expected shape falls back to its own text, trimmed to something a log line
 * can hold.
 */
function bodyOf(body: string): {
  detail: string;
  code: string | null;
  reason: string | null;
  technical: string | null;
} | null {
  const text = body.trim();
  if (text === '') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === 'object') {
      const row = parsed as Record<string, unknown>;
      const message =
        typeof row.description === 'string'
          ? row.description
          : typeof row.message === 'string'
            ? row.message
            : null;
      const code =
        typeof row.code === 'string'
          ? row.code
          : typeof row.errorCode === 'string'
            ? row.errorCode
            : null;
      if (message !== null) {
        return {
          detail: code === null ? message : `${code} — ${message}`,
          code,
          reason: message,
          technical: detailOfFields(row.fields),
        };
      }
    }
  } catch {
    // Not JSON: the raw text below is the best that can be said.
  }
  return {
    detail:
      text.length > MAX_DETAIL_CHARS
        ? `${text.slice(0, MAX_DETAIL_CHARS)}…`
        : text,
    code: null,
    reason: null,
    technical: null,
  };
}
