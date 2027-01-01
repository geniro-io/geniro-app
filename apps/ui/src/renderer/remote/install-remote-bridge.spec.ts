// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { IPC } from '../../shared/contracts';
import {
  REMOTE_EVENT_DAEMON_STARTING,
  REMOTE_EVENT_MACHINES,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_EVENTS,
} from '../../shared/remote';
import { SEND_UNREACHABLE, sendFailureOf } from '../chats/send-failure';
import { daemonBaseUrl } from '../daemon-api';
import {
  announceRemoteSettingsChanged,
  gatewayHandle,
  installRemoteBridge,
  RemoteChannelDeniedError,
} from './install-remote-bridge';

const REAL_HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '1.0.0',
  startedAt: '2026-09-23T00:00:00.000Z',
};

describe('gatewayHandle', () => {
  // Reported from a phone on a trycloudflare address: "websocket error
  // (…trycloudflare.com:0)". An https page on the default port has an EMPTY
  // `location.port`, which read as port 0, and the scheme stayed http.
  it('dials https on 443 when the page came through a tunnel on the default port', () => {
    const handle = gatewayHandle(REAL_HANDLE, {
      hostname: 'baltimore-travelling.trycloudflare.com',
      port: '',
      protocol: 'https:',
    });
    expect(daemonBaseUrl(handle)).toBe(
      'https://baltimore-travelling.trycloudflare.com:443',
    );
    expect(handle.token).toBe('');
  });

  it('keeps plain http and the gateway port on the Wi-Fi', () => {
    const handle = gatewayHandle(REAL_HANDLE, {
      hostname: '192.168.1.20',
      port: '47616',
      protocol: 'http:',
    });
    expect(daemonBaseUrl(handle)).toBe('http://192.168.1.20:47616');
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('installRemoteBridge', () => {
  afterEach(() => {
    delete (window as { geniro?: unknown }).geniro;
    vi.unstubAllGlobals();
  });

  // The shim DEFINES `window.geniro`, so a live `window.geniro === undefined`
  // reading of "am I in a browser" answers its own question away: after this
  // call it would say "not remote" on a phone, the pairing screen would never
  // render, and every bridge call would 401 with nothing on screen saying why.
  it('does not make isRemoteRuntime() answer false by installing the bridge', async () => {
    const { isRemoteRuntime } = await import('./remote-session');
    expect(isRemoteRuntime()).toBe(true);

    installRemoteBridge();

    expect(window.geniro).toBeDefined();
    expect(isRemoteRuntime()).toBe(true);
  });

  it('leaves a real preload bridge alone', () => {
    const marker = {} as unknown as typeof window.geniro;
    window.geniro = marker;

    installRemoteBridge();

    expect(window.geniro).toBe(marker);
  });

  it('says Geniro could not be reached when the connection drops in the middle of an answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start: (controller) =>
              controller.error(new TypeError('Load failed')),
          }),
          { status: 200 },
        ),
      ),
    );
    installRemoteBridge();

    const err = await window.geniro
      .getStatus()
      .catch((caught: unknown) => caught);

    expect(sendFailureOf(err).message).toBe(SEND_UNREACHABLE.box);
  });

  it('installs a shim that posts {channel, args} and resolves the reply value', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, { value: { onboardingComplete: true } }),
      );
    vi.stubGlobal('fetch', fetchMock);

    installRemoteBridge();
    const result = await window.geniro.getStatus();

    expect(result).toEqual({ onboardingComplete: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(REMOTE_ROUTE_BRIDGE);
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(init.body as string)).toEqual({
      channel: IPC.getStatus,
      args: [],
    });
  });

  it('leaves the connections to the chat while the Mac checks its agents and pull requests', async () => {
    const sent: {
      channel: string;
      args: unknown[];
      answer: (value: unknown) => void;
      lose: () => void;
    }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            sent.push({
              ...(JSON.parse(init.body as string) as {
                channel: string;
                args: unknown[];
              }),
              answer: (value) => resolve(jsonResponse(200, { value })),
              lose: () => reject(new TypeError('Load failed')),
            });
          }),
      ),
    );
    const settle = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    const of = (channel: string): typeof sent =>
      sent.filter((call) => call.channel === channel);
    installRemoteBridge();
    const pullRequest = (number: number) => ({
      owner: 'o',
      repo: 'r',
      number,
      url: `https://github.com/o/r/pull/${number}`,
    });

    const held = window.geniro.detectClis({ maxAgeMs: 60_000 });
    const lost = held.catch(() => 'lost');
    const fresh = window.geniro.detectClis();
    const freshToo = window.geniro.detectClis();
    const background = { background: true };
    void window.geniro.getPullRequestsByRef([pullRequest(1)], background);
    void window.geniro.getPullRequestsByRef([pullRequest(2)], background);
    void window.geniro.getSettings();
    await settle();

    expect(of(IPC.detectClis).map(({ args }) => args)).toEqual([
      [{ maxAgeMs: 60_000 }],
    ]);
    expect(of(IPC.getPullRequestsByRef)).toHaveLength(1);
    expect(of(IPC.getSettings)).toHaveLength(1);

    of(IPC.detectClis)[0]!.lose();
    expect(await lost).toBe('lost');
    await settle();
    expect(of(IPC.detectClis)).toHaveLength(2);
    of(IPC.detectClis)[1]!.answer(['claude']);
    expect(await Promise.all([fresh, freshToo])).toEqual([
      ['claude'],
      ['claude'],
    ]);
    expect(of(IPC.detectClis)).toHaveLength(2);

    of(IPC.getPullRequestsByRef)[0]!.answer([]);
    await settle();
    expect(of(IPC.getPullRequestsByRef)).toHaveLength(2);
    of(IPC.getPullRequestsByRef)[1]!.answer([]);
    await settle();
  });

  it('reads the pull requests an archive waits for while the chat list’s own read is still out', async () => {
    const answers: ((value: unknown) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answers.push((value) => resolve(jsonResponse(200, { value })));
          }),
      ),
    );
    installRemoteBridge();
    const refOf = (number: number) => ({
      owner: 'o',
      repo: 'r',
      number,
      url: `https://github.com/o/r/pull/${number}`,
    });

    const listed = window.geniro.getPullRequestsByRef([refOf(1)], {
      background: true,
    });
    const archived = window.geniro.getPullRequestsByRef([refOf(2)]);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    // A press is sent at once, a background read a tick later.
    answers[0]!(['the archived chat']);

    expect(await archived).toEqual(['the archived chat']);
    answers[1]!(['the list']);
    expect(await listed).toEqual(['the list']);
  });

  it('points the daemon a Retry brought up at the GATEWAY, never at the Mac’s loopback', async () => {
    // Main blanks the credential and address before the reply leaves the Mac;
    // used as it came, the phone would dial `:0` on itself.
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        value: { ...REAL_HANDLE, host: '', port: 0, token: '' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    installRemoteBridge();
    const handle = await window.geniro.ensureDaemon();

    expect(handle).toEqual(gatewayHandle(REAL_HANDLE));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      channel: IPC.ensureDaemon,
      args: [],
    });
  });

  it('forwards call arguments verbatim, under the SAME channel name the real preload dispatches on', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { value: null }));
    vi.stubGlobal('fetch', fetchMock);

    installRemoteBridge();
    await window.geniro.pickProjectFolder('/Users/me/project');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      channel: IPC.pickProjectFolder,
      args: ['/Users/me/project'],
    });
  });

  it('rejects with a RemoteChannelDeniedError on a refusal, carrying the channel and reason', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          refusal: {
            code: 'REMOTE_CHANNEL_DENIED',
            channel: IPC.toggleDevTools,
            reason: 'DevTools has no remote answer.',
          },
        }),
      ),
    );

    installRemoteBridge();
    const call = window.geniro.toggleDevTools();

    await expect(call).rejects.toBeInstanceOf(RemoteChannelDeniedError);
    await expect(call).rejects.toMatchObject({
      channel: IPC.toggleDevTools,
      reason: 'DevTools has no remote answer.',
    });
  });

  it('rejects with the reply’s own error message on a native failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, { error: 'disk is full' })),
    );

    installRemoteBridge();
    await expect(window.geniro.pickAgentBinary()).rejects.toThrow(
      'disk is full',
    );
  });

  it('rejects on a transport failure — a DIFFERENT error from a refusal, distinguishable by instanceof', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(503, {})));

    installRemoteBridge();
    await expect(window.geniro.detectClis()).rejects.not.toBeInstanceOf(
      RemoteChannelDeniedError,
    );
  });

  it('reports a call that reached no one as an unreachable Geniro, not as the browser’s own error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );

    installRemoteBridge();
    const err = await window.geniro.getSettings().catch((e: unknown) => e);
    expect(sendFailureOf(err).message).toBe(SEND_UNREACHABLE.box);
  });

  it('gives every push subscription a working no-op unsubscribe rather than throwing', () => {
    vi.stubGlobal('fetch', vi.fn());
    installRemoteBridge();

    const unsubscribe = window.geniro.onDaemonRestarted(() => undefined);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('tells the page’s settings listeners when the daemon announces the Mac’s settings moved', () => {
    installRemoteBridge();
    const heard = vi.fn();
    const unsubscribe = window.geniro.onSettingsChanged(heard);

    announceRemoteSettingsChanged();
    unsubscribe();
    announceRemoteSettingsChanged();

    expect(heard).toHaveBeenCalledOnce();
  });

  it('answers filePath with null — a browser never exposes a File’s real filesystem path', () => {
    installRemoteBridge();

    const file = new File(['x'], 'note.txt');
    expect(window.geniro.filePath(file)).toBeNull();
  });
});

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  closed = false;
  readyState = FakeEventSource.OPEN;
  private readonly listeners = new Map<
    string,
    ((event: MessageEvent) => void)[]
  >();

  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }

  addEventListener(
    type: string,
    listener: (event: MessageEvent) => void,
  ): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.readyState = FakeEventSource.OPEN;
    for (const listener of this.listeners.get('open') ?? []) {
      listener(new MessageEvent('open'));
    }
  }

  fail(refused: boolean): void {
    this.readyState = refused
      ? FakeEventSource.CLOSED
      : FakeEventSource.CONNECTING;
    for (const listener of this.listeners.get('error') ?? []) {
      listener(new MessageEvent('error'));
    }
  }

  send(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }
}

describe('installRemoteBridge onDaemonStarting', () => {
  const subscriptions: (() => void)[] = [];

  afterEach(() => {
    for (const stop of subscriptions.splice(0)) {
      stop();
    }
    delete (window as { geniro?: unknown }).geniro;
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeEventSource.opened = [];
    setVisibility('visible');
  });

  function setVisibility(state: DocumentVisibilityState): void {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  async function freshBridge(
    session:
      | { paired: boolean }
      | ((url: string, init: RequestInit) => Promise<Response>) = {
      paired: true,
    },
  ): Promise<{ pairingLost: () => number }> {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        typeof session === 'function'
          ? session
          : () =>
              Promise.resolve(
                jsonResponse(200, {
                  ...session,
                  deviceId: session.paired ? 'phone' : null,
                }),
              ),
      ),
    );
    const bridge = await import('./install-remote-bridge');
    bridge.installRemoteBridge();
    const subscribe = window.geniro.onDaemonStarting;
    window.geniro.onDaemonStarting = (listener) => {
      const stop = subscribe(listener);
      subscriptions.push(stop);
      return stop;
    };
    let lost = 0;
    bridge.onRemotePairingLost(() => {
      lost += 1;
    });
    return { pairingLost: () => lost };
  }

  const phase = (value: unknown): string => JSON.stringify({ phase: value });

  it('hears the Mac’s start phases over the gateway’s event stream', async () => {
    await freshBridge();
    const heard: string[] = [];

    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('started'));

    expect(stream.url).toBe(REMOTE_ROUTE_EVENTS);
    expect(heard).toEqual(['starting', 'started']);
  });

  it('passes on the end of a start only to a page that saw it begin, once', async () => {
    await freshBridge();
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('started'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('failed'));
    expect(heard).toEqual([]);

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('failed'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('failed'));
    expect(heard).toEqual(['starting', 'failed']);
  });

  it('ignores a frame that names no start phase', async () => {
    await freshBridge();
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_DAEMON_STARTING, 'not json');
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('stopping'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));

    expect(heard).toEqual(['starting']);
  });

  it('tells the page a start failed when its stream drops mid-start, and shows it again once the reopened stream says it still runs', async () => {
    await freshBridge();
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.fail(false);
    expect(heard).toEqual(['starting', 'failed']);

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('started'));
    expect(heard).toEqual(['starting', 'failed', 'starting', 'started']);
  });

  it('passes on the end a reopened stream reports for a start the page saw begin before the drop', async () => {
    await freshBridge();
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.fail(false);
    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('started'));

    expect(heard).toEqual(['starting', 'failed', 'started']);
  });

  it('ends the start and reports the lost pairing when a revoke refuses the stream mid-start, so no started is waited for', async () => {
    const { pairingLost } = await freshBridge({ paired: false });
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_DAEMON_STARTING, phase('starting'));
    stream.fail(true);

    expect(heard).toEqual(['starting', 'failed']);
    await vi.waitFor(() => expect(pairingLost()).toBe(1));
  });

  it('reports no lost pairing for a refused stream while the page is still paired, nor a start that never began', async () => {
    const { pairingLost } = await freshBridge({ paired: true });
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));
    const stream = FakeEventSource.opened[0]!;

    stream.fail(true);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(20);

    expect(heard).toEqual([]);
    expect(pairingLost()).toBe(0);
  });

  it('opens a stream the gateway refused again while the page is still paired, and hears the next start on it', async () => {
    await freshBridge({ paired: true });
    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));

    FakeEventSource.opened[0]!.fail(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeEventSource.opened).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.opened).toHaveLength(2);

    FakeEventSource.opened[1]!.send(
      REMOTE_EVENT_DAEMON_STARTING,
      phase('starting'),
    );
    expect(heard).toEqual(['starting']);
  });

  it('waits longer after each refusal in a row, and starts over once a stream opened', async () => {
    await freshBridge({ paired: true });
    window.geniro.onDaemonStarting(() => undefined);
    const refuseLatest = async (): Promise<void> => {
      FakeEventSource.opened.at(-1)!.fail(true);
      await vi.advanceTimersByTimeAsync(0);
    };

    await refuseLatest();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeEventSource.opened).toHaveLength(2);
    await refuseLatest();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(FakeEventSource.opened).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.opened).toHaveLength(3);

    FakeEventSource.opened[2]!.open();
    await refuseLatest();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeEventSource.opened).toHaveLength(4);
  });

  it('opens no stream while the page is hidden, and opens it once the page is shown', async () => {
    await freshBridge({ paired: true });
    window.geniro.onDaemonStarting(() => undefined);

    setVisibility('hidden');
    FakeEventSource.opened[0]!.fail(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeEventSource.opened).toHaveLength(1);

    setVisibility('visible');
    expect(FakeEventSource.opened).toHaveLength(2);
  });

  it('stops reopening once the last listener leaves', async () => {
    await freshBridge({ paired: true });
    const stop = window.geniro.onDaemonStarting(() => undefined);

    FakeEventSource.opened[0]!.fail(true);
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Load failed'))],
    [
      'no answer in time',
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    ],
    ['a 5xx', () => Promise.resolve(jsonResponse(502, {}))],
  ])(
    'keeps a refused page paired on %s from the session, and asks again later',
    async (_label, session) => {
      const { pairingLost } = await freshBridge(session);
      window.geniro.onDaemonStarting(() => undefined);

      FakeEventSource.opened[0]!.fail(true);
      await vi.advanceTimersByTimeAsync(4_000 + 1_000);

      expect(pairingLost()).toBe(0);
      expect(FakeEventSource.opened).toHaveLength(2);
    },
  );

  it.each([
    ['401', () => Promise.resolve(jsonResponse(401, {}))],
    ['403', () => Promise.resolve(jsonResponse(403, {}))],
    [
      'paired: false',
      () =>
        Promise.resolve(jsonResponse(200, { paired: false, deviceId: null })),
    ],
  ])(
    'signs the page out on a clear %s from the session, and opens no stream again',
    async (_label, session) => {
      const { pairingLost } = await freshBridge(session);
      window.geniro.onDaemonStarting(() => undefined);

      FakeEventSource.opened[0]!.fail(true);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(pairingLost()).toBe(1);
      expect(FakeEventSource.opened).toHaveLength(1);
    },
  );

  it('opens the stream again for a listener that comes after the pairing was lost, while an older one stays', async () => {
    await freshBridge({ paired: false });
    window.geniro.onDaemonStarting(() => undefined);
    FakeEventSource.opened[0]!.fail(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.opened).toHaveLength(1);

    const heard: string[] = [];
    window.geniro.onDaemonStarting((value) => heard.push(value));

    expect(FakeEventSource.opened).toHaveLength(2);
    FakeEventSource.opened[1]!.send(
      REMOTE_EVENT_DAEMON_STARTING,
      phase('starting'),
    );
    expect(heard).toEqual(['starting']);
  });

  it('reads the machines again when one of them changed on the Mac, and when a stream comes back after a drop', async () => {
    await freshBridge();
    subscriptions.push(window.geniro.onDaemonStarting(() => undefined));
    const changed = vi.fn();
    const stop = window.geniro.onMachinesChanged(changed);
    expect(FakeEventSource.opened).toHaveLength(1);
    const stream = FakeEventSource.opened[0]!;

    stream.send(REMOTE_EVENT_MACHINES, '{}');
    expect(changed).toHaveBeenCalledTimes(1);

    stream.fail(false);
    stream.open();
    expect(changed).toHaveBeenCalledTimes(2);

    stop();
    stream.send(REMOTE_EVENT_MACHINES, '{}');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(stream.closed).toBe(false);
  });

  it('opens one stream for every listener and closes it with the last one', async () => {
    await freshBridge();
    const first = window.geniro.onDaemonStarting(() => undefined);
    const second = window.geniro.onDaemonStarting(() => undefined);
    expect(FakeEventSource.opened).toHaveLength(1);

    first();
    expect(FakeEventSource.opened[0]?.closed).toBe(false);
    second();
    expect(FakeEventSource.opened[0]?.closed).toBe(true);
  });
});
