import type { App, Session, WebContents } from 'electron';

import {
  type AdmitTarget,
  type EgressProxy,
  startEgressProxy,
} from './browser/egress-proxy';

/**
 * What keeps a page this app FRAMES — an agent-authored artifact, a plugin's
 * page — off the network beyond the library CDNs and the sites of approved
 * plugins, where the page's own CSP cannot reach.
 *
 * The artifact frame is `sandbox="allow-scripts"` under `ARTIFACT_PAGE_CSP`,
 * which stops fetch, XHR, WebSocket and every subresource but scripts,
 * stylesheets and fonts from {@link ARTIFACT_CDN_HOSTS}. Neither stops a link
 * navigating the frame itself — `guardArtifactFrameNavigations` in
 * `artifact-frame-navigation.ts` does — nor
 * WebRTC: CSP has no directive for `RTCPeerConnection`, and an ICE server
 * or a remote candidate is a network destination the page names itself.
 * MEASURED under this app's Electron with the exact artifact CSP, the frame
 * sandboxed inside a page under the renderer's own CSP, every destination an
 * address on this machine's LAN interface (so "reached" is observable):
 *
 * | measure                              | STUN/UDP | TURN/UDP | TURN/TCP | ICE UDP | ICE TCP | DNS for a TURN hostname |
 * | ------------------------------------ | -------- | -------- | -------- | ------- | ------- | ----------------------- |
 * | none                                 | 5 pkts   | 10 pkts  | 1 conn   | 97 pkts | 1 conn  | queried                 |
 * | policy only                          | 0        | 0        | 1 conn   | 0       | 2 conns | queried                 |
 * | policy + black-hole proxy            | 0        | 0        | 0        | 0       | 0       | STILL queried           |
 * | policy + resolver rules              | 0        | 0        | 0        | 0       | 0       | none                    |
 * | `force-webrtc-ip-handling-policy`    | 5 pkts   | 10 pkts  | 1 conn   | 97 pkts | 1 conn  | —                       |
 *
 * So the policy alone stops only UDP; TCP (a TURN server, or a remote ICE-TCP
 * candidate the page adds itself) still leaves. A proxy takes that TCP, and the
 * DNS query WebRTC makes to resolve a TURN hostname — a channel that carries
 * whatever the page spells into the name — survives it, which is what the
 * resolver rules close. The Chromium switch that sounds like the policy did
 * nothing at all here.
 *
 * The black hole of that table is now only the fallback. In its place the
 * session gets a loopback proxy ({@link installSessionProxy}) that asks about
 * every connection: the library CDNs are always admitted, any other host only
 * while an approved plugin names it. WebRTC's TURN over TCP goes through that
 * proxy too, so it would reach every admitted host; what stops it is that its
 * CONNECT carries no `User-Agent`, which the proxy refuses, while those of a
 * page's requests and WebSockets carry one. MEASURED in a throwaway app under
 * Electron 45.8.2: `fetch`, a picture and a WebSocket sent the header, TURN over
 * TCP and over TLS, to a name and to an address, did not; a hostile page under a
 * policy with no site made no connection (through the proxy, direct TCP, UDP),
 * and an approved page's requests worked. That is how Chromium behaves, not a
 * promise of it, so it is measured again at every Electron upgrade.
 *
 * It is applied process-wide: the renderer's own CSP already confines it to
 * `'self'` and `127.0.0.1`, loopback is never proxied, and every outbound
 * request this app makes on purpose — the update feed, `gh`, a tunnel — is made
 * by Node or by a child process, neither of which uses Chromium's network
 * stack. Behind the proxy Chromium hands over a site's name without resolving
 * it, so no remote host needs an exemption from the resolver rules or from the
 * proxy, and a site is admitted or dropped without a restart
 * (`apps/ui/src/main/AGENTS.md` → Security, and
 * `.claude/rules/network-constraints.md`, items 3 and 11).
 */

/**
 * The hosts an artifact page may load libraries and fonts from.
 *
 * TWIN PARSER: the https sources of `ARTIFACT_PAGE_CSP` in
 * `apps/daemon/src/v1/agents/utils/artifact-page.ts` — the CSP decides what the
 * page may ask for, this is what the session's proxy always admits, so a host in
 * one but not the other is a library that fails silently.
 * `network-lockdown.spec.ts` reads the daemon file and fails when they differ.
 */
export const ARTIFACT_CDN_HOSTS = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
] as const;

const LIBRARY_HOSTS: ReadonlySet<string> = new Set(ARTIFACT_CDN_HOSTS);
/** The page's CSP names the library hosts over https alone. */
const LIBRARY_PORT = 443;

/**
 * WebRTC may use no UDP that is not proxied — and there is no proxy that
 * carries UDP, so in effect no UDP at all.
 */
export const WEBRTC_IP_HANDLING_POLICY = 'disable_non_proxied_udp';

/**
 * Every hostname Chromium resolves answers NOT FOUND, except loopback — the
 * daemon (`127.0.0.1`) and the dev server (`localhost`). Measured to also refuse
 * a TCP connect to a non-loopback IP LITERAL, since `*` matches one.
 */
export const HOST_RESOLVER_RULES = [
  'MAP * ~NOTFOUND',
  'EXCLUDE localhost',
  'EXCLUDE 127.0.0.1',
].join(', ');

/**
 * What the session gets when its own proxy cannot start: a proxy nothing answers
 * on, for every destination but loopback (which Chromium never proxies). Under
 * the policy WebRTC sends its TCP through the session's proxy, so this is where
 * that TCP goes to die. A SOCKS handshake sent to the discard port is refused or
 * answered with nonsense either way.
 */
export const BLACK_HOLE_PROXY = 'socks5://127.0.0.1:9';

/**
 * The part that must be in place before the app is ready — Chromium reads its
 * switches when its network service starts.
 */
export function applyNetworkLockdownSwitches(
  commandLine: Pick<App['commandLine'], 'appendSwitch'>,
): void {
  commandLine.appendSwitch('host-resolver-rules', HOST_RESOLVER_RULES);
}

/** The per-page part: WebRTC's policy is a property of each WebContents. */
export function lockDownWebContents(
  contents: Pick<WebContents, 'setWebRTCIPHandlingPolicy'>,
): void {
  contents.setWebRTCIPHandlingPolicy(WEBRTC_IP_HANDLING_POLICY);
}

/**
 * Apply {@link lockDownWebContents} to EVERY WebContents this app creates —
 * the main window, a reopened one, DevTools, anything added later — at the
 * moment it is created, before it can load a page. Keyed on creation rather
 * than on `createWindow` so a second window path cannot forget it.
 */
export function installWebContentsLockdown(app: Pick<App, 'on'>): void {
  app.on('web-contents-created', (_event, contents) => {
    lockDownWebContents(contents);
  });
}

export interface SessionProxyDeps {
  /** Whether an approved plugin's page may reach this host and port now. */
  admitsSite: AdmitTarget;
  /** Told why the session is left with {@link BLACK_HOLE_PROXY}. */
  onFallback: (error: unknown) => void;
}

/**
 * The session part: a loopback proxy that lets through the library CDNs and the
 * sites of approved plugins, or {@link BLACK_HOLE_PROXY} when it cannot start.
 * No bypass rule is ever set: Chromium's own loopback bypass keeps the window's
 * daemon and dev server direct, and `<-loopback>` would take them away.
 */
export async function installSessionProxy(
  session: Pick<Session, 'setProxy'>,
  { admitsSite, onFallback }: SessionProxyDeps,
): Promise<EgressProxy | null> {
  let proxy: EgressProxy | null = null;
  try {
    proxy = await startEgressProxy({
      admit: async (host, port, signal) =>
        port === LIBRARY_PORT && LIBRARY_HOSTS.has(host)
          ? true
          : admitsSite(host, port, signal),
    });
    await session.setProxy({ proxyRules: `http://127.0.0.1:${proxy.port}` });
    return proxy;
  } catch (error) {
    onFallback(error);
    await proxy?.close();
    await session.setProxy({ proxyRules: BLACK_HOLE_PROXY });
    return null;
  }
}

/**
 * Answers a site that asks a page of the app's own for a client certificate with
 * none: unanswered, Electron hands over the first one in the user's Keychain. So
 * does a request of no page, whose session cannot be told. Other sessions keep
 * Electron's answer.
 */
export function refuseClientCertificates(
  app: Pick<App, 'on'>,
  isOwn: (contents: WebContents) => boolean,
): void {
  app.on(
    'select-client-certificate',
    (event, contents, _url, _certificates, callback) => {
      if (contents === null || isOwn(contents)) {
        event.preventDefault();
        callback();
      }
    },
  );
}
