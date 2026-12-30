// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { HOST_NAME_META } from '../../shared/machines';
import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_PAIR,
  REMOTE_ROUTE_SESSION,
} from '../../shared/remote';
import { clockOf, setTwelveHourClock } from '../clock';
import {
  answerSameDevice,
  isRemoteRuntime,
  macAnswers,
  readPairing,
  readSession,
  submitPairing,
} from './remote-session';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('macAnswers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts any reply from the Mac, a refusal included, as the Mac answering', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(401, {}));
    vi.stubGlobal('fetch', fetchMock);

    await expect(macAnswers()).resolves.toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(REMOTE_ROUTE_SESSION);
  });

  it('reads a request that reached nothing as the Mac not answering', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Load failed')),
    );

    await expect(macAnswers()).resolves.toBe(false);
  });
});

describe('isRemoteRuntime', () => {
  afterEach(() => {
    delete (window as { geniro?: unknown }).geniro;
  });

  it('is true when nothing has installed a preload bridge', () => {
    expect(isRemoteRuntime()).toBe(true);
  });

  // The answer is fixed when the module is evaluated, which is what makes it
  // survive the shim installing a bridge a moment later — a live read would
  // flip to false there and the pairing screen would never render.
  it('does not change when a bridge appears after the module was evaluated', () => {
    (window as { geniro?: unknown }).geniro = {};
    expect(isRemoteRuntime()).toBe(true);
  });

  it('is false when a preload had already put a bridge on window', async () => {
    (window as { geniro?: unknown }).geniro = {};
    // Re-evaluated with the bridge ALREADY present, which is the ordering a
    // real preload produces: it runs long before any renderer module.
    vi.resetModules();
    const fresh = await import('./remote-session');

    expect(fresh.isRemoteRuntime()).toBe(false);
  });
});

describe('readSession', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the paired session the gateway reports', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, { paired: true, deviceId: 'device-1' }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(readSession()).resolves.toEqual({
      paired: true,
      deviceId: 'device-1',
    });
    expect(fetchMock).toHaveBeenCalledWith(REMOTE_ROUTE_SESSION, {
      credentials: 'same-origin',
    });
  });

  it('answers unpaired on a non-2xx reply, never throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(500, {})));

    await expect(readSession()).resolves.toEqual({
      paired: false,
      deviceId: null,
    });
  });

  it('answers unpaired when the gateway cannot be reached at all', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('network down')),
    );

    await expect(readSession()).resolves.toEqual({
      paired: false,
      deviceId: null,
    });
  });
});

describe('submitPairing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the code with the CSRF header and reports success', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { paired: true, similar: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(submitPairing({ code: '123456' })).resolves.toEqual({
      ok: true,
      similar: [],
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(REMOTE_ROUTE_PAIR);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(
      (init.headers as Record<string, string>)[REMOTE_CSRF_HEADER],
    ).toBeDefined();
    expect(init.body).toBe(JSON.stringify({ code: '123456' }));
  });

  it('reads times by the Mac’s clock from then on', async () => {
    onTestFinished(() => setTwelveHourClock(false));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          similar: [],
          twelveHourClock: true,
          timeZone: 'Asia/Tbilisi',
        }),
      ),
    );
    await expect(submitPairing({ key: 'scanned' })).resolves.toMatchObject({
      timeZone: 'Asia/Tbilisi',
    });
    expect(clockOf(new Date(2026, 0, 1, 18, 21))).toBe('6:21 PM');
  });

  it('surfaces the server’s own refusal wording for an incorrect code, never inventing one', async () => {
    // The body shape here is what `remote-routes.ts`'s `pair()` actually
    // emits on the 'incorrect' outcome — a `PairingRefusal` with no
    // `retryAfterMs`. A body shaped like anything else would be testing a
    // route this code does not call.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(401, {
          message: 'Incorrect code.',
        }),
      ),
    );

    await expect(submitPairing({ code: '000000' })).resolves.toEqual({
      ok: false,
      message: 'Incorrect code.',
    });
  });

  it('surfaces the server’s own refusal wording AND retryAfterMs for a lockout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(429, {
          message: 'Too many attempts — try again later.',
          retryAfterMs: 240_000,
        }),
      ),
    );

    await expect(submitPairing({ code: '000000' })).resolves.toEqual({
      ok: false,
      message: 'Too many attempts — try again later.',
      retryAfterMs: 240_000,
    });
  });

  it('falls back to a transport message when the gateway cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('network down')),
    );

    const result = await submitPairing({ code: '123456' });
    expect(result.ok).toBe(false);
    expect((result as { message: string }).message.length).toBeGreaterThan(0);
  });

  it('falls back to a transport message when the refusal body has no message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(500, {})));

    const result = await submitPairing({ code: '123456' });
    expect(result.ok).toBe(false);
    expect((result as { message: string }).message.length).toBeGreaterThan(0);
  });
});

describe('a refusal of a server’s own gateway', () => {
  it('names the server where it says the Mac', async () => {
    const meta = document.createElement('meta');
    meta.name = HOST_NAME_META;
    meta.content = 'build-box';
    document.head.append(meta);
    vi.resetModules();
    onTestFinished(() => {
      meta.remove();
      vi.resetModules();
      vi.unstubAllGlobals();
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(401, {
          message: 'Wrong or old number. Type the one on the Mac.',
        }),
      ),
    );
    const onServer = await import('./remote-session');

    await expect(
      onServer.submitPairing({ code: '000000' }),
    ).resolves.toMatchObject({
      message: 'Wrong or old number. Type the one on build-box.',
    });
  });
});

describe('a Mac that stops answering while a phone pairs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['the key', () => submitPairing({ key: 'scanned' })],
    ['which device this is', () => answerSameDevice('one')],
  ])('is not waited for without end: %s', async (_name, ask) => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new DOMException('timed out', 'TimeoutError')),
            );
          }),
      ),
    );

    const answer = ask();
    deadline.abort();

    expect((await answer).ok).toBe(false);
  });

  it.each([
    [409, true],
    [500, false],
  ])('after a %s, picking is over: %s', async (status, final) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(status, { message: 'No.' })),
    );
    expect(await answerSameDevice('one')).toEqual({
      ok: false,
      final,
      message: 'No.',
    });
  });
});

describe('readPairing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    [
      'paired',
      'paired',
      jsonResponse(200, { paired: true, deviceId: 'phone' }),
    ],
    [
      'paired: false',
      'unpaired',
      jsonResponse(200, { paired: false, deviceId: null }),
    ],
    ['a 401', 'unpaired', jsonResponse(401, {})],
    ['a 403', 'unpaired', jsonResponse(403, {})],
    ['a 502', 'unknown', jsonResponse(502, {})],
    ['a body that names no pairing', 'unknown', jsonResponse(200, {})],
  ])('reads %s as %s', async (_label, expected, response) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(readPairing()).resolves.toBe(expected);
  });

  it('reads a request that reached nothing as unknown, never unpaired', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Load failed')),
    );

    await expect(readPairing()).resolves.toBe('unknown');
  });

  it('gives up on a session that does not answer within four seconds, as unknown', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      ),
    );

    const answer = readPairing();
    await vi.advanceTimersByTimeAsync(4_000);

    await expect(answer).resolves.toBe('unknown');
  });
});
