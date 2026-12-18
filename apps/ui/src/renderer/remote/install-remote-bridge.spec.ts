// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { IPC } from '../../shared/contracts';
import { REMOTE_ROUTE_BRIDGE } from '../../shared/remote';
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

  it('forwards a changes read’s pull requests, the fourth argument, to the phone’s read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { value: null }));
    vi.stubGlobal('fetch', fetchMock);
    const sha = 'a'.repeat(40);
    const pullRequests = [
      {
        repository: 'acme/platform',
        headRefName: 'feature/top',
        baseRefName: 'feature/stack',
      },
    ];

    installRemoteBridge();
    await window.geniro.getChangesSince('/repo', sha, true, pullRequests);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      channel: IPC.getChangesSince,
      args: ['/repo', sha, true, pullRequests],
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
