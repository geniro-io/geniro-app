import { describe, expect, it } from 'vitest';

import { readServerConfig } from './config';

describe('readServerConfig', () => {
  it('admits no proxy name nobody wrote down', () => {
    expect(readServerConfig({})).toMatchObject({ port: 47617, proxyHosts: [] });
  });

  it('reads the names of the proxy one by one', () => {
    expect(
      readServerConfig({
        GENIRO_SERVER_PORT: '5000',
        GENIRO_SERVER_NAME: ' box ',
        GENIRO_SERVER_PROXY_HOSTS: 'box.tail1.ts.net, geniro.example.net:8443,',
      }),
    ).toEqual({
      port: 5000,
      hostName: 'box',
      proxyHosts: ['box.tail1.ts.net', 'geniro.example.net:8443'],
    });
  });

  it.each(['0', '70000', '80a', '1.5'])('refuses the port %s', (port) => {
    expect(() => readServerConfig({ GENIRO_SERVER_PORT: port })).toThrow(
      'GENIRO_SERVER_PORT',
    );
  });
});
