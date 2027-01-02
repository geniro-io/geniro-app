import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Session } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AdmitTarget, startEgressProxy } from './browser/egress-proxy';
import {
  applyNetworkLockdownSwitches,
  ARTIFACT_CDN_HOSTS,
  installSessionProxy,
  installWebContentsLockdown,
  refuseClientCertificates,
} from './network-lockdown';

vi.mock('./browser/egress-proxy', () => ({ startEgressProxy: vi.fn() }));

/**
 * What these pin is the CONFIGURATION — which policy, which rules, which proxy
 * — because that is the part a refactor can quietly weaken. Whether Chromium
 * honours it cannot be observed from a unit test; that was measured under the
 * app's own Electron with a real sandboxed artifact frame, and the table in
 * `network-lockdown.ts` records what each piece was measured to stop.
 */
describe('network lockdown', () => {
  it('gives EVERY WebContents the app creates the no-UDP WebRTC policy, at creation', () => {
    const app = new EventEmitter();
    installWebContentsLockdown(app as never);
    const window = { setWebRTCIPHandlingPolicy: vi.fn() };
    const another = { setWebRTCIPHandlingPolicy: vi.fn() };

    app.emit('web-contents-created', {}, window);
    app.emit('web-contents-created', {}, another);

    // Not `default_public_interface_only`, which was measured to stop nothing.
    expect(window.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith(
      'disable_non_proxied_udp',
    );
    expect(another.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith(
      'disable_non_proxied_udp',
    );
  });

  it('refuses every hostname lookup EXCEPT the loopback the app itself talks to', () => {
    const commandLine = { appendSwitch: vi.fn() };

    applyNetworkLockdownSwitches(commandLine);

    expect(commandLine.appendSwitch).toHaveBeenCalledTimes(1);
    const [name, rules] = commandLine.appendSwitch.mock.calls[0] as [
      string,
      string,
    ];
    expect(name).toBe('host-resolver-rules');
    // Without the two exclusions the daemon (127.0.0.1) and the dev server
    // (localhost) would be refused along with everything else. A remote host
    // named here would be reachable by WebRTC directly.
    expect(rules.split(',').map((part) => part.trim())).toEqual([
      'MAP * ~NOTFOUND',
      'EXCLUDE localhost',
      'EXCLUDE 127.0.0.1',
    ]);
  });

  describe('the window’s proxy', () => {
    const start = vi.mocked(startEgressProxy);
    const close = vi.fn(async () => undefined);
    const PROXY = {
      port: 4321,
      tunnelFailure: () => null,
      leadsElsewhere: () => false,
      close,
    };

    afterEach(() => {
      vi.clearAllMocks();
    });

    const setUp = () => ({
      session: {
        setProxy: vi.fn<Session['setProxy']>(async () => undefined),
      },
      admitsSite: vi.fn<AdmitTarget>(async () => false),
      onFallback: vi.fn(),
    });

    it('is a loopback proxy, with Chromium’s own loopback bypass left alone', async () => {
      start.mockResolvedValue(PROXY);
      const { session, admitsSite, onFallback } = setUp();

      expect(
        await installSessionProxy(session, { admitsSite, onFallback }),
      ).toBe(PROXY);

      // A bypass rule for a remote host would let WebRTC reach it directly, and
      // `<-loopback>` would take the daemon away from the window.
      expect(session.setProxy.mock.calls).toEqual([
        [{ proxyRules: 'http://127.0.0.1:4321' }],
      ]);
      expect(onFallback).not.toHaveBeenCalled();
    });

    it('always admits the library hosts over https, and asks about everything else', async () => {
      start.mockResolvedValue(PROXY);
      const { session, admitsSite, onFallback } = setUp();
      await installSessionProxy(session, { admitsSite, onFallback });
      const admit = start.mock.calls[0]?.[0]?.admit;
      const { signal } = new AbortController();

      for (const host of ARTIFACT_CDN_HOSTS) {
        expect(await admit?.(host, 443, signal), host).toBe(true);
      }
      expect(admitsSite).not.toHaveBeenCalled();
      expect(await admit?.('unpkg.com', 8443, signal)).toBe(false);
      expect(await admit?.('evil.unpkg.com', 443, signal)).toBe(false);
      admitsSite.mockResolvedValue(true);
      expect(await admit?.('api.example.com', 443, signal)).toBe(true);
      expect(admitsSite).toHaveBeenLastCalledWith(
        'api.example.com',
        443,
        signal,
      );
    });

    it('is the black hole when the proxy cannot start, and the reason is reported', async () => {
      const failure = new Error('no port');
      start.mockRejectedValue(failure);
      const { session, admitsSite, onFallback } = setUp();

      expect(
        await installSessionProxy(session, { admitsSite, onFallback }),
      ).toBeNull();

      expect(session.setProxy.mock.calls).toEqual([
        [{ proxyRules: 'socks5://127.0.0.1:9' }],
      ]);
      expect(onFallback).toHaveBeenCalledWith(failure);
    });

    it('is the black hole when the session refuses the proxy', async () => {
      start.mockResolvedValue(PROXY);
      const { session, admitsSite, onFallback } = setUp();
      session.setProxy.mockRejectedValueOnce(new Error('refused'));

      expect(
        await installSessionProxy(session, { admitsSite, onFallback }),
      ).toBeNull();

      expect(session.setProxy).toHaveBeenLastCalledWith({
        proxyRules: 'socks5://127.0.0.1:9',
      });
      expect(close).toHaveBeenCalled();
    });
  });

  it('hands no client certificate to a page of the window’s session, and leaves the in-app browser’s', () => {
    const app = new EventEmitter();
    const own = {} as Session;
    refuseClientCertificates(
      app as never,
      (contents) => contents.session === own,
    );
    const ask = (contents: { session: Session } | null) => {
      const event = { preventDefault: vi.fn() };
      const callback = vi.fn();
      app.emit(
        'select-client-certificate',
        event,
        contents,
        'https://site.test/',
        [{ subjectName: 'The user' }],
        callback,
      );
      return {
        taken: event.preventDefault.mock.calls.length > 0,
        answers: callback.mock.calls,
      };
    };

    expect(ask({ session: own })).toEqual({ taken: true, answers: [[]] });
    expect(ask(null)).toEqual({ taken: true, answers: [[]] });
    expect(ask({ session: {} as Session })).toEqual({
      taken: false,
      answers: [],
    });
  });

  it('exempts exactly the hosts the artifact page’s own CSP admits', () => {
    // A TWIN of the daemon's policy: a host the CSP admits but this blocks is
    // a library that fails silently in the app, and a host this admits that
    // the CSP does not is network reach nothing asked for.
    const source = readFileSync(
      join(__dirname, '../../../daemon/src/v1/agents/utils/artifact-page.ts'),
      'utf8',
    );
    const array =
      /export const ARTIFACT_PAGE_CSP = \[([\s\S]*?)\]\.join\('; '\);/.exec(
        source,
      );
    expect(array).not.toBeNull();
    const hosts = new Set(
      [...array![1]!.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map(
        (match) => match[1],
      ),
    );

    expect([...hosts].sort()).toEqual([...ARTIFACT_CDN_HOSTS].sort());
  });
});
