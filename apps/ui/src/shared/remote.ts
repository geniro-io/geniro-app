/**
 * The LAN gateway's WIRE contract — route paths, security headers, and the
 * request/response shapes BOTH processes read: Electron main (which owns the
 * gateway itself, in `main/remote/`) and the renderer (which calls it from a
 * browser tab — real Electron or a paired phone). Everything here is safe
 * for the renderer bundle to carry.
 *
 * `main/remote/remote.types.ts` holds the other half — the main-only
 * operational tuning (rate limits, TTLs, the preferred port) the renderer
 * never needs and this file must stay free of, since a `node:` import here
 * would break the renderer build with no rule to catch it.
 */

/** How many digits a pairing code carries. */
export const PAIRING_CODE_LENGTH = 6;

/** The cookie a paired device presents on every later request. */
export const REMOTE_SESSION_COOKIE = 'geniro_remote';

/**
 * The header a bridge call must carry. See `remote-routes.ts`'s `bridge()`
 * for why (the CSRF rationale lives there, beside the check).
 */
export const REMOTE_CSRF_HEADER = 'x-geniro-remote';

/**
 * Routes the gateway answers itself rather than proxying or serving.
 *
 * Prefixed so it can never collide with a daemon route (`/v1/…`, `/ws`) or a
 * file in the renderer bundle, which is what makes "proxy everything I do not
 * recognise" a safe default instead of a guess.
 */
export const REMOTE_ROUTE_PREFIX = '/__geniro';
export const REMOTE_ROUTE_SESSION = `${REMOTE_ROUTE_PREFIX}/session`;
export const REMOTE_ROUTE_PAIR = `${REMOTE_ROUTE_PREFIX}/pair`;
export const REMOTE_ROUTE_PAIR_DEVICE = `${REMOTE_ROUTE_PAIR}/device`;
export const REMOTE_ROUTE_BRIDGE = `${REMOTE_ROUTE_PREFIX}/bridge`;
export const REMOTE_ROUTE_EVENTS = `${REMOTE_ROUTE_PREFIX}/events`;

/** The `REMOTE_ROUTE_EVENTS` event carrying `{phase}`, what `onDaemonStarting` tells a Mac window. */
export const REMOTE_EVENT_DAEMON_STARTING = 'daemon-starting';

/** The `REMOTE_ROUTE_EVENTS` event with no payload, what `onMachinesChanged` tells a Mac window. */
export const REMOTE_EVENT_MACHINES = 'machines';

/** The `REMOTE_ROUTE_EVENTS` event with no payload, what `onKeptWorktreesChanged` tells a Mac window. */
export const REMOTE_EVENT_KEPT_WORKTREES = 'kept-worktrees';

/** One device that has paired, as every screen sees it. Its sign-ins stay in main's registry. */
export interface RemoteDevice {
  /** Opaque id, minted when the device first paired. */
  id: string;
  /** What the device called itself — its user agent, trimmed. */
  label: string;
  pairedAt: string;
  lastSeenAt: string;
  /**
   * Present on a session handed out over SSH, whose holder could already do
   * anything as this machine's user: it is not held to a paired phone's limits.
   */
  owner?: true;
  /** The key its holder came in by over SSH: removed together. */
  accessId?: string;
}

/** How long a paired device goes unused before Settings offers to remove it with the other old ones. */
export const REMOTE_DEVICE_OLD_AFTER_MS = 7 * 24 * 60 * 60_000;

export function isOldRemoteDevice(
  device: RemoteDevice,
  now: number = Date.now(),
): boolean {
  return (
    device.owner !== true &&
    now - Date.parse(device.lastSeenAt) >= REMOTE_DEVICE_OLD_AFTER_MS
  );
}

const PAIR_KEY_HASH = '#pair=';

/**
 * What the Mac's QR code encodes: the address and the one-time key that signs
 * in the phone that scans it. The key travels in the fragment, which a browser
 * never sends to a server, a tunnel's included.
 */
export function pairKeyUrl(url: string, key: string): string {
  return `${url.replace(/\/$/, '')}/${PAIR_KEY_HASH}${key}`;
}

/** The key a scanned address carries; null when its fragment is none, '' when it is damaged. */
export function parsePairKeyHash(hash: string): string | null {
  if (!hash.startsWith(PAIR_KEY_HASH)) {
    return null;
  }
  const key = hash.slice(PAIR_KEY_HASH.length);
  return /^[\w-]+$/.test(key) ? key : '';
}

/**
 * The tunnel clients geniro knows how to drive, in the order it starts them:
 * the second only when the first fails or is late (`main/remote/tunnel.ts`).
 *
 * `cloudflared` leads because its quick tunnel needs NO ACCOUNT and no
 * configuration at all — measured on a clean machine, it answered with a
 * public URL in about five seconds with an empty `~/.cloudflared`. `ngrok`
 * needs an authtoken its owner has signed up for, which the user running
 * geniro may simply not have.
 */
export type TunnelProviderId = 'cloudflared' | 'ngrok';

/**
 * The INTERNET address, when the user has asked for one.
 *
 * Distinct from the LAN fields beside it in {@link RemoteAccessState} because
 * it is a different promise: those describe a listener that is already up for
 * anyone on the Wi-Fi, this describes a child process geniro started that
 * forwards a public name to it. `off` is the resting state and the one a
 * launch starts in — a tunnel is never opened on geniro's own initiative.
 */
export interface RemoteTunnelState {
  status: 'off' | 'starting' | 'open' | 'error';
  /** Which client opened the address, or was started first while none has. */
  provider: TunnelProviderId | null;
  /** The public URL, only in `open`: it is never shown before it answers. */
  url: string | null;
  /** Why it is not open; in `starting`, why the second client was no help. */
  error: string | null;
  /** In `starting`, what the wait is for; in `open`, what to know about the address. */
  detail: string | null;
  /** In `open`: shown without this Mac having seen it answer, because it could not check. */
  unchecked: boolean;
}

/**
 * The resting tunnel state, and the one every launch starts in.
 *
 * Exported because four places need to say "no public address" — the
 * supervisor, the Storybook double and two specs — and four literals is four
 * chances for one of them to describe a state the supervisor cannot produce.
 */
export const TUNNEL_OFF: RemoteTunnelState = {
  status: 'off',
  provider: null,
  url: null,
  error: null,
  detail: null,
  unchecked: false,
};

/** What Settings draws, and what the "open in browser" action builds a link from. */
export interface RemoteAccessState {
  /** The user's switch (`Settings.remoteAccessEnabled`). */
  enabled: boolean;
  /** Whether the listener is actually up — a bind can fail with the switch on. */
  listening: boolean;
  /** The bound port, or null when nothing is listening. */
  port: number | null;
  /**
   * `http://<hostname>.local:<port>` — the primary link. macOS publishes the
   * machine's own `.local` name over Bonjour with no help from this app, so
   * there is no responder to run and nothing to register.
   */
  hostUrl: string | null;
  /**
   * `http://<lan-ipv4>:<port>` — the fallback, for a network where `.local`
   * does not resolve (some Android builds, some guest networks). Both are
   * shown, because neither works everywhere.
   */
  addressUrl: string | null;
  /** The code a new device must type, and when it rotates. */
  pairingCode: string | null;
  /** The one-time key of the QR code, replaced together with the code. Only the Mac's own window gets it. */
  pairingKey: string | null;
  pairingCodeExpiresAt: string | null;
  /** Devices that have paired, the one that signed in last first. */
  devices: RemoteDevice[];
  /** Why nothing is listening, when that is the case. */
  unavailableReason: string | null;
  /** The public address, when one has been asked for. See {@link RemoteTunnelState}. */
  tunnel: RemoteTunnelState;
}

/**
 * What the LISTENER alone can answer.
 *
 * The gateway knows about its own socket, its links, its pairing code and its
 * devices; it does not know the user's switch and it does not own the tunnel
 * child process. `RemoteAccess` composes those two in, so this type is what
 * keeps the gateway from being able to invent either.
 */
export type RemoteGatewayState = Omit<RemoteAccessState, 'tunnel'>;

/** What a paired browser is told about itself. */
export interface RemoteSessionState {
  paired: boolean;
  deviceId: string | null;
  /** The owner of this server, let in over SSH: more than a paired phone. */
  owner?: true;
}

/** The answer to a pairing that succeeded. */
export interface RemotePairedState extends RemoteSessionState {
  /** Devices of the same kind this one may turn out to be, the last used first; empty when there is nothing to ask. */
  similar: RemoteDevice[];
  /** Whether the Mac's clock reads 12 hours, so the times shown beside those devices read as they do on the Mac. */
  twelveHourClock: boolean;
  /** The Mac's time zone, for the same reason: a phone may be in another. */
  timeZone?: string;
}

/**
 * A pairing attempt that did NOT succeed — the one shape `remote-routes.ts`
 * writes and `remote-session.ts` reads, imported by both so a route's wording
 * and the screen's parse of it cannot drift into two different fields again.
 * `retryAfterMs` is set only for a lockout refusal.
 */
export interface PairingRefusal {
  message: string;
  retryAfterMs?: number;
}

/**
 * A bridge call refused because the channel is native-only.
 *
 * It is a SHAPE rather than a message so the renderer can tell it from a
 * transport failure: a refusal is permanent and the UI disables the control,
 * while a failure is worth retrying. `code` is what the shim matches on.
 */
export interface RemoteRefusal {
  code: 'REMOTE_CHANNEL_DENIED';
  channel: string;
  reason: string;
}

/** One bridge call, as the browser sends it. */
export interface RemoteBridgeRequest {
  channel: string;
  args: unknown[];
}

/** One bridge reply. Exactly one of `value` / `error` / `refusal` is set. */
export interface RemoteBridgeResponse {
  value?: unknown;
  error?: string;
  refusal?: RemoteRefusal;
}
