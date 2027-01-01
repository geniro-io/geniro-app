import {
  InsufficientScopeError,
  ProtocolError,
  ProtocolErrorCode,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  SseError,
  UnauthorizedError,
} from '@modelcontextprotocol/client';

/** The operating system's error under a failed connection. */
interface SystemError {
  code: string;
  address?: string;
  port?: number;
  hostname?: string;
  path?: string;
}

const WORDS: Readonly<Record<string, string>> = {
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection reset',
  EPIPE: 'Connection reset',
  ETIMEDOUT: 'Timed out connecting',
  UND_ERR_CONNECT_TIMEOUT: 'Timed out connecting',
  ENOTFOUND: 'Address not found',
  EAI_AGAIN: 'Address not found',
  EHOSTUNREACH: 'Host unreachable',
  ENETUNREACH: 'Network unreachable',
  ENOENT: 'Command not found',
  EACCES: 'Permission denied',
};

/** Node's system codes, undici's and the TLS layer's certificate ones. */
const SYSTEM_CODE = /^(E[A-Z]|UND_ERR_)|CERT|SIGNATURE/;

const MAX_DEPTH = 6;
const MAX_TEXT = 300;

/**
 * The system error a failed connection rests on — the error itself, one of its
 * causes, or one of an aggregate's errors — or null when the server was not
 * the problem's source at the network's level.
 */
export function systemErrorOf(error: unknown, depth = 0): SystemError | null {
  if (depth > MAX_DEPTH || typeof error !== 'object' || error === null) {
    return null;
  }
  const record = error as Record<string, unknown>;
  if (
    !(error instanceof SdkError) &&
    typeof record.code === 'string' &&
    SYSTEM_CODE.test(record.code)
  ) {
    return {
      code: record.code,
      address: typeof record.address === 'string' ? record.address : undefined,
      port: typeof record.port === 'number' ? record.port : undefined,
      hostname:
        typeof record.hostname === 'string' ? record.hostname : undefined,
      path: typeof record.path === 'string' ? record.path : undefined,
    };
  }
  if (Array.isArray(record.errors)) {
    for (const inner of record.errors) {
      const found = systemErrorOf(inner, depth + 1);
      if (found !== null) {
        return found;
      }
    }
  }
  return systemErrorOf(record.cause, depth + 1);
}

/** A transport refused to write a message, so none of it went to the server. */
export class NotSentError extends Error {
  override readonly name = 'NotSentError';
}

/** The system errors that mean no connection was ever made for a request. */
const NO_CONNECTION_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const NO_CONNECTION_SYSCALLS: ReadonlySet<string> = new Set([
  'connect',
  'getaddrinfo',
]);
/** A certificate is refused during the handshake, before the request is written. */
const CERTIFICATE_CODE = /CERT|SIGNATURE|^ERR_TLS/;

/**
 * Whether a failed request certainly never reached the server: no connection
 * was made for it, or the transport would not write it. A connection lost or
 * left unanswered says nothing either way, and is false.
 */
export function neverSent(error: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH || typeof error !== 'object' || error === null) {
    return false;
  }
  if (
    error instanceof NotSentError ||
    (error instanceof SdkError && error.code === SdkErrorCode.NotConnected)
  ) {
    return true;
  }
  const record = error as Record<string, unknown>;
  const { code, syscall, errors, cause } = record;
  return (
    (typeof syscall === 'string' && NO_CONNECTION_SYSCALLS.has(syscall)) ||
    (typeof code === 'string' &&
      !(error instanceof SdkError) &&
      (NO_CONNECTION_CODES.has(code) || CERTIFICATE_CODE.test(code))) ||
    (Array.isArray(errors) &&
      errors.length > 0 &&
      errors.every((inner) => neverSent(inner, depth + 1))) ||
    neverSent(cause, depth + 1)
  );
}

/** The older SSE transport raises a refused POST as a plain error naming the status. */
const SSE_REFUSED_POST = /^Error POSTing to endpoint \(HTTP (401|403)\)/;

/**
 * The HTTP status a server refused a request with for want of authorization —
 * 401, or 403 — however the SDK raised it; null for any other failure.
 */
export function authRefusal(error: unknown): 401 | 403 | null {
  if (error instanceof UnauthorizedError) {
    return 401;
  }
  if (error instanceof InsufficientScopeError) {
    return 403;
  }
  const status =
    error instanceof SdkHttpError
      ? error.status
      : error instanceof SseError
        ? error.code
        : error instanceof Error
          ? Number(SSE_REFUSED_POST.exec(error.message)?.[1])
          : undefined;
  return status === 401 || status === 403 ? status : null;
}

const REFUSED: Readonly<Record<401 | 403, string>> = {
  401: 'Not authorized (HTTP 401)',
  403: 'Access refused (HTTP 403)',
};

/** Whether a connection's reported failure is the server refusing it with a 403. */
export function isAccessRefused(detail: string | null): boolean {
  return detail?.startsWith(REFUSED[403]) === true;
}

/**
 * One request the server refused with a 403: the server answered, so it was
 * reached, and its other requests may well be allowed.
 */
export class RequestRefusedError extends ProtocolError {
  override readonly name: string = 'RequestRefusedError';

  constructor(message = REFUSED[403]) {
    super(ProtocolErrorCode.InvalidRequest, message);
  }
}

/** One request the server refused with a 429: it was asked too often. */
export class RateLimitedError extends RequestRefusedError {
  override readonly name = 'RateLimitedError';
}

/** The older SSE transport's wording of a POST answered 429, before the body. */
const SSE_RATE_LIMITED_POST = /^Error POSTing to endpoint \(HTTP 429\):? ?/;

function tooManyRequests(error: unknown): RateLimitedError | null {
  let body: unknown;
  if (error instanceof SdkHttpError && error.status === 429) {
    body = error.data.text;
  } else if (
    error instanceof Error &&
    SSE_RATE_LIMITED_POST.test(error.message)
  ) {
    body = error.message.replace(SSE_RATE_LIMITED_POST, '');
  } else {
    return null;
  }
  const said = typeof body === 'string' ? body.trim().slice(0, MAX_TEXT) : '';
  return new RateLimitedError(
    `Too many requests (HTTP 429)${said === '' ? '' : `: ${said}`}`,
  );
}

/**
 * Send one request to a reached server, its 403 raised as a
 * {@link RequestRefusedError}. Never for a list or a check: a server that
 * refuses those does not work.
 */
export async function askOne<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw authRefusal(error) === 403 ? new RequestRefusedError() : error;
  }
}

/**
 * Why a server could not be reached, in a person's words: `Connection refused —
 * 127.0.0.1:48939`, `Address not found — mcp.example.com`. An error the
 * words do not cover keeps its own message.
 */
export function connectionProblem(error: unknown): string {
  const refused = authRefusal(error);
  if (refused !== null) {
    return REFUSED[refused];
  }
  const told = error instanceof SdkError ? SDK_WORDS[error.code] : undefined;
  if (told !== undefined) {
    return told;
  }
  const system = systemErrorOf(error);
  if (system !== null) {
    return worded(system.code, placeOf(system));
  }
  const text = error instanceof Error ? error.message : String(error);
  if (text === 'fetch failed') {
    return fetchProblem(error);
  }
  const named = /\b(E[A-Z]{3,}|UND_ERR_[A-Z_]+)\b(?:\s+(\S+))?/.exec(text);
  if (named !== null && WORDS[named[1]!] !== undefined) {
    return worded(named[1]!, named[2] ?? null);
  }
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

/**
 * A fetch that failed below the network's level: the port is one fetch never
 * opens (`bad port`), or a cause it names nothing for.
 */
function fetchProblem(error: unknown): string {
  const cause = (error as { cause?: unknown }).cause;
  const reason = cause instanceof Error ? cause.message : '';
  return reason === 'bad port' ? 'Port not allowed' : 'Connection failed';
}

const UNREADABLE_ANSWER = 'The server sent an answer Geniro could not read';

const SDK_WORDS: Readonly<Partial<Record<SdkErrorCode, string>>> = {
  [SdkErrorCode.ConnectionClosed]: 'Connection closed',
  [SdkErrorCode.RequestTimeout]: 'No answer in time',
  [SdkErrorCode.InvalidResult]: UNREADABLE_ANSWER,
};

const FIXED_WORDS: readonly string[] = [
  'Port not allowed',
  'Connection failed',
  'Connection closed',
  'No answer in time',
  UNREADABLE_ANSWER,
  'Certificate not trusted',
  ...Object.values(REFUSED),
  ...Object.values(WORDS),
];

/** Whether a worded reason says the server gave no answer, rather than refused. */
export function gotNoAnswer(reason: string | null): boolean {
  return (
    reason !== null && /^(No answer in |Timed out connecting)/.test(reason)
  );
}

/**
 * Whether a failure may pass by itself: the connection got nowhere, so nobody
 * refused it. A command that starts and ends is broken; only its silence counts.
 */
export function mayPass(reason: string | null, remote: boolean): boolean {
  return (
    (mayBeNetwork(reason) && (remote || gotNoAnswer(reason))) ||
    (remote &&
      /^Connection (refused|reset|closed|failed \(UND_ERR_(SOCKET|HEADERS_TIMEOUT|BODY_TIMEOUT)\))( — |$)/.test(
        reason ?? '',
      ))
  );
}

/** Whether a worded reason is one a Mac with no working network gives for every server. */
export function mayBeNetwork(reason: string | null): boolean {
  return (
    gotNoAnswer(reason) ||
    /^(Address not found|Host unreachable|Network unreachable)/.test(
      reason ?? '',
    )
  );
}

/**
 * Whether a reason is one of the worded ones above, optionally with the place
 * it names, and so carries no text a server or a command wrote.
 */
export function isWordedProblem(text: string): boolean {
  return (
    /^Connection failed \([A-Z_]+\)(?: — [^\r\n]+)?$/.test(text) ||
    /^No answer in [\d.]+ s(?: — [^\r\n]+)?$/.test(text) ||
    FIXED_WORDS.some(
      (words) =>
        text === words ||
        (text.startsWith(`${words} — `) &&
          !/[\r\n]/.test(text.slice(words.length + 3))),
    )
  );
}

/**
 * {@link connectionProblem} for a server whose words may quote somebody's
 * private text: told from the error's type, status and system code alone, never
 * from its message, with `place` from the server's own file.
 */
export function wordlessProblem(error: unknown, place: string): string {
  const refused = authRefusal(error);
  if (refused !== null) {
    return REFUSED[refused];
  }
  const status =
    error instanceof SdkHttpError
      ? error.status
      : error instanceof SseError
        ? error.code
        : undefined;
  if (status !== undefined) {
    return `The server answered HTTP ${status}`;
  }
  const told = error instanceof SdkError ? SDK_WORDS[error.code] : undefined;
  if (told !== undefined) {
    return told;
  }
  const system = systemErrorOf(error);
  if (system === null) {
    return 'Connection failed';
  }
  const words =
    WORDS[system.code] ??
    (CERTIFICATE_CODE.test(system.code)
      ? 'Certificate not trusted'
      : 'Connection failed');
  return `${words} — ${place}`;
}

function placeOf(system: SystemError): string | null {
  if (system.address !== undefined) {
    return system.port === undefined
      ? system.address
      : `${system.address}:${system.port}`;
  }
  return system.hostname ?? system.path ?? null;
}

function worded(code: string, place: string | null): string {
  const words =
    WORDS[code] ??
    (/CERT|SIGNATURE/.test(code)
      ? 'Certificate not trusted'
      : `Connection failed (${code})`);
  return place === null ? words : `${words} — ${place}`;
}

/**
 * A failed POST that is the server's answer, so it was reached: a JSON-RPC
 * error a 2026-07-28 server sent with an HTTP error status, or a 429.
 */
export function answeredError(error: unknown): ProtocolError | null {
  const limited = tooManyRequests(error);
  if (limited !== null) {
    return limited;
  }
  if (
    !(error instanceof SdkHttpError) ||
    authRefusal(error) !== null ||
    typeof error.data.text !== 'string'
  ) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(error.data.text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const answer = (body as { error?: unknown }).error as
    { code?: unknown; message?: unknown; data?: unknown } | undefined;
  return typeof answer?.code === 'number' && typeof answer.message === 'string'
    ? new ProtocolError(answer.code, answer.message, answer.data)
    : null;
}
