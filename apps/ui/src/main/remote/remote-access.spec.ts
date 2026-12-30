import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RemoteGatewayState } from '../../shared/remote';
import { IpcRegistry } from '../ipc-registry';
import { DeviceRegistry } from './device-registry';
import { Pairing } from './pairing';
import {
  RemoteAccess,
  type RemoteAccessGateway,
  type RemoteAccessOptions,
} from './remote-access';
import { RemoteTunnel } from './tunnel';

/**
 * A gateway double that behaves like the real `RemoteGateway` closely enough
 * to exercise `RemoteAccess` without binding a port: `start`/`stop` are
 * idempotent and flip a `listening` flag, and `state()` reads the SAME
 * `Pairing`/`DeviceRegistry` instances the test constructs — so
 * `regenerateCode`/`revokeDevice` are observable through it exactly as they
 * would be through the real gateway.
 */
function makeFakeGateway(
  pairing: Pairing,
  deviceRegistry: DeviceRegistry,
): {
  gateway: RemoteAccessGateway;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  failNextStart: (message: string) => void;
} {
  let listening = false;
  let nextStartFailure: string | null = null;

  const start = vi.fn(async () => {
    if (nextStartFailure !== null) {
      const message = nextStartFailure;
      nextStartFailure = null;
      throw new Error(message);
    }
    listening = true;
  });
  const stop = vi.fn(async () => {
    listening = false;
  });
  const state = vi.fn((): RemoteGatewayState => ({
    enabled: listening,
    listening,
    port: listening ? 4823 : null,
    hostUrl: null,
    addressUrl: null,
    pairingCode: listening ? pairing.currentCode() : null,
    pairingKey: listening ? pairing.currentKey() : null,
    pairingCodeExpiresAt: null,
    devices: deviceRegistry.list(),
    unavailableReason: listening ? null : 'not listening',
  }));

  return {
    gateway: { start, stop, state, disconnectDevice: vi.fn() },
    start,
    stop,
    failNextStart: (message: string) => {
      nextStartFailure = message;
    },
  };
}

/** One RemoteAccess wired to a fresh double gateway and a real, on-disk device registry. */
function makeHarness(remoteAccessEnabled: boolean): {
  remoteAccess: RemoteAccess;
  tunnel: RemoteTunnel;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  failNextStart: (message: string) => void;
  setEnabled: (value: boolean) => void;
} {
  const pairing = new Pairing();
  const dir = mkdtempSync(join(tmpdir(), 'geniro-remote-access-'));
  const deviceRegistry = new DeviceRegistry({
    filePath: join(dir, 'remote-devices.json'),
  });
  const { gateway, start, stop, failNextStart } = makeFakeGateway(
    pairing,
    deviceRegistry,
  );
  let enabled = remoteAccessEnabled;
  // A tunnel that resolves no client: `start()` answers the "nothing
  // installed" error without spawning anything, which is all these tests need
  // — `tunnel.spec.ts` is where the client itself is driven.
  const tunnel = new RemoteTunnel({ resolveBin: () => null });
  const options: RemoteAccessOptions = {
    ipcRegistry: new IpcRegistry(),
    daemonHandle: () => null,
    pairing,
    deviceRegistry,
    gateway,
    tunnel,
    readSettings: () => ({ remoteAccessEnabled: enabled }),
  };
  return {
    remoteAccess: new RemoteAccess(options),
    tunnel,
    start,
    stop,
    failNextStart,
    setEnabled: (value: boolean) => {
      enabled = value;
    },
  };
}

describe('RemoteAccess.sync', () => {
  it('starts the gateway when the setting is on', async () => {
    const { remoteAccess, start } = makeHarness(true);

    await remoteAccess.sync();

    expect(start).toHaveBeenCalledOnce();
    expect(remoteAccess.state().listening).toBe(true);
  });

  it('stops the gateway when the setting is off', async () => {
    const { remoteAccess, start, stop, setEnabled } = makeHarness(true);
    await remoteAccess.sync();
    expect(start).toHaveBeenCalledOnce();

    setEnabled(false);
    await remoteAccess.sync();

    expect(stop).toHaveBeenCalledOnce();
    expect(remoteAccess.state().listening).toBe(false);
  });

  it('is idempotent — calling it again with the same answer changes nothing observable', async () => {
    const { remoteAccess, start } = makeHarness(true);

    await remoteAccess.sync();
    await remoteAccess.sync();
    await remoteAccess.sync();

    // The gateway's own start/stop are what make repeats a no-op; this pins
    // that RemoteAccess keeps calling through on every sync (never latches a
    // "did I already do this" flag of its own that could fall out of step
    // with the gateway), and the observable state never wavers.
    expect(start).toHaveBeenCalledTimes(3);
    expect(remoteAccess.state().listening).toBe(true);
  });

  it('never throws on a bind failure, and surfaces it as unavailableReason instead', async () => {
    const { remoteAccess, failNextStart } = makeHarness(true);
    failNextStart('EADDRINUSE: address already in use');

    // If sync() reverted to letting the gateway's rejection propagate, this
    // await would reject and fail the test right here.
    await expect(remoteAccess.sync()).resolves.toBeUndefined();

    const state = remoteAccess.state();
    expect(state.listening).toBe(false);
    expect(state.unavailableReason).toBe('EADDRINUSE: address already in use');
  });

  it('state().enabled reflects the setting while listening reflects the server — they differ on a failed bind', async () => {
    const { remoteAccess, failNextStart } = makeHarness(true);
    failNextStart('bind refused');

    await remoteAccess.sync();
    const state = remoteAccess.state();

    // The setting is ON (the user asked for this), but nothing is actually
    // listening — the exact case the Settings panel exists to show, and the
    // one a naive `state()` that just forwarded the gateway's own `enabled`
    // (which IS its `listening`) could never express.
    expect(state.enabled).toBe(true);
    expect(state.listening).toBe(false);
  });

  it('clears a stale failure reason once a later sync actually binds', async () => {
    const { remoteAccess, failNextStart } = makeHarness(true);
    failNextStart('bind refused');
    await remoteAccess.sync();
    expect(remoteAccess.state().unavailableReason).toBe('bind refused');

    // No failure queued this time — the bind succeeds.
    await remoteAccess.sync();

    const state = remoteAccess.state();
    expect(state.listening).toBe(true);
    expect(state.unavailableReason).toBeNull();
  });
});

describe('RemoteAccess and the public address', () => {
  it('refuses to open one while nothing is listening', async () => {
    const { remoteAccess } = makeHarness(false);
    await remoteAccess.sync();

    // A tunnel is a FORWARDER: pointed at a port nothing bound, it publishes a
    // URL that answers with a connection error and reads as a broken app.
    await expect(remoteAccess.startTunnel()).rejects.toThrow(
      /Phone access is not on/i,
    );
  });

  it('points the tunnel at the port that actually bound', async () => {
    const { remoteAccess, tunnel } = makeHarness(true);
    const start = vi.spyOn(tunnel, 'start');
    await remoteAccess.sync();

    await remoteAccess.startTunnel();

    // 4823 is the double's bound port, not REMOTE_PREFERRED_PORT — a busy
    // 47616 falls back to a free socket and the tunnel has to follow it.
    expect(start).toHaveBeenCalledWith(4823);
  });

  it('reports the tunnel in the one state Settings reads', async () => {
    const { remoteAccess } = makeHarness(true);
    await remoteAccess.sync();
    expect(remoteAccess.state().tunnel.status).toBe('off');

    const after = await remoteAccess.startTunnel();

    // This harness resolves no client, so the honest answer is the error —
    // what is pinned is that it reaches `state()` rather than being swallowed.
    expect(after.tunnel.status).toBe('error');
    expect(after.tunnel.error).toMatch(/cloudflared/);
    expect(remoteAccess.state().tunnel).toEqual(after.tunnel);
  });

  it('closes the tunnel when remote access is switched OFF', async () => {
    const { remoteAccess, tunnel, setEnabled } = makeHarness(true);
    const stopTunnel = vi.spyOn(tunnel, 'stop');
    await remoteAccess.sync();

    setEnabled(false);
    await remoteAccess.sync();

    // Switching remote access off has to mean this machine is off the
    // internet — a tunnel left forwarding to a dead listener would publish an
    // address that answers with nothing.
    expect(stopTunnel).toHaveBeenCalled();
  });

  it('closes the tunnel on app teardown', async () => {
    const { remoteAccess, tunnel } = makeHarness(true);
    const stopTunnel = vi.spyOn(tunnel, 'stop');
    await remoteAccess.sync();

    await remoteAccess.stop();

    expect(stopTunnel).toHaveBeenCalled();
  });
});

describe('RemoteAccess.regenerateCode', () => {
  it('changes the pairing code and returns the whole state', async () => {
    const { remoteAccess } = makeHarness(true);
    await remoteAccess.sync();
    const before = remoteAccess.state().pairingCode;

    const after = remoteAccess.regenerateCode();

    expect(after.pairingCode).not.toBe(before);
    // The reply IS the redraw source — a caller must not need a second
    // `state()` round trip to see the new code.
    expect(remoteAccess.state().pairingCode).toBe(after.pairingCode);
  });
});

describe('RemoteAccess.revokeDevice', () => {
  it('also rotates the pairing code, so a revoked device cannot re-pair with a code it already saw', async () => {
    const { remoteAccess } = makeHarness(true);
    await remoteAccess.sync();
    const before = remoteAccess.state().pairingCode;

    const after = remoteAccess.revokeDevice('some-device-id');

    expect(after.pairingCode).not.toBe(before);
    expect(remoteAccess.state().pairingCode).toBe(after.pairingCode);
  });
});

describe('RemoteAccess.pairOverSsh', () => {
  it('keeps one session an access and leaves the code a phone is typing', async () => {
    const { remoteAccess } = makeHarness(true);
    await remoteAccess.sync();
    const { pairingCode } = remoteAccess.state();

    remoteAccess.pairOverSsh('Mac', 'key-1');
    expect(remoteAccess.state().pairingCode).toBe(pairingCode);
    remoteAccess.pairOverSsh('Mac again', 'key-1');
    remoteAccess.pairOverSsh('Another', 'key-2');

    expect(remoteAccess.owners()).toEqual([
      expect.objectContaining({ accessId: 'key-2', label: 'Another' }),
      expect.objectContaining({ accessId: 'key-1', label: 'Mac again' }),
    ]);
  });
});

describe('RemoteAccess.revokeDevice against a real gateway', () => {
  const HOST_NAME = 'remote-access-test-host';
  const cleanups: (() => Promise<void> | void)[] = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await cleanup();
    }
  });

  /** A daemon that answers the upgrade with 101 and then holds the socket open, as the real one does. */
  async function listenUpgradingDaemon(): Promise<number> {
    const held: Socket[] = [];
    const daemon: Server = createServer();
    daemon.on('upgrade', (_req, socket: Socket) => {
      held.push(socket);
      socket.on('error', () => socket.destroy());
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
    });
    await new Promise<void>((resolve) => {
      daemon.listen(0, '127.0.0.1', resolve);
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          for (const socket of held) {
            socket.destroy();
          }
          daemon.close(() => resolve());
        }),
    );
    return (daemon.address() as { port: number }).port;
  }

  /**
   * A `/ws` opened through the gateway; `closed` settles when the gateway (or
   * anything) ends it. Wrapped in an object because resolving with the
   * promise itself would ADOPT it, and the open would then wait for the close.
   */
  function openSocket(
    port: number,
    token: string,
  ): Promise<{ closed: Promise<void> }> {
    return new Promise((resolve, reject) => {
      const socket = netConnect(port, '127.0.0.1', () => {
        socket.write(
          [
            'GET /ws/?EIO=4&transport=websocket HTTP/1.1',
            `Host: ${HOST_NAME}:${port}`,
            `Cookie: geniro_remote=${token}`,
            'Connection: Upgrade',
            'Upgrade: websocket',
            '',
            '',
          ].join('\r\n'),
        );
      });
      cleanups.push(() => {
        socket.destroy();
      });
      const closed = new Promise<void>((resolveClosed) => {
        socket.once('close', () => resolveClosed());
      });
      socket.on('error', () => undefined);
      socket.once('data', (chunk: Buffer) => {
        if (chunk.toString('utf8').startsWith('HTTP/1.1 101')) {
          resolve({ closed });
          return;
        }
        reject(new Error(`expected a 101, got ${chunk.toString('utf8')}`));
      });
    });
  }

  function settlesWithin(
    promise: Promise<unknown>,
    ms: number,
  ): Promise<boolean> {
    return Promise.race([
      promise.then(() => true),
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), ms);
      }),
    ]);
  }

  /**
   * The registry row alone refuses what a revoked device asks for NEXT; a
   * `/ws` is authorized once, at its handshake. So a stolen phone's open tab
   * kept watching runs and answering approvals after Revoke was pressed —
   * the socket had the daemon's token injected into it already.
   */
  it('ends the revoked device’s open /ws and leaves another device’s alone', async () => {
    const daemonPort = await listenUpgradingDaemon();
    const pairing = new Pairing();
    const dir = mkdtempSync(join(tmpdir(), 'geniro-remote-access-'));
    const deviceRegistry = new DeviceRegistry({
      filePath: join(dir, 'remote-devices.json'),
    });
    const stolen = deviceRegistry.add({ token: 'stolen', label: 'stolen' });
    deviceRegistry.add({ token: 'kept', label: 'kept' });
    const remoteAccess = new RemoteAccess({
      ipcRegistry: new IpcRegistry(),
      daemonHandle: () => ({
        host: '127.0.0.1',
        port: daemonPort,
        token: 'daemon-secret',
        version: '1.0.0',
        startedAt: new Date(0).toISOString(),
      }),
      pairing,
      deviceRegistry,
      tunnel: new RemoteTunnel({ resolveBin: () => null }),
      readSettings: () => ({ remoteAccessEnabled: true }),
      staticRoot: mkdtempSync(join(tmpdir(), 'geniro-remote-access-static-')),
      gatewayOverrides: { preferredPort: 0, allowedHostNames: [HOST_NAME] },
    });
    await remoteAccess.sync();
    cleanups.push(() => remoteAccess.stop());
    const port = remoteAccess.state().port!;
    const stolenSocket = await openSocket(port, 'stolen');
    const keptSocket = await openSocket(port, 'kept');

    remoteAccess.revokeDevice(stolen.id);

    expect(await settlesWithin(stolenSocket.closed, 1_000)).toBe(true);
    expect(await settlesWithin(keptSocket.closed, 300)).toBe(false);
  });
});

describe('a paired device’s event stream against a real gateway', () => {
  const HOST_NAME = 'remote-events-test-host';
  const cleanups: (() => Promise<void> | void)[] = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await cleanup();
    }
  });

  interface OpenedStream {
    status: number;
    text: () => string;
    received: (needle: string) => Promise<boolean>;
    closed: Promise<void>;
  }

  function openEvents(
    port: number,
    headers: Record<string, string>,
  ): Promise<OpenedStream> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/__geniro/events',
          headers: { host: `${HOST_NAME}:${port}`, ...headers },
        },
        (res) => {
          let body = '';
          const waiters: (() => void)[] = [];
          res.on('data', (chunk: Buffer) => {
            body += chunk.toString('utf8');
            for (const wake of waiters.splice(0)) {
              wake();
            }
          });
          res.on('error', () => undefined);
          const closed = new Promise<void>((resolveClosed) => {
            res.once('close', () => resolveClosed());
          });
          const received = (needle: string): Promise<boolean> =>
            new Promise((resolveReceived) => {
              const timer = setTimeout(() => resolveReceived(false), 1_000);
              const check = (): void => {
                if (body.includes(needle)) {
                  clearTimeout(timer);
                  resolveReceived(true);
                  return;
                }
                waiters.push(check);
              };
              check();
            });
          resolve({
            status: res.statusCode ?? 0,
            text: () => body,
            received,
            closed,
          });
        },
      );
      req.on('error', reject);
      cleanups.push(() => {
        req.destroy();
      });
      req.end();
    });
  }

  async function startGateway(): Promise<{
    remoteAccess: RemoteAccess;
    port: number;
    phoneId: string;
  }> {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-remote-events-'));
    const deviceRegistry = new DeviceRegistry({
      filePath: join(dir, 'remote-devices.json'),
    });
    const phone = deviceRegistry.add({ token: 'phone', label: 'phone' });
    deviceRegistry.add({ token: 'tablet', label: 'tablet' });
    const remoteAccess = new RemoteAccess({
      ipcRegistry: new IpcRegistry(),
      daemonHandle: () => null,
      pairing: new Pairing(),
      deviceRegistry,
      tunnel: new RemoteTunnel({ resolveBin: () => null }),
      readSettings: () => ({ remoteAccessEnabled: true }),
      staticRoot: mkdtempSync(join(tmpdir(), 'geniro-remote-events-static-')),
      gatewayOverrides: { preferredPort: 0, allowedHostNames: [HOST_NAME] },
    });
    await remoteAccess.sync();
    cleanups.push(() => remoteAccess.stop());
    return {
      remoteAccess,
      port: remoteAccess.state().port!,
      phoneId: phone.id,
    };
  }

  const STARTING = 'event: daemon-starting\ndata: {"phase":"starting"}\n\n';
  const STARTED = 'event: daemon-starting\ndata: {"phase":"started"}\n\n';

  it('tells an open stream each phase of a start the Mac runs, and a stream opened mid-start that it is starting', async () => {
    const { remoteAccess, port } = await startGateway();
    const early = await openEvents(port, {
      cookie: 'geniro_remote=phone',
    });
    expect(early.status).toBe(200);

    remoteAccess.daemonStarting('starting');
    expect(await early.received(STARTING)).toBe(true);
    const late = await openEvents(port, {
      cookie: 'geniro_remote=tablet',
    });
    expect(await late.received(STARTING)).toBe(true);

    remoteAccess.daemonStarting('started');
    expect(await early.received(STARTED)).toBe(true);
    expect(await late.received(STARTED)).toBe(true);
  });

  it('tells a paired device that a machine changed, without what changed', async () => {
    const { remoteAccess, port } = await startGateway();
    const phone = await openEvents(port, { cookie: 'geniro_remote=phone' });

    remoteAccess.machinesChanged();

    expect(await phone.received('event: machines\ndata: {}\n\n')).toBe(true);
  });

  it('tells a paired device that the copy of a finished card was kept or went', async () => {
    const { remoteAccess, port } = await startGateway();
    const phone = await openEvents(port, { cookie: 'geniro_remote=phone' });

    remoteAccess.keptWorktreesChanged();

    expect(await phone.received('event: kept-worktrees\ndata: {}\n\n')).toBe(
      true,
    );
  });

  it('opens no stream for an unpaired device or a foreign page, and tells them nothing', async () => {
    const { remoteAccess, port } = await startGateway();
    remoteAccess.daemonStarting('starting');

    const unpaired = await openEvents(port, {});
    const foreign = await openEvents(port, {
      cookie: 'geniro_remote=phone',
      origin: 'http://evil.example',
    });
    await Promise.all([unpaired.closed, foreign.closed]);

    expect(unpaired.status).toBe(401);
    expect(foreign.status).toBe(403);
    expect(unpaired.text()).not.toContain('daemon-starting');
    expect(foreign.text()).not.toContain('daemon-starting');
  });

  it('meets every Origin exactly as the gateway’s other own routes do', async () => {
    const { port } = await startGateway();
    const status = (path: string, origin?: string): Promise<number> =>
      new Promise((resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            path,
            headers: {
              host: `127.0.0.1:${port}`,
              cookie: 'geniro_remote=phone',
              ...(origin === undefined ? {} : { origin }),
            },
          },
          (res) => {
            resolve(res.statusCode ?? 0);
            res.destroy();
          },
        );
        req.on('error', reject);
        req.end();
      });
    const origins = [
      undefined,
      `http://127.0.0.1:${port}`,
      `http://localhost:${port}`,
      `http://${HOST_NAME}:${port}`,
      'http://127.0.0.1:1',
      'http://evil.example',
      'null',
    ];

    const events = await Promise.all(
      origins.map((origin) => status('/__geniro/events', origin)),
    );
    const session = await Promise.all(
      origins.map((origin) => status('/__geniro/session', origin)),
    );

    expect(events).toEqual(session);
    expect(events.slice(-3)).toEqual([403, 403, 403]);
    expect(events[0]).toBe(200);
  });

  it('ends the revoked device’s stream and keeps telling another device', async () => {
    const { remoteAccess, port, phoneId } = await startGateway();
    const phone = await openEvents(port, { cookie: 'geniro_remote=phone' });
    const tablet = await openEvents(port, { cookie: 'geniro_remote=tablet' });

    remoteAccess.revokeDevice(phoneId);
    remoteAccess.daemonStarting('starting');

    await phone.closed;
    expect(phone.text()).not.toContain('daemon-starting');
    expect(await tablet.received(STARTING)).toBe(true);
  });
});

describe('a tunnel that is still starting', () => {
  const stops: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(stops.splice(0).map((stop) => stop()));
  });

  function getSession(
    port: number,
    host: string,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/__geniro/session',
          headers: { host },
        },
        (res) => {
          let body = '';
          res.on('data', (chunk: Buffer) => {
            body += chunk.toString();
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
      req.end();
    });
  }

  it('lets the public check reach the session route on the exact host the client printed, and refuses its siblings', async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new Readable({ read() {} }),
      stderr: new Readable({ read() {} }),
      exitCode: null,
      signalCode: null,
      kill: vi.fn(() => {
        queueMicrotask(() => child.emit('exit', null, 'SIGTERM'));
        return true;
      }),
    });
    const tunnel = new RemoteTunnel({
      spawnProcess: vi.fn(() => child) as never,
      resolveBin: (name) => `/opt/homebrew/bin/${name}`,
      probePublic: async () => 'not-yet',
    });
    const dir = mkdtempSync(join(tmpdir(), 'geniro-remote-access-'));
    const remoteAccess = new RemoteAccess({
      ipcRegistry: new IpcRegistry(),
      daemonHandle: () => null,
      pairing: new Pairing(),
      deviceRegistry: new DeviceRegistry({
        filePath: join(dir, 'remote-devices.json'),
      }),
      tunnel,
      readSettings: () => ({ remoteAccessEnabled: true }),
      staticRoot: mkdtempSync(join(tmpdir(), 'geniro-remote-access-static-')),
      gatewayOverrides: { preferredPort: 0, allowedHostNames: ['my-mac'] },
    });
    await remoteAccess.sync();
    stops.push(() => remoteAccess.stop());
    const port = remoteAccess.state().port!;

    void remoteAccess.startTunnel();
    child.stderr.push('INF |  https://late-name.trycloudflare.com  |\n');
    await vi.waitFor(() => {
      expect(tunnel.allowedHosts()).toEqual(['late-name.trycloudflare.com']);
    });

    const own = await getSession(port, 'late-name.trycloudflare.com');
    expect(own.status).toBe(200);
    expect(JSON.parse(own.body)).toEqual({ paired: false, deviceId: null });
    expect(
      (await getSession(port, 'other-name.trycloudflare.com')).status,
    ).toBe(403);
  });
});
