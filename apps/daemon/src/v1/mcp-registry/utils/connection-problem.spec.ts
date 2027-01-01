import {
  InsufficientScopeError,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  SseError,
  UnauthorizedError,
} from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';

import { McpConnectTimeoutError } from '../services/mcp-client-pool.service';
import {
  answeredError,
  authRefusal,
  connectionProblem,
  gotNoAnswer,
  isWordedProblem,
  mayPass,
  neverSent,
  NotSentError,
  RateLimitedError,
  systemErrorOf,
  wordlessProblem,
} from './connection-problem';

function systemError(message: string, fields: Record<string, unknown>): Error {
  return Object.assign(new Error(message), fields);
}

function fetchFailed(cause: Error): TypeError {
  return new TypeError('fetch failed', { cause });
}

describe('mayPass', () => {
  const sent = (code: string): string =>
    connectionProblem(fetchFailed(systemError('failed', { code })));

  it.each([
    'UND_ERR_CONNECT_TIMEOUT',
    'ETIMEDOUT',
    'ENOTFOUND',
    'ENETUNREACH',
    'ECONNREFUSED',
    'ECONNRESET',
    'UND_ERR_SOCKET',
  ])('takes a remote server lost to %s for one that may come back', (code) => {
    expect(mayPass(sent(code), true)).toBe(true);
  });

  it.each([
    null,
    'Access refused (HTTP 403)',
    'Not authorized (HTTP 401)',
    sent('DEPTH_ZERO_SELF_SIGNED_CERT'),
    'The server sent an answer Geniro could not read',
  ])('leaves “%s” to the user', (reason) => {
    expect(mayPass(reason, true)).toBe(false);
  });

  it('waits for a silent command, never for one that ended or is not there', () => {
    expect(mayPass('No answer in 30 s — npx', false)).toBe(true);
    expect(mayPass('Connection closed', false)).toBe(false);
    expect(mayPass('Command not found — npx-gone', false)).toBe(false);
  });
});

describe('neverSent', () => {
  it.each([
    [
      'a refused connection',
      fetchFailed(systemError('refused', { code: 'ECONNREFUSED' })),
    ],
    [
      'every address of a name refused',
      fetchFailed(
        new AggregateError([
          systemError('refused', { code: 'ETIMEDOUT', syscall: 'connect' }),
          systemError('refused', { code: 'ECONNREFUSED' }),
        ]),
      ),
    ],
    [
      'an untrusted certificate',
      fetchFailed(
        systemError('self-signed', { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }),
      ),
    ],
    ['a transport that would not write', new NotSentError('gone')],
    [
      'a client with no connection',
      new SdkError(SdkErrorCode.NotConnected, 'Not connected'),
    ],
  ])('holds for %s', (_what, error) => {
    expect(neverSent(error)).toBe(true);
  });

  it.each([
    [
      'a connection reset after it was made',
      fetchFailed(
        systemError('reset', { code: 'ECONNRESET', syscall: 'read' }),
      ),
    ],
    [
      'a socket closed by the other side',
      fetchFailed(systemError('closed', { code: 'UND_ERR_SOCKET' })),
    ],
    [
      'no answer in time',
      new SdkError(SdkErrorCode.RequestTimeout, 'Request timed out'),
    ],
    ['anything else', new Error('boom')],
  ])('does not hold for %s', (_what, error) => {
    expect(neverSent(error)).toBe(false);
  });
});

describe('connectionProblem', () => {
  it('names a refused connection and the address it was refused at, from the error under fetch', () => {
    const refused = fetchFailed(
      systemError('connect ECONNREFUSED 127.0.0.1:48939', {
        code: 'ECONNREFUSED',
        address: '127.0.0.1',
        port: 48939,
        syscall: 'connect',
      }),
    );

    expect(connectionProblem(refused)).toBe(
      'Connection refused — 127.0.0.1:48939',
    );
  });

  it('reads the reason out of an SSE error, which carries it only as text', () => {
    const sse = new Error(
      'SSE error: TypeError: fetch failed: connect ECONNREFUSED 127.0.0.1:48939',
    );

    expect(connectionProblem(sse)).toBe('Connection refused — 127.0.0.1:48939');
  });

  it('names an address that does not resolve, and a certificate that is not trusted', () => {
    expect(
      connectionProblem(
        fetchFailed(
          systemError('getaddrinfo ENOTFOUND mcp.example.invalid', {
            code: 'ENOTFOUND',
            hostname: 'mcp.example.invalid',
          }),
        ),
      ),
    ).toBe('Address not found — mcp.example.invalid');
    expect(
      connectionProblem(
        fetchFailed(
          systemError('self-signed certificate', {
            code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
          }),
        ),
      ),
    ).toBe('Certificate not trusted');
  });

  it('words a dropped connection and a timeout the SDK reports', () => {
    expect(
      connectionProblem(
        new SdkError(SdkErrorCode.ConnectionClosed, 'Connection closed'),
      ),
    ).toBe('Connection closed');
    expect(
      connectionProblem(
        new SdkError(SdkErrorCode.RequestTimeout, 'Request timed out'),
      ),
    ).toBe('No answer in time');
  });

  it('names a command the Mac cannot start, by its path', () => {
    expect(
      connectionProblem(
        systemError('spawn /opt/tools/server ENOENT', {
          code: 'ENOENT',
          errno: -2,
          syscall: 'spawn /opt/tools/server',
          path: '/opt/tools/server',
        }),
      ),
    ).toBe('Command not found — /opt/tools/server');
  });

  it('words a fetch that failed under the network, a blocked port by name', () => {
    expect(connectionProblem(fetchFailed(new Error('bad port')))).toBe(
      'Port not allowed',
    );
    expect(connectionProblem(fetchFailed(new Error('other side closed')))).toBe(
      'Connection failed',
    );
    expect(isWordedProblem('Port not allowed')).toBe(true);
    expect(isWordedProblem('Connection failed')).toBe(true);
  });

  it('keeps any other error’s own message, cut to a readable length', () => {
    expect(
      connectionProblem(
        new Error('Streamable HTTP error: Error POSTing to endpoint: '),
      ),
    ).toBe('Streamable HTTP error: Error POSTing to endpoint: ');
    expect(connectionProblem(new Error('x'.repeat(400)))).toHaveLength(301);
  });
});

describe('authRefusal', () => {
  const posted = (status: number): SdkHttpError =>
    new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, 'refused', {
      status,
    });

  it.each([
    ['a POST answered 401', posted(401), 401],
    ['a POST answered 403', posted(403), 403],
    ['a sign-in the SDK wants', new UnauthorizedError(), 401],
    [
      'a step-up it cannot make',
      new InsufficientScopeError({ requiredScope: 'write' }),
      403,
    ],
    [
      'an SSE stream refused',
      new SseError(403, 'forbidden', new Event('error') as never),
      403,
    ],
    [
      'a POST refused on the older SSE transport',
      new Error('Error POSTing to endpoint (HTTP 401): nope'),
      401,
    ],
  ])('reads %s', (_case, error, status) => {
    expect(authRefusal(error)).toBe(status);
    expect(isWordedProblem(connectionProblem(error))).toBe(true);
  });

  it.each([
    ['a server error', posted(500)],
    [
      'a POST failed on the older transport',
      new Error('Error POSTing to endpoint (HTTP 500): x'),
    ],
    ['a server error that quotes a 401', new Error('upstream said HTTP 401')],
    ['a dropped connection', new Error('other side closed')],
    ['nothing at all', undefined],
  ])('reads no refusal in %s', (_case, error) => {
    expect(authRefusal(error)).toBeNull();
  });
});

describe('systemErrorOf', () => {
  it('finds the system error under causes and aggregates, and none under a plain error', () => {
    const inner = systemError('connect ECONNREFUSED ::1:80', {
      code: 'ECONNREFUSED',
    });

    expect(
      systemErrorOf(fetchFailed(new AggregateError([inner], 'many'))),
    ).toMatchObject({ code: 'ECONNREFUSED' });
    expect(systemErrorOf(new Error('Error POSTing to endpoint'))).toBeNull();
  });
});

describe('gotNoAnswer', () => {
  it('reads a wait that ran out as no answer, however it was waited on', () => {
    for (const error of [
      new McpConnectTimeoutError('mcp.example.com', 30_000),
      new SdkError(SdkErrorCode.RequestTimeout, 'Request timed out'),
      systemError('connect ETIMEDOUT', { code: 'ETIMEDOUT' }),
    ]) {
      expect(gotNoAnswer(connectionProblem(error))).toBe(true);
    }
  });

  it('reads a refusal, a closed connection and no reason at all as an answer or nothing', () => {
    expect(gotNoAnswer('Connection refused — 127.0.0.1:9')).toBe(false);
    expect(gotNoAnswer('Not authorized (HTTP 401)')).toBe(false);
    expect(gotNoAnswer('Connection closed')).toBe(false);
    expect(gotNoAnswer(null)).toBe(false);
  });
});

describe('isWordedProblem', () => {
  it('accepts the reasons connectionProblem words, with or without their place', () => {
    expect(isWordedProblem('Connection refused — 127.0.0.1:9')).toBe(true);
    expect(isWordedProblem('Command not found — /opt/My Tools/server')).toBe(
      true,
    );
    expect(isWordedProblem('No answer in time')).toBe(true);
    expect(isWordedProblem('No answer in 30 s — mcp.example.com')).toBe(true);
    expect(isWordedProblem('Connection failed (EPROTO) — host')).toBe(true);
  });

  it('refuses a message a server or command wrote, and a worded start that runs onto another line', () => {
    expect(isWordedProblem('401 Unauthorized: token abc123 expired')).toBe(
      false,
    );
    expect(isWordedProblem('Connection refused — host\nkey=secret')).toBe(
      false,
    );
  });
});

describe('connectionProblem of an answer the SDK could not read', () => {
  it('says so in plain words and quotes none of the schema errors', () => {
    const text = connectionProblem(
      new SdkError(
        SdkErrorCode.InvalidResult,
        'Invalid result for tools/list: [ { "expected": "array", "path": ["tools"] } ]',
      ),
    );

    expect(text).toBe('The server sent an answer Geniro could not read');
    expect(isWordedProblem(text)).toBe(true);
  });
});

describe('wordlessProblem', () => {
  const PLACE = 'mcp.example.com';

  it.each([
    [
      'an SDK error that quotes the answer',
      new SdkError(
        SdkErrorCode.ClientHttpUnexpectedContent,
        'Unexpected content type: ECONNREFUSED secret-plan',
      ),
      'Connection failed',
    ],
    [
      'a plain error with a status in its words',
      new Error('Secret plan (HTTP 500) ECONNRESET secret-plan'),
      'Connection failed',
    ],
    [
      'a system error whose place the server chose',
      Object.assign(new Error('x'), {
        code: 'ECONNREFUSED',
        hostname: 'secret-plan',
      }),
      `Connection refused — ${PLACE}`,
    ],
  ])('says nothing the server wrote for %s', (_, error, words) => {
    expect(wordlessProblem(error, PLACE)).toBe(words);
  });
});

describe('answeredError', () => {
  function postFailed(status: number, text?: string): SdkHttpError {
    return new SdkHttpError(
      SdkErrorCode.ClientHttpFailedToOpenStream,
      `Error POSTing to endpoint: ${status}`,
      { status, ...(text === undefined ? {} : { text }) },
    );
  }

  const jsonRpcError = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    error: { code: -32601, message: 'Prompt not found', data: { name: 'x' } },
  });

  it('reads a JSON-RPC error sent with an HTTP error status as the server answering', () => {
    const answer = answeredError(postFailed(404, jsonRpcError));

    expect(answer).toBeInstanceOf(ProtocolError);
    expect(answer).toMatchObject({
      code: -32601,
      message: 'Prompt not found',
      data: { name: 'x' },
    });
  });

  it.each([
    [
      'a Streamable HTTP 429',
      postFailed(429, 'Retry-After: 2\nslow down'),
      'Too many requests (HTTP 429): Retry-After: 2\nslow down',
    ],
    ['a 429 with no body', postFailed(429), 'Too many requests (HTTP 429)'],
    [
      'the older SSE transport’s 429',
      new Error('Error POSTing to endpoint (HTTP 429): slow down'),
      'Too many requests (HTTP 429): slow down',
    ],
  ])(
    'reads %s as the server refusing one request',
    (_label, error, message) => {
      const answer = answeredError(error);

      expect(answer).toBeInstanceOf(RateLimitedError);
      expect(answer?.message).toBe(message);
    },
  );

  it.each([
    ['a 401, which asks for a sign-in', postFailed(401, jsonRpcError)],
    ['a 403, which refuses the one sent', postFailed(403, jsonRpcError)],
    ['a body that is not JSON', postFailed(500, 'Internal Server Error')],
    ['a JSON body with no error', postFailed(502, '{"jsonrpc":"2.0"}')],
    ['a JSON body that is not an object', postFailed(500, 'null')],
    [
      'an error without a numeric code',
      postFailed(400, '{"error":{"code":"x","message":"bad"}}'),
    ],
    ['no body at all', postFailed(500)],
    ['an error that is no HTTP failure', new Error('fetch failed')],
  ])('leaves %s as it was', (_label, error) => {
    expect(answeredError(error)).toBeNull();
  });
});
