import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  TUNNEL_BACKUP_AFTER_MS,
  TUNNEL_CONNECT_WAIT_MS,
  TUNNEL_EXPIRED_AFTER_MS,
  TUNNEL_EXPIRY_CONFIRM_MS,
  TUNNEL_PUBLISH_WAIT_MS,
  TUNNEL_UNCHECKED_SHOW_AFTER_MS,
  TUNNEL_URL_WAIT_MS,
} from './remote.types';
import {
  probeReady,
  RemoteTunnel,
  tunnelHostPattern,
  type TunnelLog,
} from './tunnel';
import type { PublicProbeOutcome } from './tunnel-public-probe';

/**
 * A stand-in for a spawned tunnel client: two readable streams and the
 * `exit`/`error` events the supervisor listens for. Deliberately a real
 * `EventEmitter` with real streams rather than an object of spies, so the
 * supervisor's own listener wiring is what is exercised.
 */
function fakeChild(): EventEmitter & {
  stdout: Readable;
  stderr: Readable;
  kill: ReturnType<typeof vi.fn>;
  exitCode: number | null;
  signalCode: string | null;
} {
  const child = new EventEmitter() as ReturnType<typeof fakeChild>;
  child.stdout = new Readable({ read() {} });
  child.stderr = new Readable({ read() {} });
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn(() => {
    // A real SIGTERM ends the process; without this the supervisor's own
    // escalation timer would be the only thing resolving `stop()`.
    queueMicrotask(() => child.emit('exit', null, 'SIGTERM'));
    return true;
  });
  return child;
}

const answersAlways = async (): Promise<PublicProbeOutcome> => 'answers';

const cloudflaredOnly = (name: string): string | null =>
  name === 'cloudflared' ? '/opt/homebrew/bin/cloudflared' : null;

const REGISTERED =
  'INF Registered tunnel connection connIndex=0 ip=198.41.192.47 location=ala02 protocol=quic\n';

function harness(
  options: {
    bins?: string[];
    connectWaitMs?: number;
    probePublic?: (url: string) => Promise<PublicProbeOutcome>;
    uncheckedAfterMs?: number;
    log?: TunnelLog;
  } = {},
) {
  const child = fakeChild();
  const installed = new Set(options.bins ?? ['cloudflared']);
  const spawnProcess = vi.fn(() => child);
  const tunnel = new RemoteTunnel({
    spawnProcess: spawnProcess as never,
    resolveBin: (name) =>
      installed.has(name) ? `/opt/homebrew/bin/${name}` : null,
    urlWaitMs: 50,
    connectWaitMs: options.connectWaitMs ?? 1_000,
    publicProbeIntervalMs: 1,
    probePublic: options.probePublic ?? answersAlways,
    uncheckedAfterMs: options.uncheckedAfterMs,
    log: options.log,
  });
  return { tunnel, child, spawnProcess };
}

describe('tunnelHostPattern', () => {
  it('drops the leading label, which is the part that rotates', () => {
    expect(
      tunnelHostPattern('https://keyword-portsmouth.trycloudflare.com'),
    ).toBe('*.trycloudflare.com');
    expect(tunnelHostPattern('https://9b36-37-99-2-231.ngrok-free.app')).toBe(
      '*.ngrok-free.app',
    );
  });

  it('keeps a deeper suffix whole, so a paid domain is not over-widened', () => {
    expect(tunnelHostPattern('https://a.b.example.com')).toBe(
      '*.b.example.com',
    );
  });

  it('answers null rather than a mask the guard would have to refuse', () => {
    // Two labels would produce `*.app` — a whole TLD. Refused HERE as well as
    // in the guard, so a bad mask is never even offered.
    expect(tunnelHostPattern('https://evil.app')).toBeNull();
    expect(tunnelHostPattern('not a url')).toBeNull();
  });
});

describe('RemoteTunnel', () => {
  it('starts cloudflared FIRST when both are installed', async () => {
    const { tunnel, child, spawnProcess } = harness({
      bins: ['cloudflared', 'ngrok'],
    });
    const started = tunnel.start(47616);
    child.stderr.push(
      'INF |  https://keyword-portsmouth-product.trycloudflare.com  |\n',
    );
    child.stderr.push(REGISTERED);
    const state = await started;

    expect(state.status).toBe('open');
    expect(state.provider).toBe('cloudflared');
    expect(state.url).toBe(
      'https://keyword-portsmouth-product.trycloudflare.com',
    );
    expect(spawnProcess).toHaveBeenCalledWith(
      '/opt/homebrew/bin/cloudflared',
      expect.arrayContaining(['tunnel', '--url', 'http://127.0.0.1:47616']),
      expect.anything(),
    );
    // The readiness endpoint is pinned to loopback, never cloudflared's
    // `localhost` default.
    const [, args] = spawnProcess.mock.calls[0] as unknown as [
      string,
      string[],
    ];
    const at = args.indexOf('--metrics');
    expect(args.slice(at, at + 2)).toEqual(['--metrics', '127.0.0.1:0']);
  });

  it('falls back to ngrok when cloudflared is not installed', async () => {
    const { tunnel, child, spawnProcess } = harness({ bins: ['ngrok'] });
    const started = tunnel.start(47616);
    child.stdout.push(
      '{"lvl":"info","msg":"started tunnel","url":"https://9b36-1-2-3-4.ngrok-free.app"}\n',
    );
    const state = await started;

    expect(state.provider).toBe('ngrok');
    expect(state.url).toBe('https://9b36-1-2-3-4.ngrok-free.app');
    expect(spawnProcess).toHaveBeenCalledWith(
      '/opt/homebrew/bin/ngrok',
      expect.arrayContaining(['http', '47616']),
      expect.anything(),
    );
  });

  it('names both clients when neither is installed', async () => {
    const { tunnel, spawnProcess } = harness({ bins: [] });
    const state = await tunnel.start(47616);

    expect(state.status).toBe('error');
    expect(state.error).toContain('cloudflared');
    expect(state.error).toContain('ngrok');
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('widens the guard to the zone only while the tunnel is OPEN', async () => {
    const { tunnel, child } = harness();
    expect(tunnel.allowedHosts()).toEqual([]);

    const started = tunnel.start(47616);
    child.stderr.push('https://abc.trycloudflare.com\n');
    child.stderr.push(REGISTERED);
    await started;
    expect(tunnel.allowedHosts()).toEqual(['*.trycloudflare.com']);

    await tunnel.stop();
    // The load-bearing half: a mask left standing after the tunnel closed
    // would admit the provider's whole zone for the rest of the launch.
    expect(tunnel.allowedHosts()).toEqual([]);
  });

  it('kills the client on stop', async () => {
    const { tunnel, child } = harness();
    const started = tunnel.start(47616);
    child.stderr.push('https://abc.trycloudflare.com\n');
    child.stderr.push(REGISTERED);
    await started;

    await tunnel.stop();
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(tunnel.state().status).toBe('off');
  });

  it('reports a client that dies before producing an address, in its own words', async () => {
    const { tunnel, child } = harness({ bins: ['ngrok'] });
    const started = tunnel.start(47616);
    child.stdout.push('{"err":"authentication failed: token expired"}\n');
    // A stream delivers on the next tick, so an `exit` emitted synchronously
    // after the push would beat the data the failure is reported FROM — the
    // ordering a real dying client has, and the one that makes this assertion
    // about the tail rather than about a race.
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    child.emit('exit', 1, null);
    const state = await started;

    expect(state.status).toBe('error');
    expect(state.error).toContain('authentication failed');
  });

  it('gives up when the client never reports an address', async () => {
    const { tunnel, child } = harness();
    const state = await tunnel.start(47616);

    expect(state.status).toBe('error');
    expect(state.error).toContain('did not report an address');
    // The wedged client is reaped rather than left running behind a failure
    // the user has already been shown.
    expect(child.kill).toHaveBeenCalled();
  });

  it('follows a URL the client reassigns mid-session', async () => {
    const { tunnel, child } = harness({ bins: ['ngrok'] });
    const started = tunnel.start(47616);
    child.stdout.push('{"url":"https://9b36-1-2-3-4.ngrok-free.app"}\n');
    await started;

    // Measured on a real ngrok session: a reconnect handed out a new
    // subdomain. The mask still admits it; the screen must not go stale.
    child.stdout.push('{"url":"https://5cd3-1-2-3-4.ngrok-free.app"}\n');
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(tunnel.state().url).toBe('https://5cd3-1-2-3-4.ngrok-free.app');
  });

  it('stops reporting an address once the client that served it has exited', async () => {
    const { tunnel, child, spawnProcess } = harness();
    const started = tunnel.start(47616);
    child.stderr.push('https://abc.trycloudflare.com\n');
    child.stderr.push(REGISTERED);
    await started;

    child.exitCode = 1;
    child.emit('exit', 1, null);

    expect(tunnel.state().status).toBe('error');
    expect(tunnel.state().url).toBeNull();
    expect(tunnel.allowedHosts()).toEqual([]);
    // The press that follows must open a NEW client, not be answered with
    // the dead one's address.
    await tunnel.start(47616);
    expect(spawnProcess).toHaveBeenCalledTimes(2);
  });

  it('ignores output the exited client still had buffered', async () => {
    const { tunnel, child } = harness({ bins: ['ngrok'] });
    const started = tunnel.start(47616);
    child.stdout.push('{"url":"https://9b36-1-2-3-4.ngrok-free.app"}\n');
    await started;

    child.exitCode = 1;
    child.emit('exit', 1, null);
    child.stdout.push('{"url":"https://5cd3-1-2-3-4.ngrok-free.app"}\n');
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(tunnel.state().status).toBe('error');
    expect(tunnel.allowedHosts()).toEqual([]);
  });

  it('finds the address and the readiness endpoint in lines split across reads', async () => {
    const probeReady = vi.fn(async () => true);
    const child = fakeChild();
    const tunnel = new RemoteTunnel({
      spawnProcess: vi.fn(() => child) as never,
      resolveBin: cloudflaredOnly,
      urlWaitMs: 1_000,
      probePublic: answersAlways,
      livenessPollMs: 5,
      probeReady,
    });
    const started = tunnel.start(47616);
    child.stderr.push('INF |  https://driving-table-');
    child.stderr.push('leather-posts.trycloudflare.com  |\n');
    child.stderr.push('INF Starting metrics server on 127.0.0.1:202');
    child.stderr.push('43/metrics\n');

    expect((await started).url).toBe(
      'https://driving-table-leather-posts.trycloudflare.com',
    );
    await vi.waitFor(() => {
      expect(probeReady).toHaveBeenCalledWith('http://127.0.0.1:20243/ready');
    });
    await tunnel.stop();
  });

  describe('a client that stays up after its tunnel is gone', () => {
    // cloudflared, back from a night's sleep, keeps running and retrying
    // a quick tunnel the provider has already deleted: no exit, no new
    // address, only its own readiness endpoint answering "no connection".
    const POLL_MS = 1_000;

    function sleepingHarness() {
      const child = fakeChild();
      let answer: () => Promise<boolean> = async () => true;
      const probed: string[] = [];
      const tunnel = new RemoteTunnel({
        spawnProcess: vi.fn(() => child) as never,
        resolveBin: cloudflaredOnly,
        urlWaitMs: 50,
        probePublic: answersAlways,
        livenessPollMs: POLL_MS,
        probeReady: (url) => {
          probed.push(url);
          return answer();
        },
      });
      return {
        tunnel,
        child,
        probed,
        setReady: (ready: boolean) => {
          answer = async () => ready;
        },
        holdNextProbe: () => {
          let release: (ready: boolean) => void = () => undefined;
          answer = () =>
            new Promise<boolean>((resolve) => {
              release = resolve;
            });
          return (ready: boolean) => release(ready);
        },
      };
    }

    async function openWithMetrics(h: ReturnType<typeof sleepingHarness>) {
      const started = h.tunnel.start(47616);
      h.child.stderr.push(
        'INF |  https://driving-table-leather-posts.trycloudflare.com  |\n',
      );
      h.child.stderr.push(
        'INF Starting metrics server on 127.0.0.1:20243/metrics\n',
      );
      h.child.stderr.push(REGISTERED);
      await vi.advanceTimersByTimeAsync(POLL_MS);
      await started;
    }

    /** A sleep: no timer runs while the wall clock moves on. */
    function sleep(ms: number): void {
      vi.setSystemTime(Date.now() + ms);
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('asks the readiness endpoint the client printed', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      expect(h.probed).toContain('http://127.0.0.1:20243/ready');
      expect(h.tunnel.state().status).toBe('open');
    });

    it('reports the address as expired after the Mac slept past the provider deleting it', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      h.setReady(false);
      sleep(8 * 60 * 60_000);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRY_CONFIRM_MS + 2 * POLL_MS);

      expect(h.tunnel.state().status).toBe('error');
      expect(h.tunnel.state().url).toBeNull();
      expect(h.tunnel.state().error).toContain('expired');
      expect(h.tunnel.allowedHosts()).toEqual([]);
      // The client would otherwise retry a deleted tunnel for the rest of
      // the launch.
      expect(h.child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it('does not take the first answer after wake as a connection, since the client has not noticed the sleep yet', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      // cloudflared reports its pre-sleep connection as live for a few seconds
      // after wake, until its own idle timeout notices the connection is gone.
      sleep(8 * 60 * 60_000);
      await vi.advanceTimersByTimeAsync(POLL_MS);
      h.setReady(false);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRY_CONFIRM_MS + 2 * POLL_MS);

      expect(h.tunnel.state().status).toBe('error');
      expect(h.tunnel.state().error).toContain('expired');
    });

    it('does not take a probe sent before the sleep and answered after it as a connection', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);
      const release = h.holdNextProbe();
      await vi.advanceTimersByTimeAsync(POLL_MS);

      sleep(8 * 60 * 60_000);
      release(true);
      h.setReady(false);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRY_CONFIRM_MS + 2 * POLL_MS);

      expect(h.tunnel.state().status).toBe('error');
    });

    it('keeps the address when the tunnel reconnects soon after a wake, however long the sleep', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      // The network is not back for the first answers after wake.
      h.setReady(false);
      sleep(TUNNEL_EXPIRED_AFTER_MS + 60_000);
      await vi.advanceTimersByTimeAsync(5 * POLL_MS);
      h.setReady(true);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRY_CONFIRM_MS);

      expect(h.tunnel.state().status).toBe('open');
      expect(h.child.kill).not.toHaveBeenCalled();
    });

    it('keeps the address through one failed answer after it reconnected from a long sleep', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      sleep(TUNNEL_EXPIRED_AFTER_MS + 60_000);
      await vi.advanceTimersByTimeAsync(3 * POLL_MS);
      h.setReady(false);
      await vi.advanceTimersByTimeAsync(POLL_MS);
      h.setReady(true);
      await vi.advanceTimersByTimeAsync(POLL_MS);

      expect(h.tunnel.state().status).toBe('open');
    });

    it('still reports the address as expired while App Nap stretches the poll of a hidden window', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);
      const stretchedTick = async (): Promise<void> => {
        sleep(40_000 - POLL_MS);
        await vi.advanceTimersByTimeAsync(POLL_MS);
      };

      for (let i = 0; i < 3; i += 1) {
        await stretchedTick();
      }
      h.setReady(false);
      for (let i = 0; i * 40_000 <= TUNNEL_EXPIRED_AFTER_MS + 40_000; i += 1) {
        await stretchedTick();
      }

      expect(h.tunnel.state().status).toBe('error');
    });

    it('reports the address as expired once a Mac that stays awake has been offline for the expiry window', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);

      h.setReady(false);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRED_AFTER_MS - 3 * POLL_MS);
      expect(h.tunnel.state().status).toBe('open');

      await vi.advanceTimersByTimeAsync(3 * POLL_MS);
      expect(h.tunnel.state().status).toBe('error');
    });

    it('starts the expiry clock at the first connection, however long connecting took', async () => {
      const h = sleepingHarness();
      h.setReady(false);
      const started = h.tunnel.start(47616);
      h.child.stderr.push('INF |  https://slow.trycloudflare.com  |\n');
      h.child.stderr.push(
        'INF Starting metrics server on 127.0.0.1:20243/metrics\n',
      );
      await vi.advanceTimersByTimeAsync(4 * 60_000);
      h.child.stderr.push(REGISTERED);
      await vi.advanceTimersByTimeAsync(POLL_MS);
      await started;

      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRED_AFTER_MS - 3 * POLL_MS);
      expect(h.tunnel.state().status).toBe('open');

      await vi.advanceTimersByTimeAsync(4 * POLL_MS);
      expect(h.tunnel.state().status).toBe('error');
    });

    it('counts the window from the last answer that had a connection, not from the start', async () => {
      const h = sleepingHarness();
      await openWithMetrics(h);
      await vi.advanceTimersByTimeAsync(TUNNEL_EXPIRED_AFTER_MS + POLL_MS);

      h.setReady(false);
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      h.setReady(true);
      await vi.advanceTimersByTimeAsync(POLL_MS);

      expect(h.tunnel.state().status).toBe('open');
      expect(h.tunnel.state().url).toBe(
        'https://driving-table-leather-posts.trycloudflare.com',
      );
    });
  });

  describe('an address that cannot answer yet', () => {
    const FEATURES_TIMEOUT =
      'Failed to fetch features, default to disable error="lookup cfd-features.argotunnel.com on 100.95.0.253:53: dial udp 100.95.0.253:53: i/o timeout"';
    const delivered = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 5);
      });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('stays starting after the URL line until the address answers', async () => {
      let registered = false;
      const { tunnel, child } = harness({
        probePublic: async () => (registered ? 'answers' : 'not-yet'),
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      await delivered();

      expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });
      expect(tunnel.allowedHosts()).toEqual(['abc.trycloudflare.com']);

      registered = true;
      child.stderr.push(REGISTERED);
      const state = await started;
      expect(state.status).toBe('open');
      expect(state.url).toBe('https://abc.trycloudflare.com');
      expect(tunnel.allowedHosts()).toEqual(['*.trycloudflare.com']);
    });

    it('holds a connected address until it answers through the public address', async () => {
      const child = fakeChild();
      let answers = false;
      const probePublic = vi.fn(async (): Promise<PublicProbeOutcome> =>
        answers ? 'answers' : 'not-yet',
      );
      const tunnel = new RemoteTunnel({
        spawnProcess: vi.fn(() => child) as never,
        resolveBin: cloudflaredOnly,
        urlWaitMs: 1_000,
        connectWaitMs: 5_000,
        publicProbeIntervalMs: 5,
        probePublic,
      });

      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://late-name.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);
      await vi.waitFor(() => {
        expect(probePublic.mock.calls.length).toBeGreaterThan(2);
      });

      expect(tunnel.state()).toMatchObject({
        status: 'starting',
        url: null,
        detail: 'Checking that the link opens…',
      });
      expect(probePublic).toHaveBeenCalledWith(
        'https://late-name.trycloudflare.com',
      );
      // Only the exact address is admitted while it is checked, never the zone.
      expect(tunnel.allowedHosts()).toEqual(['late-name.trycloudflare.com']);

      answers = true;
      const state = await started;
      expect(state.status).toBe('open');
      expect(state.url).toBe('https://late-name.trycloudflare.com');
      expect(state.unchecked).toBe(false);
      expect(tunnel.allowedHosts()).toEqual(['*.trycloudflare.com']);
      const calls = probePublic.mock.calls.length;
      await delivered();
      expect(probePublic).toHaveBeenCalledTimes(calls);
      await tunnel.stop();
    });

    it('gives up when the public address never answers though the client connected, and reaps it', async () => {
      const { tunnel, child } = harness({
        connectWaitMs: 30,
        probePublic: async () => 'not-yet',
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);

      const state = await started;
      expect(state.status).toBe('error');
      expect(state.error).toContain('did not answer');
      expect(tunnel.allowedHosts()).toEqual([]);
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it('says the client never reported its connection when only the address answered', async () => {
      const { tunnel, child } = harness({ connectWaitMs: 30 });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');

      const state = await started;
      expect(state.status).toBe('error');
      expect(state.error).toContain('never reported its connection');
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it('says the client could not connect when it never did, though its name is not published either', async () => {
      const { tunnel, child } = harness({
        connectWaitMs: 30,
        probePublic: async () => 'unpublished',
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');

      const state = await started;
      expect(state.status).toBe('error');
      expect(state.error).toContain('cloudflared could not connect');
      expect(state.error).toContain('it reported no error');
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    describe('whose name the provider is slow to publish', () => {
      function slowPublisher(first: PublicProbeOutcome = 'unpublished') {
        vi.useFakeTimers();
        const child = fakeChild();
        const outcome = { now: first };
        const spawnProcess = vi.fn(() => child);
        const tunnel = new RemoteTunnel({
          spawnProcess: spawnProcess as never,
          resolveBin: cloudflaredOnly,
          probePublic: async () => outcome.now,
        });
        const started = tunnel.start(47616);
        child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
        child.stderr.push(REGISTERED);
        return { child, outcome, spawnProcess, tunnel, started };
      }

      it('keeps the same client past the connect wait and opens its address once published', async () => {
        const { child, outcome, spawnProcess, tunnel, started } =
          slowPublisher();
        await vi.advanceTimersByTimeAsync(20 * 60_000);

        expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });
        expect(child.kill).not.toHaveBeenCalled();

        outcome.now = 'answers';
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await started).toMatchObject({
          status: 'open',
          url: 'https://abc.trycloudflare.com',
          unchecked: false,
        });
        expect(spawnProcess).toHaveBeenCalledOnce();
      });

      it('gives a name published at the end of the connect wait time to answer', async () => {
        const { outcome, tunnel, started } = slowPublisher();
        await vi.advanceTimersByTimeAsync(TUNNEL_CONNECT_WAIT_MS - 2_000);
        outcome.now = 'not-yet';
        await vi.advanceTimersByTimeAsync(5_000);
        expect(tunnel.state().status).toBe('starting');

        outcome.now = 'answers';
        await vi.advanceTimersByTimeAsync(1_000);
        expect((await started).status).toBe('open');
        await tunnel.stop();
      });

      it('says who is slow, how long it has been and when the wait ends', async () => {
        const { tunnel } = slowPublisher();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(tunnel.state().detail).toBe(
          'Waiting for Cloudflare to publish the link…',
        );

        await vi.advanceTimersByTimeAsync(4 * 60_000);
        expect(tunnel.state().detail).toBe(
          'Waiting for Cloudflare: 4\u00a0min so far, up to 30. You can leave this page.',
        );
        await tunnel.stop();
      });

      it('ends the wait with who failed and what to do, and reaps the client', async () => {
        const { child, tunnel, started } = slowPublisher();
        await vi.advanceTimersByTimeAsync(TUNNEL_PUBLISH_WAIT_MS + 1_000);

        const state = await started;
        expect(state.status).toBe('error');
        expect(state.error).toContain(
          'Cloudflare did not publish the link within 30 minutes',
        );
        expect(state.error).toContain('Try again later');
        expect(child.kill).toHaveBeenCalledWith('SIGTERM');
        expect(tunnel.allowedHosts()).toEqual([]);
      });

      it('keeps an address known to be unpublished off the screen through a short network outage', async () => {
        const { outcome, tunnel } = slowPublisher();
        await vi.advanceTimersByTimeAsync(2 * 60_000);

        outcome.now = 'cannot-check';
        await vi.advanceTimersByTimeAsync(10_000);
        expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });

        await vi.advanceTimersByTimeAsync(TUNNEL_UNCHECKED_SHOW_AFTER_MS);
        expect(tunnel.state()).toMatchObject({
          status: 'open',
          unchecked: true,
        });
        await tunnel.stop();
      });
    });

    it('shows a connected address with a warning once this Mac has only been unable to check it, past the wait', async () => {
      const log = vi.fn<TunnelLog>();
      const { tunnel, child } = harness({
        probePublic: async () => 'cannot-check',
        uncheckedAfterMs: 30,
        log,
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);

      const state = await started;
      expect(state).toMatchObject({
        status: 'open',
        url: 'https://abc.trycloudflare.com',
        unchecked: true,
        error: null,
      });
      expect(tunnel.allowedHosts()).toEqual(['*.trycloudflare.com']);
      expect(log.mock.calls.map(([, message]) => message)).toContain(
        'Public address shown unchecked: this Mac could not check it',
      );
      await tunnel.stop();
    });

    it('does not show an unchecked address before the wait is over', async () => {
      const { tunnel, child } = harness({
        probePublic: async () => 'cannot-check',
        uncheckedAfterMs: 60_000,
        connectWaitMs: 120_000,
      });
      void tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);
      await delivered();
      await delivered();

      expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });
      await tunnel.stop();
    });

    it('does not show an unchecked address while the client has no connection', async () => {
      const { tunnel, child } = harness({
        probePublic: async () => 'cannot-check',
        uncheckedAfterMs: 0,
        connectWaitMs: 120_000,
      });
      void tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      await delivered();
      await delivered();

      expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });
      await tunnel.stop();
    });

    it('stays strict when a working check says the address does not answer yet, and gives up at the wait', async () => {
      let call = 0;
      const { tunnel, child } = harness({
        probePublic: async () =>
          ++call % 2 === 0 ? 'not-yet' : 'cannot-check',
        uncheckedAfterMs: 0,
        connectWaitMs: 60,
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);

      const state = await started;
      expect(call).toBeGreaterThan(3);
      expect(state.status).toBe('error');
      expect(state.error).toContain('did not answer');
    });

    it('admits and checks the address the client printed last while it starts', async () => {
      const probePublic = vi.fn(
        async (): Promise<PublicProbeOutcome> => 'not-yet',
      );
      const { tunnel, child } = harness({ probePublic });
      void tunnel.start(47616);
      child.stderr.push('INF |  https://first-name.trycloudflare.com  |\n');
      child.stderr.push('INF |  https://second-name.trycloudflare.com  |\n');
      await vi.waitFor(() => {
        expect(probePublic).toHaveBeenCalledWith(
          'https://second-name.trycloudflare.com',
        );
      });

      expect(tunnel.allowedHosts()).toEqual(['second-name.trycloudflare.com']);
      await tunnel.stop();
    });

    it('opens on the readiness endpoint when the connected line never comes', async () => {
      let ready = false;
      const child = fakeChild();
      const tunnel = new RemoteTunnel({
        spawnProcess: vi.fn(() => child) as never,
        resolveBin: cloudflaredOnly,
        probePublic: answersAlways,
        livenessPollMs: 2,
        probeReady: async () => ready,
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(
        'INF Starting metrics server on 127.0.0.1:20243/metrics\n',
      );
      await delivered();
      await delivered();
      expect(tunnel.state().status).toBe('starting');

      ready = true;
      expect((await started).status).toBe('open');
      await tunnel.stop();
    });

    it('says what the client complains about while it connects, leaving out the certificate noise', async () => {
      const { tunnel, child } = harness();
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(`2026-11-08T12:30:40Z ERR ${FEATURES_TIMEOUT}\n`);
      await delivered();
      expect(tunnel.state().detail).toBe(`cloudflared: ${FEATURES_TIMEOUT}`);

      child.stderr.push(
        '2026-11-08T12:32:40Z ERR Cannot determine default origin certificate path. No file cert.pem\n',
      );
      await delivered();
      expect(tunnel.state().detail).toBe(`cloudflared: ${FEATURES_TIMEOUT}`);

      child.stderr.push(REGISTERED);
      expect((await started).detail).toBeNull();
    });

    it('gives up in the client’s own words when it never connects, and reaps it', async () => {
      const { tunnel, child } = harness({
        connectWaitMs: 20,
        probePublic: async () => 'not-yet',
      });
      const started = tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(`2026-11-08T12:30:40Z ERR ${FEATURES_TIMEOUT}\n`);

      const state = await started;
      expect(state.status).toBe('error');
      expect(state.url).toBeNull();
      expect(state.error).toContain('could not connect');
      expect(state.error).toContain('i/o timeout');
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it('lets a stop end the wait, and no later answer reopens it', async () => {
      vi.useFakeTimers();
      const child = fakeChild();
      child.kill = vi.fn(() => true);
      let answers = false;
      const probePublic = vi.fn(async (): Promise<PublicProbeOutcome> =>
        answers ? 'answers' : 'not-yet',
      );
      const tunnel = new RemoteTunnel({
        spawnProcess: vi.fn(() => child) as never,
        resolveBin: cloudflaredOnly,
        publicProbeIntervalMs: 1_000,
        probePublic,
      });
      void tunnel.start(47616);
      child.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      child.stderr.push(REGISTERED);
      await vi.advanceTimersByTimeAsync(1);

      void tunnel.stop();
      answers = true;
      const calls = probePublic.mock.calls.length;
      await vi.advanceTimersByTimeAsync(5_000);

      expect(tunnel.state().status).toBe('off');
      expect(tunnel.allowedHosts()).toEqual([]);
      expect(probePublic).toHaveBeenCalledTimes(calls);
    });

    it('opens ngrok’s address only once it answers, admitting that exact host until then', async () => {
      vi.useFakeTimers();
      const child = fakeChild();
      let now: PublicProbeOutcome = 'not-yet';
      const probePublic = vi.fn(async (): Promise<PublicProbeOutcome> => now);
      const tunnel = new RemoteTunnel({
        spawnProcess: vi.fn(() => child) as never,
        resolveBin: (name) =>
          name === 'ngrok' ? '/opt/homebrew/bin/ngrok' : null,
        probePublic,
      });
      const started = tunnel.start(47616);
      child.stdout.push('{"url":"https://9b36-1-2-3-4.ngrok-free.app"}\n');
      await vi.advanceTimersByTimeAsync(5_000);

      expect(tunnel.state()).toMatchObject({ status: 'starting', url: null });
      expect(tunnel.allowedHosts()).toEqual(['9b36-1-2-3-4.ngrok-free.app']);

      now = 'answers';
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await started).toMatchObject({
        status: 'open',
        url: 'https://9b36-1-2-3-4.ngrok-free.app',
        unchecked: false,
      });
      expect(tunnel.allowedHosts()).toEqual(['*.ngrok-free.app']);
      await tunnel.stop();
    });

    it('does not take an answer from the address before for the one printed since', async () => {
      const answer: ((outcome: PublicProbeOutcome) => void)[] = [];
      const { tunnel, child } = harness({
        bins: ['ngrok'],
        probePublic: () =>
          new Promise((resolve) => {
            answer.push(resolve);
          }),
      });
      void tunnel.start(47616);
      child.stdout.push('{"url":"https://9b36-1-2-3-4.ngrok-free.app"}\n');
      child.stdout.push('{"url":"https://5cd3-1-2-3-4.ngrok-free.app"}\n');
      await delivered();

      answer[0]!('answers');
      await delivered();
      expect(tunnel.state().status).toBe('starting');
      expect(answer).toHaveLength(2);

      answer[1]!('answers');
      await delivered();
      expect(tunnel.state()).toMatchObject({
        status: 'open',
        url: 'https://5cd3-1-2-3-4.ngrok-free.app',
      });
      await tunnel.stop();
    });
  });

  describe('with ngrok installed beside cloudflared', () => {
    const NGROK_URL = 'https://9b36-1-2-3-4.ngrok-free.app';
    const NGROK_REFUSED =
      '{"lvl":"crit","msg":"command failed","err":"authentication failed: Your ngrok-agent version \\"3.22.1\\" is too old.\\n\\nUpdate it: https://ngrok.com\\r\\n\\r\\nERR_NGROK_121\\r\\n"}\n';

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function both(first: PublicProbeOutcome = 'unpublished') {
      const cloudflared = fakeChild();
      const ngrok = fakeChild();
      const outcome = { now: first };
      const ngrokOutcome: { now: PublicProbeOutcome } = { now: 'answers' };
      const spawnProcess = vi.fn((bin: string) =>
        bin.endsWith('/ngrok') ? ngrok : cloudflared,
      );
      const tunnel = new RemoteTunnel({
        spawnProcess: spawnProcess as never,
        resolveBin: (name) => `/opt/homebrew/bin/${name}`,
        probePublic: async (url) =>
          url === NGROK_URL ? ngrokOutcome.now : outcome.now,
      });
      const started = tunnel.start(47616);
      const print = (): void => {
        cloudflared.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
        cloudflared.stderr.push(REGISTERED);
      };
      const startedBins = (): string[] =>
        spawnProcess.mock.calls.map(([bin]) => bin);
      return {
        cloudflared,
        ngrok,
        outcome,
        ngrokOutcome,
        tunnel,
        started,
        print,
        startedBins,
      };
    }

    it('starts ngrok once the name is late, opens its address and ends cloudflared', async () => {
      const h = both();
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS - 1_000);
      expect(h.startedBins()).toEqual(['/opt/homebrew/bin/cloudflared']);

      await vi.advanceTimersByTimeAsync(2_000);
      expect(h.startedBins()).toEqual([
        '/opt/homebrew/bin/cloudflared',
        '/opt/homebrew/bin/ngrok',
      ]);
      expect(h.cloudflared.kill).not.toHaveBeenCalled();
      expect(h.tunnel.state()).toMatchObject({
        status: 'starting',
        detail: 'Cloudflare is slow, so Geniro is trying ngrok too…',
      });

      h.ngrok.stdout.push(`{"msg":"started tunnel","url":"${NGROK_URL}"}\n`);
      const state = await h.started;
      expect(state).toMatchObject({
        status: 'open',
        provider: 'ngrok',
        url: NGROK_URL,
        error: null,
      });
      expect(state.detail).toContain('your ngrok account');
      expect(h.cloudflared.kill).toHaveBeenCalledWith('SIGTERM');

      await vi.advanceTimersByTimeAsync(TUNNEL_PUBLISH_WAIT_MS);
      expect(h.tunnel.state()).toEqual(state);
      expect(h.tunnel.allowedHosts()).toEqual(['*.ngrok-free.app']);
    });

    it.each<PublicProbeOutcome>(['not-yet', 'unpublished', 'cannot-check'])(
      'keeps Cloudflare going while ngrok’s printed address is only %s, and lets it win',
      async (ngrokOutcome) => {
        const h = both();
        h.ngrokOutcome.now = ngrokOutcome;
        h.print();
        await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS + 1_000);
        h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
        await vi.advanceTimersByTimeAsync(2 * TUNNEL_UNCHECKED_SHOW_AFTER_MS);

        expect(h.tunnel.state()).toMatchObject({
          status: 'starting',
          url: null,
        });
        expect(h.cloudflared.kill).not.toHaveBeenCalled();
        expect(h.tunnel.allowedHosts()).toEqual([
          'abc.trycloudflare.com',
          '9b36-1-2-3-4.ngrok-free.app',
        ]);

        h.outcome.now = 'answers';
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.started).toMatchObject({
          status: 'open',
          provider: 'cloudflared',
        });
        expect(h.ngrok.kill).toHaveBeenCalledWith('SIGTERM');
        expect(h.tunnel.allowedHosts()).toEqual(['*.trycloudflare.com']);
        await h.tunnel.stop();
      },
    );

    it('gives up on an ngrok address that never answers, and goes on waiting for Cloudflare', async () => {
      const h = both();
      h.ngrokOutcome.now = 'cannot-check';
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS + 1_000);
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(TUNNEL_CONNECT_WAIT_MS + 1_000);

      expect(h.ngrok.kill).toHaveBeenCalledWith('SIGTERM');
      expect(h.cloudflared.kill).not.toHaveBeenCalled();
      expect(h.tunnel.state()).toMatchObject({
        status: 'starting',
        error:
          'The link did not answer within 5 minutes, though ngrok connected.',
      });
      expect(h.tunnel.allowedHosts()).toEqual(['abc.trycloudflare.com']);

      h.outcome.now = 'answers';
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'cloudflared',
      });
      await h.tunnel.stop();
    });

    it('shows an ngrok address this Mac cannot check, with the warning, once Cloudflare is gone', async () => {
      const h = both();
      h.ngrokOutcome.now = 'cannot-check';
      h.cloudflared.stderr.push('ERR 429 Too Many Requests\n');
      await vi.advanceTimersByTimeAsync(1);
      h.cloudflared.emit('exit', 1, null);
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(TUNNEL_UNCHECKED_SHOW_AFTER_MS + 1_000);

      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'ngrok',
        unchecked: true,
      });
      await h.tunnel.stop();
    });

    it('starts ngrok 25 s after the press when cloudflared prints nothing', async () => {
      const h = both();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS - 1);
      expect(h.startedBins()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(h.startedBins()).toHaveLength(2);
      expect(h.cloudflared.kill).not.toHaveBeenCalled();
      expect(h.tunnel.state().detail).toBe(
        'Cloudflare is slow, so Geniro is trying ngrok too…',
      );

      h.ngrok.stdout.push(NGROK_REFUSED);
      await vi.advanceTimersByTimeAsync(1);
      h.ngrok.emit('exit', 1, null);
      expect(h.tunnel.state().detail).toBe('Waiting for Cloudflare…');
      await h.tunnel.stop();
    });

    it('shows ngrok’s address with the warning when nothing can be checked and cloudflared has no connection', async () => {
      const h = both('cannot-check');
      h.ngrokOutcome.now = 'cannot-check';
      h.cloudflared.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS);
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(TUNNEL_UNCHECKED_SHOW_AFTER_MS + 1_000);

      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'ngrok',
        unchecked: true,
      });
      await h.tunnel.stop();
    });

    it('goes on with ngrok after a silent cloudflared has been ended', async () => {
      const h = both();
      h.ngrokOutcome.now = 'not-yet';
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS);
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(TUNNEL_URL_WAIT_MS);
      expect(h.cloudflared.kill).toHaveBeenCalledWith('SIGTERM');

      h.ngrokOutcome.now = 'answers';
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'ngrok',
        unchecked: false,
      });
      await h.tunnel.stop();
    });

    it('starts no ngrok after a stop', async () => {
      const h = both();
      await vi.advanceTimersByTimeAsync(5_000);
      await h.tunnel.stop();
      await vi.advanceTimersByTimeAsync(2 * TUNNEL_BACKUP_AFTER_MS);

      expect(h.startedBins()).toHaveLength(1);
      expect((await h.started).status).toBe('off');
    });

    it('leaves ngrok alone when Cloudflare answers in time', async () => {
      const h = both('answers');
      h.print();
      expect((await h.started).provider).toBe('cloudflared');
      await vi.advanceTimersByTimeAsync(2 * TUNNEL_BACKUP_AFTER_MS);

      expect(h.startedBins()).toEqual(['/opt/homebrew/bin/cloudflared']);
      await h.tunnel.stop();
    });

    it('keeps Cloudflare’s address when it opens before ngrok does, and ends ngrok', async () => {
      const h = both();
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS + 1_000);
      h.outcome.now = 'answers';
      await vi.advanceTimersByTimeAsync(1_000);

      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'cloudflared',
        detail: null,
      });
      expect(h.ngrok.kill).toHaveBeenCalledWith('SIGTERM');
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(1);
      expect(h.tunnel.state().url).toBe('https://abc.trycloudflare.com');
      await h.tunnel.stop();
    });

    it('keeps waiting for Cloudflare when ngrok refuses, with ngrok’s reason, and tries it once', async () => {
      const h = both();
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS + 1_000);
      h.ngrok.stdout.push(NGROK_REFUSED);
      await vi.advanceTimersByTimeAsync(1);
      h.ngrok.emit('exit', 1, null);
      await vi.advanceTimersByTimeAsync(4 * 60_000);

      expect(h.tunnel.state()).toMatchObject({
        status: 'starting',
        detail:
          'Waiting for Cloudflare: 4\u00a0min so far, up to 30. You can leave this page.',
        error:
          'ngrok could not start: authentication failed: Your ngrok-agent version "3.22.1" is too old.',
      });
      expect(h.startedBins()).toHaveLength(2);
      expect(h.cloudflared.kill).not.toHaveBeenCalled();

      h.outcome.now = 'answers';
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'cloudflared',
        error: null,
      });
      await h.tunnel.stop();
    });

    it('starts ngrok at once when cloudflared is refused a tunnel', async () => {
      const h = both();
      h.cloudflared.stderr.push(
        'ERR Error unmarshaling QuickTunnel response: error code: 1015 status_code="429 Too Many Requests"\n',
      );
      await vi.advanceTimersByTimeAsync(1);
      h.cloudflared.emit('exit', 1, null);

      expect(h.startedBins()).toHaveLength(2);
      expect(h.tunnel.state()).toMatchObject({
        status: 'starting',
        detail: 'Cloudflare gave no link, so Geniro is trying ngrok…',
      });
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'ngrok',
      });
      await h.tunnel.stop();
    });

    it('fails with both reasons once neither client can open an address', async () => {
      const h = both();
      h.cloudflared.stderr.push('ERR 429 Too Many Requests\n');
      h.ngrok.stdout.push(NGROK_REFUSED);
      await vi.advanceTimersByTimeAsync(1);
      h.cloudflared.emit('exit', 1, null);
      await vi.advanceTimersByTimeAsync(1);
      h.ngrok.emit('exit', 1, null);

      const state = await h.started;
      expect(state.status).toBe('error');
      expect(state.error).toBe(
        'cloudflared could not start: 429 Too Many Requests\nngrok could not start: authentication failed: Your ngrok-agent version "3.22.1" is too old.',
      );
      expect(h.tunnel.allowedHosts()).toEqual([]);
    });

    it('tries ngrok when this Mac cannot check Cloudflare’s address, and opens the one that answers', async () => {
      const h = both('cannot-check');
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS);
      expect(h.startedBins()).toHaveLength(2);

      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(1);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'ngrok',
        unchecked: false,
      });
      expect(h.cloudflared.kill).toHaveBeenCalledWith('SIGTERM');
      await h.tunnel.stop();
    });

    it('shows Cloudflare’s address with the warning at the usual time when neither can be checked', async () => {
      const h = both('cannot-check');
      h.ngrokOutcome.now = 'cannot-check';
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS);
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(4_000);
      expect(h.tunnel.state().status).toBe('starting');
      await vi.advanceTimersByTimeAsync(2_000);

      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'cloudflared',
        unchecked: true,
      });
      expect(h.ngrok.kill).toHaveBeenCalledWith('SIGTERM');
      await h.tunnel.stop();
    });

    it('holds an address it cannot check while ngrok may still open one, until ngrok gives up', async () => {
      const h = both('cannot-check');
      h.print();
      await vi.advanceTimersByTimeAsync(
        TUNNEL_BACKUP_AFTER_MS + TUNNEL_URL_WAIT_MS - 1_000,
      );
      expect(h.tunnel.state()).toMatchObject({ status: 'starting', url: null });

      await vi.advanceTimersByTimeAsync(2_000);
      expect(await h.started).toMatchObject({
        status: 'open',
        provider: 'cloudflared',
        unchecked: true,
      });
      await h.tunnel.stop();
    });

    it('does not open an address as unchecked on connecting once a check has found it unpublished', async () => {
      const h = both('cannot-check');
      h.cloudflared.stderr.push('INF |  https://abc.trycloudflare.com  |\n');
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS);
      h.ngrok.stdout.push(NGROK_REFUSED);
      await vi.advanceTimersByTimeAsync(1);
      h.ngrok.emit('exit', 1, null);
      await vi.advanceTimersByTimeAsync(TUNNEL_UNCHECKED_SHOW_AFTER_MS);

      h.outcome.now = 'unpublished';
      await vi.advanceTimersByTimeAsync(1_000);
      h.cloudflared.stderr.push(REGISTERED);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(h.tunnel.state()).toMatchObject({ status: 'starting', url: null });
      await h.tunnel.stop();
    });

    it('ends both clients on stop, and neither can open an address after it', async () => {
      const h = both();
      h.print();
      await vi.advanceTimersByTimeAsync(TUNNEL_BACKUP_AFTER_MS + 1_000);
      await h.tunnel.stop();
      h.outcome.now = 'answers';
      h.ngrok.stdout.push(`{"url":"${NGROK_URL}"}\n`);
      await vi.advanceTimersByTimeAsync(5_000);

      expect(h.cloudflared.kill).toHaveBeenCalledWith('SIGTERM');
      expect(h.ngrok.kill).toHaveBeenCalledWith('SIGTERM');
      expect((await h.started).status).toBe('off');
      expect(h.tunnel.state().status).toBe('off');
      expect(h.tunnel.allowedHosts()).toEqual([]);
    });
  });

  it('writes its starts, answers and failures to the log without the public address', async () => {
    const log = vi.fn<TunnelLog>();
    const { tunnel, child } = harness({ log });
    const started = tunnel.start(47616);
    child.stderr.push('INF |  https://secret-name.trycloudflare.com  |\n');
    child.stderr.push(REGISTERED);
    await started;

    child.stderr.push(
      'ERR lookup secret-name.trycloudflare.com: no such host, see https://secret-name.trycloudflare.com\n',
    );
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    child.exitCode = 1;
    child.emit('exit', 1, null);

    expect(log.mock.calls.map(([, message]) => message)).toEqual([
      'Public address starting',
      'Public address answers',
      'Public address failed',
    ]);
    expect(log).toHaveBeenCalledWith(
      'info',
      'Public address answers',
      expect.objectContaining({ provider: 'cloudflared' }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-name');
    expect(JSON.stringify(log.mock.calls)).toContain('<address>');
  });

  it('logs a close it was asked for', async () => {
    const log = vi.fn<TunnelLog>();
    const { tunnel, child } = harness({ bins: ['ngrok'], log });
    const started = tunnel.start(47616);
    child.stdout.push('{"url":"https://9b36-1-2-3-4.ngrok-free.app"}\n');
    await started;
    await tunnel.stop();

    expect(log.mock.calls.map(([, message]) => message)).toEqual([
      'Public address starting',
      'Public address answers',
      'Public address closed',
    ]);
  });

  it('does not start a second client while one is already open', async () => {
    const { tunnel, child, spawnProcess } = harness();
    const started = tunnel.start(47616);
    child.stderr.push('https://abc.trycloudflare.com\n');
    child.stderr.push(REGISTERED);
    await started;

    await tunnel.start(47616);
    expect(spawnProcess).toHaveBeenCalledTimes(1);
  });
});

describe('probeReady', () => {
  it("answers the readiness endpoint's own verdict, and no connection when nothing answers", async () => {
    let status = 200;
    const server = createServer((req, res) => {
      res.statusCode = req.url === '/ready' ? status : 404;
      res.end();
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${String(port)}/ready`;

    expect(await probeReady(url)).toBe(true);
    status = 503;
    expect(await probeReady(url)).toBe(false);

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    expect(await probeReady(url)).toBe(false);
  });
});
