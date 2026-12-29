import { describe, expect, it } from 'vitest';

import {
  pluginSites,
  readPluginSite,
  siteConnectSources,
  sitesAdmit,
  siteSources,
} from './plugin-sites';

describe('readPluginSite', () => {
  it.each([
    ['api.github.com', { host: 'api.github.com', port: null }],
    ['Grafana.Example.com:3000', { host: 'grafana.example.com', port: 3000 }],
    [
      '*.githubusercontent.com',
      { host: 'githubusercontent.com', wildcard: true },
    ],
    ['http://build.example.com', { host: 'build.example.com', plain: true }],
    ['10.0.0.5:8080', { host: '10.0.0.5', port: 8080 }],
  ])('takes %s', (entry, site) => {
    expect(readPluginSite(entry)).toMatchObject({
      ok: true,
      site: { entry, plain: false, wildcard: false, port: null, ...site },
    });
  });

  it.each([
    ['*', 'names every site'],
    ['http://*', 'names every site'],
    ['*.com', 'at least two names'],
    ['a.*.example.com', 'must be a host name'],
    ['api.github.com/repos', 'without a path'],
    ['api.github.com/', 'without a path'],
    ['user@example.com', 'user name'],
    ['https://example.com', 'leave https:// out'],
    ['example.com:0', 'port'],
    ['example.com:70000', 'port'],
    ["example.com 'unsafe-inline'", 'must be a host name'],
    ['example.com; script-src *', 'must be a host name'],
    ['', 'must be a host name'],
  ])('refuses %s with its reason', (entry, reason) => {
    expect(readPluginSite(entry)).toEqual({
      ok: false,
      error: expect.stringContaining(reason) as string,
    });
  });

  it.each([
    'localhost',
    'localhost:47615',
    'LOCALHOST',
    'app.localhost',
    '*.localhost',
    '*.0.0.1',
    '*.0.1',
    'http://localhost:3000',
    '127.0.0.1',
    '127.8.8.8',
    '127.1',
    '0177.0.0.1',
    '0x7f000001',
    '2130706433',
    '0.0.0.0',
    '0',
    '[::1]',
    '::1',
  ])('refuses this Mac itself, written as %s', (entry) => {
    expect(readPluginSite(entry).ok).toBe(false);
  });
});

describe('sitesAdmit', () => {
  const sites = pluginSites([
    'api.github.com',
    'grafana.example.com:3000',
    '*.example.org',
    'http://plain.example.net',
  ]);

  it.each([
    ['api.github.com', 443],
    ['API.GitHub.com', 443],
    ['grafana.example.com', 3000],
    ['a.example.org', 443],
    ['a.b.example.org', 443],
    ['plain.example.net', 80],
  ])('admits %s on %i', (host, port) => {
    expect(sitesAdmit(sites, host, port)).toBe(true);
  });

  it.each([
    ['another port', 'api.github.com', 8443],
    ['the unencrypted port of an https site', 'api.github.com', 80],
    ['the default port of a site named with one', 'grafana.example.com', 443],
    ['the https port of a plain site', 'plain.example.net', 443],
    ['a name under a site named without *', 'x.api.github.com', 443],
    ['the bare name under a wildcard', 'example.org', 443],
    ['a name that only ends alike', 'evilexample.org', 443],
    ['a name that only begins alike', 'api.github.com.evil.test', 443],
    ['a site nobody named', 'example.com', 443],
  ])('refuses %s', (_what, host, port) => {
    expect(sitesAdmit(sites, host, port)).toBe(false);
  });
});

it('writes the sources of a policy, with a WebSocket twin of the same encryption for connections alone', () => {
  const sites = pluginSites(['*.example.org:8443', 'http://plain.example.net']);

  expect(siteSources(sites)).toEqual([
    'https://*.example.org:8443',
    'http://plain.example.net',
  ]);
  expect(siteConnectSources(sites)).toEqual([
    'https://*.example.org:8443',
    'wss://*.example.org:8443',
    'http://plain.example.net',
    'ws://plain.example.net',
  ]);
});
