import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { requestAgentVocabulary } from './chats/agent-vocabulary-request';
import {
  SEND_TIMED_OUT,
  SEND_UNREACHABLE,
  sendFailureOf,
} from './chats/send-failure';
import {
  MAX_ATTACHMENTS,
  PHONE_ATTACHMENT_BYTES,
} from './chats/use-attachments';
import {
  createDaemonApis,
  daemonAnswerLost,
  daemonErrorCode,
  daemonErrorDetail,
  daemonErrorStatus,
  describeDaemonError,
  describeSaveFailure,
  isRunBusyError,
  MCP_ROUTE_TIMEOUT_MS,
  readableDaemonError,
  REQUEST_TIMEOUT_MS,
  SYSTEM_ANALYSIS_TIMEOUT_MS,
} from './daemon-api';
import { daemonRequests } from './debug/ui-freeze-recorder';
import { RemoteChannelDeniedError } from './remote/install-remote-bridge';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 8123,
  token: 'tok',
  version: '1',
  startedAt: '2026-01-01T00:00:00.000Z',
};

function stubFetch(response: Partial<Response> & { ok: boolean }) {
  const fetchMock = vi.fn().mockResolvedValue({
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(''),
    clone(): unknown {
      return this;
    },
    status: 200,
    ...response,
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const initOf = (fetchMock: ReturnType<typeof stubFetch>): RequestInit =>
  fetchMock.mock.calls[0]?.[1] as RequestInit;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createDaemonApis', () => {
  it('asks the daemon once when two screens ask the same vocabulary question at the same moment', async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () =>
        Promise.resolve({
          models: [],
          efforts: [],
          contextWindows: [],
          modelParameters: [],
        }),
    });

    await Promise.all([
      requestAgentVocabulary(
        createDaemonApis(handle).agents,
        'claude',
        null,
        null,
      ),
      requestAgentVocabulary(
        createDaemonApis({ ...handle }).agents,
        'claude',
        null,
        null,
      ),
    ]);

    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/v1/agents/vocabulary'),
      ),
    ).toHaveLength(1);
  });

  it('sends one request for the same list several screens ask at the same moment, and each reads its own answer', async () => {
    const fetchMock = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', fetchMock);
    const { projects, teams } = createDaemonApis(handle);

    const answers = await Promise.all([
      projects.listProjects(),
      projects.listProjects(),
      teams.listTeams(),
    ]);

    expect(answers).toEqual([[], [], []]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks again for a list wanted while an earlier read of it is still out, since it may follow a change', async () => {
    const answers: ((response: Response) => void)[] = [];
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answers.push(resolve);
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { projects } = createDaemonApis(handle);

    const first = projects.listProjects();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    const second = projects.listProjects();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers.forEach((answer) => answer(Response.json([])));

    await expect(Promise.all([first, second])).resolves.toEqual([[], []]);
  });

  it('never merges two writes', async () => {
    const fetchMock = vi.fn(async () => Response.json({ id: 'x' }));
    vi.stubGlobal('fetch', fetchMock);
    const { chats } = createDaemonApis(handle);
    const createChatDto = { agentKind: 'claude', cwd: '/w' } as const;

    await Promise.all([
      chats.createChat({ createChatDto }),
      chats.createChat({ createChatDto }),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([204, 205, 304])(
    'reads a %i by its status, though Chromium gives it a body',
    async (status) => {
      const answer = new Response('');
      Object.defineProperties(answer, {
        status: { value: status },
        ok: { value: status < 300 },
      });
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer));
      expect(answer.body).not.toBeNull();

      await expect(
        createDaemonApis(handle)
          .schedules.deleteSchedule({ scheduleId: 's1' })
          .then(() => status, daemonErrorStatus),
      ).resolves.toBe(status);
    },
  );

  it('builds a new client for a new launch token', () => {
    expect(createDaemonApis({ ...handle, token: 'next' })).not.toBe(
      createDaemonApis(handle),
    );
  });

  it('lists each request in the freeze recorder by path, without its query', async () => {
    stubFetch({
      ok: true,
      json: () => Promise.resolve([]),
      headers: new Headers({ 'content-length': '2048' }),
    });

    await createDaemonApis(handle).chats.listChats({ scope: 'all', limit: 5 });

    expect(daemonRequests.around(0, performance.now() + 1).at(-1)).toEqual({
      method: 'GET',
      path: '/v1/chats',
      ms: expect.any(Number) as number,
      status: 200,
      bytes: 2048,
      open: false,
    });
  });

  it('sends the bearer token and a JSON body to the daemon base URL', async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () => Promise.resolve({ id: 'x' }),
    });

    const run = await createDaemonApis(handle).chats.createChat({
      createChatDto: { agentKind: 'claude', cwd: '/w' },
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8123/v1/chats');
    const init = initOf(fetchMock);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
    });
    expect(init.body).toBe(JSON.stringify({ agentKind: 'claude', cwd: '/w' }));
    expect(run).toEqual({ id: 'x' });
  });

  it('binds the projects client to the launch', async () => {
    const fetchMock = stubFetch({ ok: true, json: () => Promise.resolve([]) });

    await createDaemonApis(handle).projects.listProjects();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://127.0.0.1:8123/v1/projects',
    );
    expect(initOf(fetchMock).headers).toMatchObject({
      Authorization: 'Bearer tok',
    });
  });

  it('binds the tasks client, carrying the status it believes the card is in', async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () => Promise.resolve({ id: 't1' }),
    });

    await createDaemonApis(handle).tasks.moveTaskStatus({
      taskId: 't1',
      moveTaskStatusDto: { from: 'todo', to: 'in_progress' },
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://127.0.0.1:8123/v1/tasks/t1/status',
    );
    const init = initOf(fetchMock);
    expect(init.method).toBe('PATCH');
    // `from` has to ride the body. The daemon answers TASK_STATUS_CONFLICT when
    // the card left that column since the read, and a client that dropped the
    // field would turn a detectable race into a silent last-writer-wins.
    expect(init.body).toBe(JSON.stringify({ from: 'todo', to: 'in_progress' }));
  });

  it('sends a bodyless POST WITHOUT a content-type header', async () => {
    // The cancel routes are bodyless POSTs; an application/json claim with an
    // empty body is rejected by Fastify (FST_ERR_CTP_EMPTY_JSON_BODY), which
    // broke Stop for chats and team runs alike.
    const fetchMock = stubFetch({ ok: true });

    await createDaemonApis(handle).chats.cancelChat({ runId: 'r1' });

    const init = initOf(fetchMock);
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
  });

  it('puts a query parameter on the URL', async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () => Promise.resolve({ items: [], anchors: [] }),
    });

    await createDaemonApis(handle).chats.listRunItems({
      runId: 'r1',
      afterSeq: 7,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://127.0.0.1:8123/v1/chats/r1/items?afterSeq=7',
    );
  });

  it('reads rows in one request, pictures in them or not: only a page about to be drawn asks for their sizes', async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () =>
        Promise.resolve({
          items: [{ kind: 'message', payload: { text: '![a](/tmp/a.png)' } }],
          anchors: [],
        }),
    });

    await createDaemonApis(handle).chats.listRunItems({ runId: 'r1' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws the uniform error shape with the response detail', async () => {
    stubFetch({
      ok: false,
      status: 400,
      text: () => Promise.resolve('HANDOFF_NODE_REQUIRED'),
    });

    // This exact format is load-bearing: the renderer surfaces it verbatim and
    // Chats' 404-detection parses the "(status)" segment.
    await expect(
      createDaemonApis(handle).handoff.resolveHandoff({ runId: 'r1' }),
    ).rejects.toThrow(
      'daemon GET /v1/handoff/runs/r1 failed (400): HANDOFF_NODE_REQUIRED',
    );
  });

  it('omits the detail suffix when the error body is unreadable', async () => {
    stubFetch({
      ok: false,
      status: 502,
      text: () => Promise.reject(new Error('stream gone')),
    });

    await expect(createDaemonApis(handle).teams.listTeams()).rejects.toThrow(
      /daemon GET \/v1\/teams failed \(502\)$/,
    );
  });

  it('names the query string in the error route, not just the path', async () => {
    stubFetch({ ok: false, status: 404, text: () => Promise.resolve('') });

    await expect(
      createDaemonApis(handle).chats.listRunItems({ runId: 'r1', afterSeq: 3 }),
    ).rejects.toThrow('daemon GET /v1/chats/r1/items?afterSeq=3 failed (404)');
  });

  it('bounds every request with an abort timeout — a wedged daemon route must not hang its renderer action forever', async () => {
    const fetchMock = stubFetch({ ok: true, json: () => Promise.resolve([]) });

    await createDaemonApis(handle).teams.listTeams();

    expect(initOf(fetchMock).signal).toBeInstanceOf(AbortSignal);
    // The ceiling stays sane for a local daemon: generous enough for a slow
    // cold route, far below the old forever.
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
    expect(REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});

describe('createDaemonApis after a daemon restart', () => {
  const restarted: DaemonHandle = { ...handle, port: 9001, token: 'new' };
  const withClone = <T extends object>(r: T) => ({
    ...r,
    clone() {
      return this;
    },
  });
  const refused = withClone({
    ok: false,
    status: 403,
    text: () => Promise.resolve(''),
  });
  const accepted = withClone({
    ok: true,
    status: 200,
    json: () => Promise.resolve([]),
  });

  function stubCurrent(current: DaemonHandle | null) {
    vi.stubGlobal('window', {
      geniro: { getDaemonHandle: () => Promise.resolve(current) },
    });
  }

  function stubResponses(...responses: object[]) {
    const fetchMock = vi.fn();
    for (const r of responses) {
      fetchMock.mockResolvedValueOnce(r);
    }
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('re-sends a refused request once to the current handle with its token', async () => {
    stubCurrent(restarted);
    const fetchMock = stubResponses(refused, accepted);

    await expect(
      createDaemonApis(handle).projects.listProjects(),
    ).resolves.toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'http://127.0.0.1:9001/v1/projects',
    );
    expect((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).toMatchObject(
      { Authorization: 'Bearer new' },
    );
  });

  it('does not re-send when the current handle holds the same token', async () => {
    stubCurrent(handle);
    const fetchMock = stubResponses(refused);

    await expect(
      createDaemonApis(handle).projects.listProjects(),
    ).rejects.toThrow('daemon GET /v1/projects failed (403)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not re-send when the current token is blank (a paired phone)', async () => {
    stubCurrent({ ...restarted, token: '' });
    const fetchMock = stubResponses(refused);

    await expect(
      createDaemonApis(handle).projects.listProjects(),
    ).rejects.toThrow('failed (403)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns the second refusal as the error without a third request', async () => {
    stubCurrent(restarted);
    const fetchMock = stubResponses(refused, refused, accepted);

    await expect(
      createDaemonApis(handle).projects.listProjects(),
    ).rejects.toThrow('failed (403)');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never re-sends a 500', async () => {
    stubCurrent(restarted);
    const fetchMock = stubResponses(
      withClone({ ...refused, status: 500 }),
      accepted,
    );

    await expect(
      createDaemonApis(handle).projects.listProjects(),
    ).rejects.toThrow('failed (500)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('daemonErrorStatus', () => {
  it('reads the status out of an error the transport itself produced', async () => {
    // Not a hand-written string: the parser is pinned against the real
    // middleware's output, so a change to that format fails HERE rather than
    // silently turning every 404 into "unknown" in the UI.
    stubFetch({
      ok: false,
      status: 404,
      text: () => Promise.resolve('TEAM_NOT_FOUND'),
    });

    const err = await createDaemonApis(handle)
      .teams.getTeam({ slug: 'gone' })
      .catch((caught: unknown) => caught);

    expect(daemonErrorStatus(err)).toBe(404);
  });

  it('is null for anything that is not a daemon response error', async () => {
    // A timeout, an abort, a thrown string — none of them carry a status, and
    // reporting one would let a caller act on a failure it never diagnosed.
    expect(
      daemonErrorStatus(new Error('The operation was aborted')),
    ).toBeNull();
    expect(daemonErrorStatus('failed (404)')).toBeNull();
    expect(daemonErrorStatus(undefined)).toBeNull();
  });
});

describe('the MCP route budget', () => {
  it('exceeds the daemon’s own deadline for the same command', () => {
    // The invariant no test could otherwise span: `CLAUDE_MCP_LIST_TIMEOUT_MS`
    // in the daemon package is 45s, and the client must give up strictly
    // LATER — otherwise it aborts first and the daemon's specific sentence
    // about what went wrong never reaches the panel, which is the whole reason
    // this route has a budget of its own. Restated here rather than imported:
    // the renderer does not depend on the daemon package, so a change there
    // has to be mirrored here, and this assertion is what makes the obligation
    // visible when it is not.
    const DAEMON_MCP_LIST_TIMEOUT_MS = 45_000;
    expect(MCP_ROUTE_TIMEOUT_MS).toBeGreaterThan(DAEMON_MCP_LIST_TIMEOUT_MS);
    // ...and it is genuinely an override, not the shared ceiling under a new
    // name — the shared one is what it exists to escape.
    expect(MCP_ROUTE_TIMEOUT_MS).toBeGreaterThan(REQUEST_TIMEOUT_MS);
  });
});

describe('the system-analysis budget', () => {
  it('is an override above the shared ceiling, not the ceiling under a new name', () => {
    expect(SYSTEM_ANALYSIS_TIMEOUT_MS).toBeGreaterThan(REQUEST_TIMEOUT_MS);
  });
});

describe('describeDaemonError on a Mac-only action a paired phone pressed', () => {
  it('says it can only be done on the Mac, never the channel it was refused on', () => {
    const err = new RemoteChannelDeniedError({
      code: 'REMOTE_CHANNEL_DENIED',
      channel: 'geniro:pickTeamImport',
      reason: 'opens a native file picker on the computer running geniro',
    });

    expect(describeDaemonError(err)).toBe('That can only be done on your Mac.');
  });
});

describe('a request that carries a picture or a file over a slow link', () => {
  const pictures = 'A'.repeat(1_050_000);

  /** A link that takes a request's body at `bytesPerSecond` and then answers it; 0 takes none. */
  function stubUplink(bytesPerSecond: number): void {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const clock = new AbortController();
      setTimeout(
        () => clock.abort(new DOMException('signal timed out', 'TimeoutError')),
        ms,
      );
      return clock.signal;
    });
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init.signal!.addEventListener('abort', () =>
            reject(init.signal!.reason),
          );
          const body = typeof init.body === 'string' ? init.body : '';
          if (bytesPerSecond > 0) {
            setTimeout(
              () => resolve(Response.json({ id: 'i1' }, { status: 201 })),
              (body.length / bytesPerSecond) * 1_000,
            );
          }
        }),
    );
  }

  type Apis = ReturnType<typeof createDaemonApis>;

  const sendPictures = (apis: Apis, data = pictures): Promise<unknown> =>
    apis.chats.sendChatMessage({
      runId: 'r1',
      sendMessageDto: {
        text: 'look',
        clientMessageId: 'm1',
        images: [{ mediaType: 'image/png', data }],
      },
    });

  /** How long `request` took to fail, and with what; null for an answer. */
  async function failureOf(
    request: (apis: Apis) => Promise<unknown>,
  ): Promise<{ afterMs: number; error: unknown } | null> {
    const startedAt = Date.now();
    const outcome = request(createDaemonApis(handle)).then(
      () => null,
      (error: unknown) => ({ afterMs: Date.now() - startedAt, error }),
    );
    await vi.runAllTimersAsync();
    return outcome;
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each<[string, (apis: Apis) => Promise<unknown>]>([
    ['a chat message', sendPictures],
    [
      'a team’s first message',
      (apis) =>
        apis.teams.startTeamRun({
          slug: 'dev',
          runTeamDto: {
            runId: 'r1',
            cwd: '/repo',
            prompt: 'look',
            images: [{ mediaType: 'image/png', data: pictures }],
          },
        }),
    ],
    [
      'a file of a new task',
      (apis) =>
        apis.tasks.uploadTaskFile({
          taskId: 't1',
          uploadTaskFileDto: { name: 'trace.zip', data: pictures },
        }),
    ],
  ])(
    'waits for %s that needs longer than an ordinary request to go up',
    async (_what, request) => {
      stubUplink(28_000);

      expect(await failureOf(request)).toBeNull();
    },
  );

  it('still ends a send with pictures as unanswered when the link is dead, within five minutes at any size', async () => {
    stubUplink(0);

    const usual = await failureOf((apis) => sendPictures(apis));
    const largest = await failureOf((apis) =>
      sendPictures(apis, pictures.repeat(50)),
    );

    expect(daemonAnswerLost(usual?.error)).toBe(true);
    expect(usual?.afterMs).toBeLessThan(2 * 60_000);
    expect(daemonAnswerLost(largest?.error)).toBe(true);
    expect(largest?.afterMs).toBe(5 * 60_000);
  });

  it('gets a message with the most pictures a phone sends through a 28 KB/s uplink', async () => {
    stubUplink(28_000);
    const picture = 'A'.repeat(Math.ceil(PHONE_ATTACHMENT_BYTES / 3) * 4);

    const outcome = await failureOf((apis) =>
      apis.chats.sendChatMessage({
        runId: 'r1',
        sendMessageDto: {
          text: 'look',
          clientMessageId: 'm1',
          images: Array.from({ length: MAX_ATTACHMENTS }, () => ({
            mediaType: 'image/jpeg' as const,
            data: picture,
          })),
        },
      }),
    );

    expect(outcome).toBeNull();
  });

  it('gives a read no longer than before', async () => {
    stubUplink(0);

    const read = await failureOf((apis) => apis.teams.listTeams());

    expect(read?.afterMs).toBe(REQUEST_TIMEOUT_MS);
  });
});

describe('a message whose answer is lost on a slow link', () => {
  /** WebKit's word for a request its own timeout cut, where Chromium says `TimeoutError`. */
  const webkitAbort = () => new DOMException('Fetch is aborted', 'AbortError');

  function cutBody(signal: AbortSignal): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(webkitAbort()));
      },
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [
      'before its headers',
      (signal: AbortSignal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(webkitAbort()));
        }),
    ],
    [
      'after its headers, in the body',
      (signal: AbortSignal) =>
        Promise.resolve(
          new Response(cutBody(signal), {
            status: 201,
            headers: { 'content-type': 'application/json' },
          }),
        ),
    ],
  ])(
    'reads as timed out, never as “Fetch is aborted”, when an iPhone gives up %s',
    async (_when, answer) => {
      const clock = new AbortController();
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init: RequestInit) => answer(init.signal!)),
      );

      const sent = createDaemonApis(handle)
        .chats.sendChatMessage({
          runId: 'r1',
          sendMessageDto: { text: 'hi', clientMessageId: 'm1' },
        })
        .catch((caught: unknown) => caught);
      await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
      clock.abort(new DOMException('signal timed out', 'TimeoutError'));
      const err = await sent;

      expect(daemonAnswerLost(err)).toBe(true);
      expect(sendFailureOf(err).message).toBe(SEND_TIMED_OUT.box);
    },
  );

  it.each([
    ['the phone’s gateway', 502, 'daemon unreachable'],
    ['a dropped socket', 502, ''],
    ['a tunnel', 504, '<html>gateway timeout</html>'],
  ])(
    'says Geniro could not be reached when %s answers in the daemon’s place',
    async (_who, status, body) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(body, { status }))),
      );

      const err = await createDaemonApis(handle)
        .chats.sendChatMessage({
          runId: 'r1',
          sendMessageDto: { text: 'hi', clientMessageId: 'm1' },
        })
        .catch((caught: unknown) => caught);

      expect(daemonAnswerLost(err)).toBe(true);
      expect(sendFailureOf(err).message).toBe(SEND_UNREACHABLE.box);
    },
  );

  it.each([
    ['MACHINE_ANSWER_LOST', true],
    ['MACHINE_UNREACHABLE', false],
  ])(
    'tells a server’s lost answer from a request that never left (%s)',
    async (code, lost) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Promise.resolve(
            new Response(JSON.stringify({ code, message: 'Dev server' }), {
              status: 409,
            }),
          ),
        ),
      );

      const err = await createDaemonApis(handle)
        .chats.sendChatMessage({
          runId: 'r1',
          sendMessageDto: { text: 'hi', clientMessageId: 'm1' },
        })
        .catch((caught: unknown) => caught);

      expect(daemonAnswerLost(err)).toBe(lost);
    },
  );

  it('takes an answer the daemon confirmed with no content as sent, once', async () => {
    const fetchMock = vi.fn(() => {
      const confirmed = new Response(null, { status: 204 });
      Object.defineProperties(confirmed, {
        body: { value: new ReadableStream() },
        arrayBuffer: { value: () => Promise.resolve(new ArrayBuffer(0)) },
      });
      return Promise.resolve(confirmed);
    });
    vi.stubGlobal('fetch', fetchMock);

    await createDaemonApis(handle).chats.answerWithImages({
      runId: 'r1',
      requestId: 'q1',
      answerWithImagesDto: { answer: 'UTC', images: [] },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads as lost when the connection drops in the body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              start: (controller) =>
                controller.error(new TypeError('Load failed')),
            }),
            { status: 201, headers: { 'content-type': 'application/json' } },
          ),
        ),
      ),
    );

    const err = await createDaemonApis(handle)
      .chats.sendChatMessage({
        runId: 'r1',
        sendMessageDto: { text: 'hi', clientMessageId: 'm1' },
      })
      .catch((caught: unknown) => caught);

    expect(daemonAnswerLost(err)).toBe(true);
  });
});

describe('describeDaemonError on a request the client gave up on', () => {
  it('says the daemon did not answer in time when the request timed out through the real client', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValue(
          new DOMException('signal timed out', 'TimeoutError'),
        ),
    );

    const err = await createDaemonApis(handle)
      .teams.listTeams()
      .catch((caught: unknown) => caught);

    expect(describeDaemonError(err)).toBe(
      'The daemon did not answer in time — it may still finish the request.',
    );
  });

  it('says the daemon could not be reached, with the transport’s own reason, for any other fetch failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );

    const err = await createDaemonApis(handle)
      .teams.listTeams()
      .catch((caught: unknown) => caught);

    expect(describeDaemonError(err)).toBe(
      'Could not reach the daemon — Failed to fetch',
    );
  });

  it('names the method and route of a request that got no answer, never the runtime’s interceptor boilerplate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );

    const err = await createDaemonApis(handle)
      .teams.listTeams()
      .catch((caught: unknown) => caught);

    expect(String(err)).toBe(
      'FetchError: daemon GET /v1/teams failed (no answer): Failed to fetch',
    );
    expect(daemonErrorStatus(err)).toBeNull();
  });

  it('keeps the daemon’s own sentence and a plain error’s message as they were', () => {
    expect(
      describeDaemonError(
        new Error(
          'daemon POST /v1/system-analyses failed (409): {"code":"SYSTEM_ANALYSIS_NOTHING","message":"Nothing to analyse."}',
        ),
      ),
    ).toBe('Nothing to analyse.');
    expect(describeDaemonError(new Error('boom'))).toBe('boom');
  });
});

describe('readableDaemonError', () => {
  const envelope =
    'daemon GET /v1/background-jobs?limit=8 failed (500): {"statusCode":500,"code":"INTERNAL","fields":[]}';

  it('reads the envelope out of an error turned into text with String(err)', () => {
    expect(readableDaemonError(`Error: ${envelope}`)).toBe(
      'The daemon answered with an error (500).',
    );
  });

  it('keeps a screen’s own words before the envelope and reads the daemon’s sentence', () => {
    expect(
      readableDaemonError(
        'Could not load team terminal targets: daemon GET /v1/teams/x failed (409): {"code":"X","message":"The team is busy."}',
      ),
    ).toBe('Could not load team terminal targets: The team is busy.');
  });

  it('leaves text that holds no envelope as it is', () => {
    expect(readableDaemonError('Nothing to analyse.')).toBe(
      'Nothing to analyse.',
    );
  });

  it('turns an error with no daemon sentence into words, never its JSON', () => {
    expect(describeDaemonError(new Error(envelope))).toBe(
      'The daemon answered with an error (500).',
    );
  });
});

describe('daemonErrorCode', () => {
  // The exact banner the user photographed — the real observable, not a string
  // this spec invented. If the parse regresses, the composer stops queueing and
  // renders this JSON at the user again.
  const runBusy = new Error(
    'daemon POST /v1/chats/737f7131-5feb-4878-a873-0eb94be951be/messages failed (409): ' +
      '{"statusCode":409,"code":"RUN_BUSY","message":"a turn is already in progress for this run",' +
      '"fullMessage":"[RUN_BUSY] a turn is already in progress for this run","fields":[]}',
  );

  it('reads the code out of the daemon’s JSON body', () => {
    expect(daemonErrorCode(runBusy)).toBe('RUN_BUSY');
  });

  it('is null when the body is not the daemon’s JSON shape', () => {
    expect(
      daemonErrorCode(
        new Error(
          'daemon GET /v1/chats failed (502): <html>bad gateway</html>',
        ),
      ),
    ).toBeNull();
  });

  it('is null when there is no body at all', () => {
    expect(
      daemonErrorCode(new Error('daemon GET /v1/chats failed (500)')),
    ).toBeNull();
  });

  it('is null for anything that is not a daemon error', () => {
    expect(daemonErrorCode(new Error('TimeoutError'))).toBeNull();
    expect(daemonErrorCode('RUN_BUSY')).toBeNull();
  });
});

describe('isRunBusyError', () => {
  const runBusy = new Error(
    'daemon POST /v1/chats/737f7131-5feb-4878-a873-0eb94be951be/messages failed (409): ' +
      '{"statusCode":409,"code":"RUN_BUSY","message":"a turn is already in progress for this run"}',
  );

  it('recognises the daemon’s busy answer', () => {
    expect(isRunBusyError(runBusy)).toBe(true);
  });

  // The reason this is a named predicate and not `includes('RUN_BUSY')`: a run
  // id, a cwd or a prompt echoed into some other error can carry the word, and
  // queueing on that would silently swallow a real failure.
  it('does not fire on an unrelated error that merely says RUN_BUSY', () => {
    expect(
      isRunBusyError(
        new Error(
          'daemon GET /v1/chats/RUN_BUSY-branch/items failed (404): {}',
        ),
      ),
    ).toBe(false);
  });

  it('does not fire on a 409 carrying some other code', () => {
    expect(
      isRunBusyError(
        new Error(
          'daemon POST /v1/chats/x/messages failed (409): {"code":"RUN_DELETED"}',
        ),
      ),
    ).toBe(false);
  });

  // The three cases above all carry a PARSEABLE `code`, so each returns at the
  // structured branch or the status check — replacing the regex fallback with
  // `return false` left every one of them green. The tolerant half was the
  // whole reason the doc block singles it out: an unrecognised body drops the
  // user's message into a red banner instead of the queue.
  it('still queues on a 409 whose body is not the daemon’s JSON envelope', () => {
    expect(
      isRunBusyError(
        new Error(
          'daemon POST /v1/chats/x/messages failed (409): RUN_BUSY — a turn is already in progress',
        ),
      ),
    ).toBe(true);
  });

  it('holds the word boundary, so a longer code is not read as RUN_BUSY', () => {
    // Pins the `\b` rather than a bare `includes`: a future `RUN_BUSYX` would
    // otherwise be silently queued as though it were this one.
    expect(
      isRunBusyError(
        new Error('daemon POST /v1/chats/x/messages failed (409): RUN_BUSYX'),
      ),
    ).toBe(false);
  });
});

describe('daemonErrorDetail', () => {
  it('reads the sentence the daemon wrote beside its code', () => {
    // What the approval chip shows when a turn cannot be re-moded. Without it
    // the user got the whole `daemon PATCH … failed (409): {"code":…}`
    // envelope in a red strip — raw JSON as an error message, which is the
    // defect the queue fix removed from `send()` and left here.
    expect(
      daemonErrorDetail(
        new Error(
          'daemon PATCH /v1/chats/x/settings failed (409): ' +
            '{"statusCode":409,"code":"RUN_BUSY","message":"this turn is running without a permission gate, so its approval mode cannot be changed until it settles"}',
        ),
      ),
    ).toBe(
      'this turn is running without a permission gate, so its approval mode cannot be changed until it settles',
    );
  });

  it('names the limit a text went past, and the field of any other refused value', () => {
    const refusal = (name: string, message: string): Error =>
      new Error(
        `daemon POST /v1/chats/x/analyses failed (403): ${JSON.stringify({
          code: 'VALIDATION_ERROR',
          message: 'Validation exceptions',
          fields: [{ name, message, path: name }],
        })}`,
      );

    expect(
      daemonErrorDetail(
        refusal('focus', 'Too big: expected string to have <=4000 characters'),
      ),
    ).toBe('The text is too long: 4,000 characters at most.');
    expect(
      daemonErrorDetail(
        refusal('focus', 'must not contain control characters'),
      ),
    ).toBe('The daemon refused focus: must not contain control characters');
  });

  it('says nothing rather than guessing when the body is not the daemon’s', () => {
    expect(
      daemonErrorDetail(
        new Error(
          'daemon GET /v1/chats failed (502): <html>bad gateway</html>',
        ),
      ),
    ).toBeNull();
    expect(daemonErrorDetail(new Error('socket hang up'))).toBeNull();
    // Present but empty is still nothing to show.
    expect(
      daemonErrorDetail(
        new Error('daemon GET /v1/chats failed (409): {"message":"   "}'),
      ),
    ).toBeNull();
  });
});

describe('describeSaveFailure', () => {
  const tail = 'Your edits are kept; try again.';

  it.each([
    ['EACCES', 'Geniro has no permission to write its file'],
    ['EPERM', 'Geniro has no permission to write its file'],
    ['ENOSPC', 'the disk is full'],
    ['EROFS', 'its folder is read-only'],
  ])('says in words why %s refused the save', (code, reason) => {
    const err = new Error(
      `daemon PUT /v1/teams/dev-team failed (500): {"code":"${code}"}`,
    );

    expect(describeSaveFailure(err, 'the team')).toBe(
      `Couldn’t save the team — ${reason}. ${tail}`,
    );
  });

  it('shows the daemon’s own sentence when it wrote one', () => {
    const err = new Error(
      'daemon PUT /v1/teams/dev-team failed (500): {"code":"WRITE","message":"the team file is locked"}',
    );

    expect(describeSaveFailure(err, 'the team')).toBe(
      `Couldn’t save the team — the team file is locked. ${tail}`,
    );
  });

  it('never shows the raw envelope, even with no sentence in it', () => {
    const err = new Error(
      'daemon PUT /v1/teams/dev-team failed (500): {"statusCode":500}',
    );
    const text = describeSaveFailure(err, 'the team');

    expect(text).toBe(
      `Couldn’t save the team — the daemon refused the write. ${tail}`,
    );
    expect(text).not.toContain('{');
    expect(text).not.toContain('failed (500)');
  });

  it('reads a plain error’s message', () => {
    expect(
      describeSaveFailure(new Error('Internal server error'), 'the team'),
    ).toBe(`Couldn’t save the team — Internal server error. ${tail}`);
  });
});
