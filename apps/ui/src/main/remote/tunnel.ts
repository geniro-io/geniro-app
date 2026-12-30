import { type ChildProcess, spawn } from 'node:child_process';

import {
  type RemoteTunnelState,
  TUNNEL_OFF,
  type TunnelProviderId,
} from '../../shared/remote';
import { resolveBinary } from '../resolve-binary';
import {
  TUNNEL_ANSWER_GAP_MS,
  TUNNEL_BACKUP_AFTER_MS,
  TUNNEL_CONNECT_WAIT_MS,
  TUNNEL_EXPIRED_AFTER_MS,
  TUNNEL_EXPIRY_CONFIRM_MS,
  TUNNEL_LIVENESS_POLL_MS,
  TUNNEL_OUTPUT_KEPT,
  TUNNEL_PUBLIC_PROBE_INTERVAL_MS,
  TUNNEL_PUBLISH_WAIT_MS,
  TUNNEL_READY_PROBE_TIMEOUT_MS,
  TUNNEL_UNCHECKED_MIN_RESULTS,
  TUNNEL_UNCHECKED_SHOW_AFTER_MS,
  TUNNEL_URL_WAIT_MS,
} from './remote.types';
import {
  createPublicProbe,
  type PublicProbeOutcome,
  tunnelZone,
} from './tunnel-public-probe';

/**
 * One tunnel client geniro knows how to drive.
 *
 * Everything CLI-specific about a provider is a field here and nothing about
 * one is branched on elsewhere in this directory — the same rule the daemon's
 * agent adapters follow, and for the same reason: a third provider should be
 * a row in {@link PROVIDERS} rather than an `if` in the supervisor.
 */
interface TunnelProvider {
  id: TunnelProviderId;
  /** What the user is told is running. */
  label: string;
  /** Who publishes the address, as the user is told it. */
  company: string;
  /** The binary name, resolved through `resolveBinary` — never spawned bare. */
  bin: string;
  args(port: number): string[];
  /**
   * Finds the public URL in the client's own output. Group 1 when the pattern
   * has one (ngrok's URL is a JSON field), else the whole match.
   */
  url: RegExp;
  /**
   * For a client that prints its URL before it is connected: its line for
   * holding a connection to the provider. Without one, the URL line says it is
   * connected. Either way the address opens only once it answers through the
   * public route: a connection says nothing about the name being in DNS or
   * routed by the edge.
   */
  connected?: RegExp;
  /** The client's own complaint about why it has no connection yet, group 1. */
  complaint?: RegExp;
  /** What the user should know about an address this client opened. */
  note?: string;
  /**
   * The client's own readiness endpoint, which answers 200 only while the
   * client holds a connection to the provider: `address` captures (group 1)
   * its `127.0.0.1:port` in the client's output — loopback only, since the
   * public address is never probed — and `path` is where it answers. A
   * provider without one is watched for its exit alone.
   */
  readiness?: { address: RegExp; path: string };
}

/**
 * In PREFERENCE order. A press starts the first one installed; the next one is
 * started beside it only when that one fails or its address is late
 * ({@link TUNNEL_BACKUP_AFTER_MS}), and whichever answers first is kept.
 *
 * cloudflared leads because its quick tunnel needs no account and no
 * configuration, has no page of its own in front of the address and does not
 * put the user's public IP in the name. ngrok needs an authtoken already on
 * disk and has both, but its names answer about a second after the start.
 */
const PROVIDERS: readonly TunnelProvider[] = [
  {
    id: 'cloudflared',
    label: 'cloudflared',
    company: 'Cloudflare',
    bin: 'cloudflared',
    // `--no-autoupdate`: the client otherwise replaces its own binary and
    // restarts mid-session, which drops the tunnel under a URL already on the
    // user's screen. `--metrics 127.0.0.1:0`: the default listens on
    // `localhost` in a port range every cloudflared on the machine shares, so
    // the readiness endpoint is pinned to loopback and its port read back
    // from the client's own log line.
    args: (port) => [
      'tunnel',
      '--no-autoupdate',
      '--metrics',
      '127.0.0.1:0',
      '--url',
      `http://127.0.0.1:${port}`,
    ],
    url: /(https:\/\/[a-z0-9-]+\.trycloudflare\.com)/i,
    connected: /Registered tunnel connection/,
    // Every quick tunnel logs the missing origin certificate as an error.
    complaint: /\bERR\s+(?!Cannot determine default origin certificate)(.+)/,
    readiness: {
      address: /Starting metrics server on (127\.0\.0\.1:\d+)\/metrics/,
      path: '/ready',
    },
  },
  {
    id: 'ngrok',
    label: 'ngrok',
    company: 'ngrok',
    bin: 'ngrok',
    args: (port) => [
      'http',
      String(port),
      '--log',
      'stdout',
      '--log-format',
      'json',
    ],
    url: /"url":"(https:\/\/[^"]+)"/i,
    complaint:
      /"msg":"(?:failed to reconnect session|command failed)".*"err":"((?:[^"\\]|\\")+)/,
    note: 'This link runs through your ngrok account. A browser may show an ngrok warning first: press Visit Site there. The link itself may contain your public IP address.',
  },
];

const CHECKING = 'Checking that the link opens…';

function wholeMinutes(ms: number): string {
  return String(Math.round(ms / 60_000));
}

/**
 * The `*.suffix` the host guard is widened by while a tunnel serves this URL.
 *
 * DERIVED from the address the client actually handed back rather than stored
 * per provider, because a provider's suffix is not one value: a paid ngrok
 * account is served from `*.ngrok.app` or a domain of the user's own, and a
 * table of literals would silently fail to admit exactly the users who paid.
 * Dropping the leading label is also what makes the mask survive the rotation
 * this whole wildcard exists for.
 *
 * A URL whose host has too few labels answers null, and the guard refuses a
 * one-label suffix besides — two independent refusals of the same widening,
 * which is deliberate: this one keeps a bad mask from ever being offered, and
 * `wildcardAdmits` keeps one from being honoured if it is.
 */
export function tunnelHostPattern(url: string): string | null {
  const zone = tunnelZone(url);
  return zone === null ? null : `*.${zone}`;
}

/** What the tunnel writes to the daemon's log. Never handed the public URL. */
export type TunnelLog = (
  level: 'info' | 'warn',
  message: string,
  context: Record<string, string>,
) => void;

const PUBLIC_URL = /https?:\/\/\S+/gi;

/** `text` with every URL, and every bare host in the zone of `seen`, masked. */
function withoutAddresses(text: string, seen: string | null): string {
  const masked = text.replace(PUBLIC_URL, '<address>');
  const zone = seen === null ? null : tunnelZone(seen);
  if (zone === null) {
    return masked;
  }
  const escaped = zone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return masked.replace(
    new RegExp(`[a-z0-9-]+\\.${escaped}`, 'gi'),
    '<address>',
  );
}

export interface RemoteTunnelOptions {
  /** Test seams — a spec drives a fake client rather than opening a tunnel. */
  spawnProcess?: typeof spawn;
  resolveBin?: (name: string) => string | null;
  /** Test seam for the URL wait; defaults to {@link TUNNEL_URL_WAIT_MS}. */
  urlWaitMs?: number;
  /** Test seam for the connect wait; defaults to {@link TUNNEL_CONNECT_WAIT_MS}. */
  connectWaitMs?: number;
  /** Test seam for the public check's pace; defaults to {@link TUNNEL_PUBLIC_PROBE_INTERVAL_MS}. */
  publicProbeIntervalMs?: number;
  /** Test seam for the public check; defaults to a fresh {@link createPublicProbe} per start. */
  probePublic?: (url: string) => Promise<PublicProbeOutcome>;
  /** Test seam for showing an address this Mac cannot check; defaults to {@link TUNNEL_UNCHECKED_SHOW_AFTER_MS}. */
  uncheckedAfterMs?: number;
  log?: TunnelLog;
  /** Test seam for the liveness poll; defaults to {@link TUNNEL_LIVENESS_POLL_MS}. */
  livenessPollMs?: number;
  /** Test seam for the readiness request; defaults to {@link probeReady}. */
  probeReady?: (url: string) => Promise<boolean>;
}

interface InstalledProvider {
  provider: TunnelProvider;
  bin: string;
}

interface TunnelClient {
  /** The address it printed, which the guard admits while it is checked. */
  url: string | null;
  stopTimers(): void;
}

/** One press for an address, shared by every client started for it. */
interface TunnelStart {
  port: number;
  settled: boolean;
  first: TunnelProvider;
  firstError: string | null;
  /** What the first client's wait is for. */
  firstWait: () => string | null;
  /** Installed, and not started for this press yet. */
  spare: InstalledProvider | null;
  backup: { provider: TunnelProvider; error: string | null } | null;
  finish(next: RemoteTunnelState): void;
}

function failed(
  provider: TunnelProviderId | null,
  error: string,
): RemoteTunnelState {
  return {
    status: 'error',
    provider,
    url: null,
    error,
    detail: null,
    unchecked: false,
  };
}

function waitDetailOf(start: TunnelStart): string | null {
  if (start.backup === null) {
    return start.firstWait();
  }
  if (start.backup.error !== null) {
    return start.firstWait() ?? `Waiting for ${start.first.company}…`;
  }
  return start.firstError === null
    ? `${start.first.company} is slow, so Geniro is trying ${start.backup.provider.label} too…`
    : `${start.first.company} gave no link, so Geniro is trying ${start.backup.provider.label}…`;
}

/** End a client; resolves once it has exited or been SIGKILLed. Never throws. */
async function reap(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(escalate);
      resolve();
    };
    // SIGTERM lets the client close its connection to the provider; the
    // escalation is what stops a wedged one from holding up a quit.
    const escalate = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 2_000);
    escalate.unref?.();
    child.once('exit', done);
    child.kill('SIGTERM');
  });
}

/**
 * Whether the client's readiness endpoint at `url` answers 200. Never throws:
 * an unreachable endpoint is a client without a connection, not an error.
 */
export async function probeReady(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TUNNEL_READY_PROBE_TIMEOUT_MS),
    });
    const ok = res.ok;
    // Unread, the body would hold the socket until garbage collection; the
    // cleanup failing (the timeout firing meanwhile) leaves the answer alone.
    await res.body?.cancel().catch(() => undefined);
    return ok;
  } catch {
    return false;
  }
}

/**
 * The child process that gives the LAN gateway an INTERNET address.
 *
 * geniro runs no relay and hosts nothing: it starts a tunnel client the USER
 * has installed, on the user's own machine, pointed at the loopback side of a
 * listener that is already running, and reads the address that client prints.
 * Nothing about the daemon changes — it still binds `127.0.0.1` and is still
 * reachable only through the gateway, under the same Host guard, the same
 * pairing gate and the same injected credential.
 *
 * It is opened by a PRESS and never on geniro's own initiative, and it is torn
 * down with the app: the process is this one's child, so a quit takes it, and
 * `stop()` is called from the gateway's own teardown rather than left to the
 * kernel.
 */
export class RemoteTunnel {
  /** The clients still wanted. */
  private readonly clients = new Map<ChildProcess, TunnelClient>();
  private current: RemoteTunnelState = TUNNEL_OFF;
  /** An in-flight `start()`, so two presses cannot open two clients. */
  private starting: Promise<RemoteTunnelState> | null = null;
  private readonly spawnProcess: typeof spawn;
  private readonly resolveBin: (name: string) => string | null;
  private readonly urlWaitMs: number;
  private readonly connectWaitMs: number;
  private readonly publicProbeIntervalMs: number;
  private readonly probePublicFn:
    ((url: string) => Promise<PublicProbeOutcome>) | null;
  private readonly uncheckedAfterMs: number;
  private readonly log: TunnelLog;
  private readonly livenessPollMs: number;
  private readonly probeReadyFn: (url: string) => Promise<boolean>;

  constructor(options: RemoteTunnelOptions = {}) {
    this.spawnProcess = options.spawnProcess ?? spawn;
    this.resolveBin = options.resolveBin ?? ((name) => resolveBinary(name));
    this.urlWaitMs = options.urlWaitMs ?? TUNNEL_URL_WAIT_MS;
    this.connectWaitMs = options.connectWaitMs ?? TUNNEL_CONNECT_WAIT_MS;
    this.publicProbeIntervalMs =
      options.publicProbeIntervalMs ?? TUNNEL_PUBLIC_PROBE_INTERVAL_MS;
    this.probePublicFn = options.probePublic ?? null;
    this.uncheckedAfterMs =
      options.uncheckedAfterMs ?? TUNNEL_UNCHECKED_SHOW_AFTER_MS;
    this.log = options.log ?? (() => undefined);
    this.livenessPollMs = options.livenessPollMs ?? TUNNEL_LIVENESS_POLL_MS;
    this.probeReadyFn = options.probeReady ?? probeReady;
  }

  state(): RemoteTunnelState {
    return this.current;
  }

  /**
   * The hosts the gateway must admit for this tunnel: its zone's pattern while
   * open, and only the exact address each client printed while it is checked
   * through the public route.
   *
   * Answered from the live state rather than the last URL seen, so a tunnel
   * that has been closed stops widening the guard at the moment it closes —
   * a mask left standing would admit a provider's whole zone for the rest of
   * the launch, for no live tunnel at all.
   */
  allowedHosts(): string[] {
    if (this.current.status === 'open' && this.current.url) {
      const pattern = tunnelHostPattern(this.current.url);
      return pattern ? [pattern] : [];
    }
    if (this.current.status === 'starting') {
      return [...this.clients.values()].flatMap(({ url }) =>
        url === null ? [] : [new URL(url).hostname.toLowerCase()],
      );
    }
    return [];
  }

  async start(port: number): Promise<RemoteTunnelState> {
    if (this.starting) {
      return this.starting;
    }
    if (this.current.status === 'open') {
      return this.current;
    }
    this.starting = this.run(port).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  /**
   * Kill every client. Idempotent, and never throws: this is called from app
   * teardown, where a failure to reap a child must not stop the quit.
   */
  async stop(): Promise<RemoteTunnelState> {
    const children = [...this.clients.keys()];
    const provider = this.current.provider;
    for (const child of children) {
      this.release(child);
    }
    this.current = TUNNEL_OFF;
    if (children.length > 0) {
      this.log('info', 'Public address closed', {
        source: 'tunnel',
        provider: provider ?? 'unknown',
      });
      await Promise.all(children.map(reap));
    }
    return this.current;
  }

  private async run(port: number): Promise<RemoteTunnelState> {
    const [first, spare] = this.installedProviders();
    if (!first) {
      this.current = failed(
        null,
        'No tunnel client found. Install one with `brew install cloudflared` (no account needed) or `brew install ngrok`.',
      );
      return this.current;
    }
    this.current = {
      status: 'starting',
      provider: first.provider.id,
      url: null,
      error: null,
      detail: null,
      unchecked: false,
    };
    return new Promise<RemoteTunnelState>((resolve) => {
      const start: TunnelStart = {
        port,
        settled: false,
        first: first.provider,
        firstError: null,
        firstWait: () => null,
        spare: spare ?? null,
        backup: null,
        finish: (next) => {
          if (start.settled) {
            return;
          }
          start.settled = true;
          this.current = next;
          resolve(next);
        },
      };
      this.launch(start, first);
    });
  }

  /** Whether the client was still wanted; from here on nothing it says counts. */
  private release(child: ChildProcess): boolean {
    this.clients.get(child)?.stopTimers();
    return this.clients.delete(child);
  }

  private showWait(start: TunnelStart): void {
    if (!start.settled) {
      this.current = {
        ...this.current,
        detail: waitDetailOf(start),
        error: start.backup?.error ?? null,
      };
    }
  }

  /** Starts the next installed client for this press; false when none is left. */
  private startBackup(start: TunnelStart): boolean {
    const { spare } = start;
    if (spare === null) {
      return false;
    }
    start.spare = null;
    start.backup = { provider: spare.provider, error: null };
    this.launch(start, spare);
    this.showWait(start);
    return true;
  }

  private launch(
    start: TunnelStart,
    { provider: chosen, bin }: InstalledProvider,
  ): void {
    const child = this.spawnProcess(bin, chosen.args(start.port), {
      // The client talks to the provider and to loopback; it needs nothing
      // from this app's environment, and `GENIRO_`-prefixed config is the
      // daemon's business rather than a third party's.
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.log('info', 'Public address starting', {
      source: 'tunnel',
      provider: chosen.id,
    });
    const probePublic = this.probePublicFn ?? createPublicProbe();

    // The tail of what the client said, so a failure is reported in its own
    // words rather than as a bare exit code the user can do nothing with.
    const output: string[] = [];
    let watching = false;
    let publicUrl: string | null = null;
    let urlAt: number | null = null;
    let connected = false;
    let answering = false;
    let unpublished = false;
    let onPublished = (): void => undefined;
    let uncheckedRun = 0;
    let uncheckedSince: number | null = null;
    let shownUnchecked = false;
    let complaint: string | null = null;
    let probeTimer: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let backupTimer: ReturnType<typeof setTimeout> | undefined;
    let backupDue = false;
    const stopWaiting = (): void => {
      clearTimeout(backupTimer);
      clearTimeout(timer);
      clearTimeout(probeTimer);
    };
    let stopLiveness = (): void => undefined;
    const client: TunnelClient = {
      url: null,
      stopTimers: () => {
        stopWaiting();
        stopLiveness();
      },
    };
    this.clients.set(child, client);

    // Written on EVERY new URL rather than only the first, because ngrok was
    // measured handing out a new URL on a mid-session reconnect: the mask
    // still admits it, but a screen showing the old address would send the
    // user to a name nothing answers on.
    const openIfServing = (): void => {
      if (
        !this.clients.has(child) ||
        publicUrl === null ||
        urlAt === null ||
        !connected ||
        (!answering && !shownUnchecked)
      ) {
        return;
      }
      if (!start.settled) {
        this.log(
          'info',
          answering
            ? 'Public address answers'
            : 'Public address shown unchecked: this Mac could not check it',
          {
            source: 'tunnel',
            provider: chosen.id,
            secondsSinceAddress: String(
              Math.round((Date.now() - urlAt) / 100) / 10,
            ),
          },
        );
      }
      stopWaiting();
      this.current = {
        status: 'open',
        provider: chosen.id,
        url: publicUrl,
        error: null,
        detail: chosen.note ?? null,
        unchecked: !answering,
      };
      start.finish(this.current);
      for (const other of [...this.clients.keys()]) {
        if (other !== child) {
          this.release(other);
          void reap(other);
        }
      }
    };

    const waitDetail = (): string | null => {
      if (!connected) {
        return complaint === null ? null : `${chosen.label}: ${complaint}`;
      }
      if (!unpublished || urlAt === null) {
        return CHECKING;
      }
      const minutes = Math.floor((Date.now() - urlAt) / 60_000);
      return minutes < 1
        ? `Waiting for ${chosen.company} to publish the link…`
        : `Waiting for ${chosen.company}: ${String(minutes)}\u00a0min so far, up to ${wholeMinutes(TUNNEL_PUBLISH_WAIT_MS)}. You can leave this page.`;
    };

    if (chosen === start.first) {
      start.firstWait = waitDetail;
    }

    // Not beside a connected client this Mac cannot check: its address is
    // about to be shown with a warning, and this Mac could not check the next
    // client's either.
    const startBackupIfDue = (): void => {
      if (backupDue && !(connected && uncheckedRun > 0)) {
        this.startBackup(start);
      }
    };

    const markConnected = (): void => {
      connected = true;
      this.showWait(start);
      openIfServing();
    };

    const checkPublic = (): void => {
      if (start.settled || !this.clients.has(child) || publicUrl === null) {
        return;
      }
      const asked = publicUrl;
      void probePublic(asked)
        .catch((): PublicProbeOutcome => 'cannot-check')
        .then((outcome) => {
          if (start.settled || !this.clients.has(child)) {
            return;
          }
          if (publicUrl !== asked) {
            checkPublic();
            return;
          }
          if (outcome === 'answers') {
            answering = true;
            openIfServing();
            return;
          }
          // Strict while the check runs and the address does not answer;
          // only a long run of checks that could not run at all shows the
          // address unchecked.
          if (outcome === 'cannot-check') {
            uncheckedRun += 1;
            uncheckedSince ??= Date.now();
          } else {
            uncheckedRun = 0;
            uncheckedSince = null;
            const published = unpublished && outcome !== 'unpublished';
            unpublished = outcome === 'unpublished';
            if (published) {
              onPublished();
            }
          }
          startBackupIfDue();
          this.showWait(start);
          // Never while another client may still open an address that answers.
          if (
            this.clients.size === 1 &&
            uncheckedRun >= TUNNEL_UNCHECKED_MIN_RESULTS &&
            uncheckedSince !== null &&
            Date.now() - uncheckedSince >= this.uncheckedAfterMs
          ) {
            shownUnchecked = true;
            openIfServing();
            if (start.settled) {
              return;
            }
          }
          probeTimer = setTimeout(checkPublic, this.publicProbeIntervalMs);
          probeTimer.unref?.();
        });
    };

    const awaitConnection = (): void => {
      const startedAt = Date.now();
      const leftToPublish = (): number =>
        startedAt + TUNNEL_PUBLISH_WAIT_MS - Date.now();
      const giveUp = (): void => {
        const minutes = wholeMinutes(Date.now() - startedAt);
        const tryAgain = chosen === start.first ? ' Try again.' : '';
        fail(
          answering
            ? `The link opens, but ${chosen.label} never reported its connection within ${minutes} minutes.${tryAgain}`
            : !connected
              ? `${chosen.label} could not connect within ${minutes} minutes: ${complaint ?? 'it reported no error'}.${tryAgain}`
              : unpublished
                ? `${chosen.company} did not publish the link within ${minutes} minutes.${chosen === start.first ? ' Try again later.' : ''}`
                : `The link did not answer within ${minutes} minutes, though ${chosen.label} connected.${tryAgain}`,
          true,
        );
      };
      const wait = (ms: number): void => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (connected && unpublished && leftToPublish() > 0) {
            wait(leftToPublish());
            return;
          }
          giveUp();
        }, ms);
        timer.unref?.();
      };
      onPublished = () => wait(Math.min(this.connectWaitMs, leftToPublish()));
      wait(this.connectWaitMs);
      checkPublic();
    };

    const readLine = (line: string): void => {
      const readiness = chosen.readiness?.address.exec(line)?.[1];
      if (readiness && chosen.readiness && !watching) {
        watching = true;
        stopLiveness = this.watchLiveness(
          start,
          child,
          chosen,
          `http://${readiness}${chosen.readiness.path}`,
          markConnected,
          fail,
        );
      }
      const said = chosen.complaint?.exec(line)?.[1];
      if (said) {
        complaint = said.replaceAll('\\"', '"');
        this.showWait(start);
      }
      if (chosen.connected?.test(line)) {
        markConnected();
      }
      const found = chosen.url.exec(line);
      const url = found?.[1] ?? found?.[0];
      if (!url) {
        return;
      }
      const first = publicUrl === null;
      publicUrl = url;
      client.url = url;
      connected ||= !chosen.connected;
      if (first) {
        urlAt = Date.now();
        uncheckedSince = urlAt;
        this.showWait(start);
        awaitConnection();
      }
      openIfServing();
    };

    // One reader per stream. A pipe read can end mid-line, so lines are
    // matched whole: a URL or readiness line split across two reads would
    // otherwise go unseen.
    const readStream = (): ((chunk: Buffer) => void) => {
      let partial = '';
      return (chunk) => {
        // Output a stopped or replaced client still had buffered must not
        // reopen the state or start a watcher for it.
        if (!this.clients.has(child)) {
          return;
        }
        const text = chunk.toString();
        output.push(text);
        if (output.length > TUNNEL_OUTPUT_KEPT) {
          output.shift();
        }
        const lines = (partial + text).split('\n');
        partial = lines.pop() ?? '';
        for (const line of lines) {
          readLine(line);
        }
      };
    };
    child.stdout?.on('data', readStream());
    child.stderr?.on('data', readStream());

    const fail = (reason: string, reapClient = false): void => {
      if (!this.release(child)) {
        start.finish(this.current);
        return;
      }
      this.log('warn', 'Public address failed', {
        source: 'tunnel',
        provider: chosen.id,
        reason: withoutAddresses(reason, publicUrl),
      });
      if (reapClient) {
        void reap(child);
      }
      this.clientFailed(start, chosen, reason);
    };

    child.once('error', (err: Error) => {
      fail(`${chosen.label} could not be started: ${err.message}`);
    });
    // Reached after an address was handed out too: the client died, so the
    // address it served is dead with it.
    child.once('exit', (code, signal) => {
      const said = output.join('').trim().split('\n').slice(-3).join(' ');
      fail(
        publicUrl === null && complaint !== null
          ? `${chosen.label} could not start: ${complaint}`
          : `${chosen.label} stopped (${signal ?? `exit ${String(code)}`}): ${
              said || 'it printed nothing'
            }`,
      );
    });

    timer = setTimeout(() => {
      fail(
        `${chosen.label} did not report an address within ${String(
          Math.round(this.urlWaitMs / 1000),
        )}s.`,
        true,
      );
    }, this.urlWaitMs);
    timer.unref?.();
    if (chosen === start.first) {
      backupTimer = setTimeout(() => {
        backupDue = true;
        startBackupIfDue();
      }, TUNNEL_BACKUP_AFTER_MS);
      backupTimer.unref?.();
    }
  }

  /** Ends the press, or the open address, unless another client may still open one. */
  private clientFailed(
    start: TunnelStart,
    provider: TunnelProvider,
    error: string,
  ): void {
    if (start.settled) {
      this.current = failed(provider.id, error);
      return;
    }
    if (provider === start.first) {
      start.firstError = error;
    } else if (start.backup !== null) {
      start.backup.error = error;
    }
    if (this.startBackup(start)) {
      return;
    }
    if (this.clients.size > 0) {
      this.showWait(start);
      return;
    }
    start.finish(
      failed(
        start.first.id,
        [start.firstError, start.backup?.error].filter(Boolean).join('\n'),
      ),
    );
  }

  /**
   * Reports the address as expired, and reaps the client, once the client has
   * held no connection for {@link TUNNEL_EXPIRED_AFTER_MS}. The client never
   * says so itself: cloudflared retries a deleted quick tunnel forever.
   *
   * Measured on the wall clock rather than counted in polls, because the case
   * this exists for is a Mac asleep overnight, when no timer runs. For a few
   * seconds after wake the client still reports the connection it held before
   * sleeping, so a connection counts only when two answers in a row, within
   * {@link TUNNEL_ANSWER_GAP_MS} of each other, report it.
   */
  private watchLiveness(
    start: TunnelStart,
    child: ChildProcess,
    provider: TunnelProvider,
    readinessUrl: string,
    onConnected: () => void,
    fail: (reason: string, reapClient: boolean) => void,
  ): () => void {
    let connectedAt = Date.now();
    let failingSince = Date.now();
    let last: { at: number; ready: boolean } | null = null;
    let probing = false;
    const timer = setInterval(() => {
      if (probing) {
        return;
      }
      probing = true;
      void this.probeReadyFn(readinessUrl)
        .catch(() => false)
        .then((ready) => {
          probing = false;
          // A probe answered after the client was stopped or replaced decides
          // nothing.
          if (!this.clients.has(child)) {
            return;
          }
          // Before the first connection there is none to lose, so the expiry
          // clock has not started. Also opens a client whose log line for
          // connecting no longer reads as expected.
          if (!start.settled) {
            connectedAt = Date.now();
            failingSince = connectedAt;
            if (ready) {
              onConnected();
            }
            return;
          }
          const now = Date.now();
          const previous =
            last && now - last.at <= TUNNEL_ANSWER_GAP_MS ? last : null;
          last = { at: now, ready };
          if (ready) {
            if (previous?.ready) {
              connectedAt = now;
            }
            return;
          }
          if (!previous || previous.ready) {
            failingSince = now;
          }
          if (
            now - failingSince < TUNNEL_EXPIRY_CONFIRM_MS ||
            now - connectedAt < TUNNEL_EXPIRED_AFTER_MS
          ) {
            return;
          }
          fail(
            `The public address expired: ${provider.label} had no connection for over ${String(
              Math.round(TUNNEL_EXPIRED_AFTER_MS / 60_000),
            )} minutes (this Mac slept or went offline). Try again for a new one.`,
            true,
          );
        });
    }, this.livenessPollMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  private installedProviders(): InstalledProvider[] {
    return PROVIDERS.flatMap((provider) => {
      const bin = this.resolveBin(provider.bin);
      return bin ? [{ provider, bin }] : [];
    });
  }
}
