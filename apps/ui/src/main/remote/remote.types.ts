/**
 * The LAN gateway's MAIN-ONLY operational tuning — rate limits, TTLs, the
 * preferred port. Nothing here reaches the renderer bundle; the wire
 * contract both processes read (route paths, headers, the request/response
 * shapes) lives in `shared/remote.ts` instead.
 *
 * WHY THIS LIVES IN MAIN AND NOT IN THE DAEMON. The daemon binds `127.0.0.1`
 * only, and that is a hard project constraint
 * (`.claude/rules/network-constraints.md` → LAN gateway). Nothing here changes it: the gateway is a SECOND listener,
 * owned by the Electron main process, that serves the renderer bundle and
 * reverse-proxies to the daemon over loopback. So the whole of this app's
 * LAN-facing surface is this directory, and the daemon's own rule stays
 * literally true.
 *
 * Main also owns the two things a phone needs that the daemon cannot give it:
 * the renderer bundle (`out/renderer`, an artifact of THIS app) and the
 * `window.geniro` bridge, which is main-process IPC and has no daemon side at
 * all.
 */

/**
 * The port the gateway prefers, one above the daemon's own `47615`.
 *
 * Deterministic rather than negotiated, because the user TYPES this into a
 * phone: a port that moved every launch would make the link unmemorable and
 * every printed QR stale. A busy port still falls back to a free one — the
 * bound value is what every link is built from.
 */
export const REMOTE_PREFERRED_PORT = 47616;

/**
 * How long a tunnel client is given to report its public address.
 *
 * Generous because the wait is a network round trip to the provider's edge,
 * not a local one: cloudflared was measured answering in about five seconds
 * and ngrok in about one, so this is a bound on a client that is WEDGED rather
 * than a budget a healthy one spends. It has to trip eventually, or a press
 * with no answer leaves a spinner that never resolves.
 */
export const TUNNEL_URL_WAIT_MS = 45_000;

/**
 * How long a client that printed its URL is given to connect. Measured at 3 min
 * 16 s for cloudflared when the servers in `/etc/resolv.conf` do not answer (a
 * VPN client left disconnected), against a second or two otherwise.
 */
export const TUNNEL_CONNECT_WAIT_MS = 5 * 60_000;

/**
 * How long a connected client is kept while the provider has not published its
 * name. Cloudflare publishes quick tunnel names late at busy hours: users
 * measured 2–22 min in December 2026 (cloudflare/cloudflared#1835), this
 * project 4 min 8 s. A new client starts that wait over.
 */
export const TUNNEL_PUBLISH_WAIT_MS = 30 * 60_000;

/**
 * How long after a press the first client may go without an address that
 * answers before the next installed one is started beside it. Quick tunnel
 * names used to be published within 20.3 s of the URL line; ngrok answers in
 * 1–2.4 s.
 */
export const TUNNEL_BACKUP_AFTER_MS = 25_000;

/**
 * How often a printed address is checked for answering through the public
 * route.
 */
export const TUNNEL_PUBLIC_PROBE_INTERVAL_MS = 1_000;

/**
 * How long this Mac must have been unable to check a connected client's
 * address (a network that intercepts DNS or TLS) before it is shown with a
 * warning: since its URL line, or since the checks stopped running.
 */
export const TUNNEL_UNCHECKED_SHOW_AFTER_MS = 30_000;

/** How many checks in a row must have been unable to run before an address is shown unchecked. */
export const TUNNEL_UNCHECKED_MIN_RESULTS = 3;

/** How long one DNS question of that check may take. */
export const TUNNEL_PUBLIC_DNS_TIMEOUT_MS = 2_000;

/**
 * How long finding the zone's nameservers may take. Generous: the system's
 * resolver list can start with servers that never answer (a VPN left
 * disconnected), each costing a {@link TUNNEL_PUBLIC_DNS_TIMEOUT_MS}.
 */
export const TUNNEL_PUBLIC_NAMESERVERS_TIMEOUT_MS = 15_000;

/** How long the request through the public address may take, start to end. */
export const TUNNEL_PUBLIC_PROBE_TIMEOUT_MS = 4_000;

/** The most of an answer that check reads; the gateway's session answer is far smaller. */
export const TUNNEL_PUBLIC_ANSWER_MAX_BYTES = 4_096;

/**
 * How many output chunks of a failing tunnel client are kept for its error.
 *
 * The tail is what makes a failure actionable — a client refusing an expired
 * authtoken says so in its own words — while the whole of a chatty client's
 * log is neither readable in a settings panel nor bounded.
 */
export const TUNNEL_OUTPUT_KEPT = 40;

/** How often an open tunnel's client is asked whether it still holds a connection. */
export const TUNNEL_LIVENESS_POLL_MS = 15_000;

/**
 * How long a tunnel may hold no connection before its address is reported as
 * expired.
 *
 * Must stay below the time after which the provider deletes an unconnected
 * quick tunnel (about thirteen minutes for cloudflared's), so a Mac back from
 * a night's sleep is told within {@link TUNNEL_EXPIRY_CONFIRM_MS} plus two
 * polls of waking; and above the outages a tunnel comes back from on the same
 * address (a few minutes).
 */
export const TUNNEL_EXPIRED_AFTER_MS = 10 * 60_000;

/** How long a readiness probe may take before it counts as "no connection". */
export const TUNNEL_READY_PROBE_TIMEOUT_MS = 3_000;

/**
 * How far apart two readiness answers may be and still belong to one
 * continuous watch. Two further apart had a sleep between them. Above how far
 * App Nap stretches a hidden window's timers, and below the provider's
 * deletion of an unconnected quick tunnel.
 */
export const TUNNEL_ANSWER_GAP_MS = 5 * 60_000;

/**
 * How long "no connection" must be answered without a break before the
 * address is reported as expired — so one failed answer, such as the first
 * after a wake while the network is still coming back, never ends a tunnel
 * that reconnects.
 */
export const TUNNEL_EXPIRY_CONFIRM_MS = 60_000;

/**
 * Wrong codes a device may offer before it is locked out, and for how long.
 *
 * A six-digit code is a million values, which is plenty against a human and
 * nothing against a script — so the bound that matters is the RATE, not the
 * length. The lockout is per remote address, since that is the only stable
 * thing about an unpaired caller.
 */
export const PAIRING_MAX_ATTEMPTS = 5;
export const PAIRING_LOCKOUT_MS = 5 * 60_000;

/**
 * Wrong codes across ALL addresses before pairing is shut for everyone.
 *
 * The per-address bound above is the one that reads naturally, and on its own
 * it is not a bound at all: an attacker on the same network picks a new source
 * address whenever they run out of attempts, which on IPv6 costs nothing, so
 * five tries per address is five tries per TRY. This is the ceiling that
 * actually holds a six-digit secret — and tripping it ROTATES the code, so the
 * value being guessed at stops existing rather than merely becoming
 * temporarily unguessable.
 */
export const PAIRING_MAX_GLOBAL_ATTEMPTS = 20;

/**
 * How many addresses the attempt table remembers.
 *
 * Same reasoning from the other side: the table is keyed by something the
 * caller chooses, so without a cap an unauthenticated stranger can grow it for
 * as long as the app runs. The oldest entry goes first, which is the safe
 * direction — an evicted attacker is still held by the global ceiling, while
 * an evicted innocent merely gets their attempts back.
 */
export const PAIRING_MAX_TRACKED_ADDRESSES = 256;

/**
 * How long a pairing code stands before it is replaced.
 *
 * It rotates rather than living for the session because it is shown on screen:
 * a code that never changed would be readable by anyone who ever glanced at
 * that settings page, for as long as the app runs.
 */
export const PAIRING_CODE_TTL_MS = 10 * 60_000;

/** The size of the QR code's one-time key: 128 bits. */
export const PAIRING_KEY_BYTES = 16;

/** How long after pairing a device may say that it is one already listed. */
export const PAIRING_SAME_DEVICE_MS = 5 * 60_000;

/** How many listed devices that question offers. */
export const PAIRING_SAME_DEVICE_OFFERED = 3;

/**
 * How many sign-ins on public links one device keeps, the least recently used
 * going first: each new link adds one. Those at home are not counted.
 */
export const DEVICE_MAX_PUBLIC_SIGN_INS = 20;

/** How often a device in use has that written down: requests come by the dozen. */
export const DEVICE_USED_EVERY_MS = 60_000;
