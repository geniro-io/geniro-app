import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadServerEnv, readServerConfig } from './config';

describe('loadServerEnv', () => {
  let file: string;

  beforeEach(() => {
    const config = mkdtempSync(join(tmpdir(), 'server-env-'));
    file = join(config, 'geniro', 'server.env');
    vi.stubEnv('XDG_CONFIG_HOME', config);
    vi.stubEnv('GENIRO_SERVER_ENV_FILE', '');
    vi.stubEnv('SYNTHETIC_TOKEN', undefined);
  });
  afterEach(() => {
    delete process.env.SYNTHETIC_TOKEN;
    vi.unstubAllEnvs();
  });

  it('reads the file of the folder the user configured, and tells the daemon which one it is', () => {
    mkdirSync(join(file, '..'));
    writeFileSync(
      file,
      'SYNTHETIC_TOKEN=marker\nGENIRO_SERVER_ENV_FILE=/elsewhere\n',
      { mode: 0o600 },
    );

    loadServerEnv();

    expect(process.env.SYNTHETIC_TOKEN).toBe('marker');
    expect(process.env.GENIRO_SERVER_ENV_FILE).toBe(file);
  });

  it('does not start on a restored file others may read, and says how to close it without a word of it', () => {
    mkdirSync(join(file, '..'));
    writeFileSync(file, 'SYNTHETIC_TOKEN=marker\n');
    chmodSync(file, 0o644);

    expect(() => loadServerEnv()).toThrow(`chmod 600 '${file}'`);
    expect(process.env.SYNTHETIC_TOKEN).toBeUndefined();
  });

  it('refuses anything but a file, and needs none', () => {
    expect(() => loadServerEnv()).not.toThrow();
    mkdirSync(file, { recursive: true });
    expect(() => loadServerEnv()).toThrow('is not a file');
  });
});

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
