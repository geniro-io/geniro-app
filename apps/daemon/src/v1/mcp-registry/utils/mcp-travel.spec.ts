import { homedir } from 'node:os';

import { describe, expect, it } from 'vitest';

import type { McpServerFile } from '../mcp-registry.types';
import { packed } from './mcp-travel';

const command = (rest: Partial<McpServerFile>): McpServerFile => ({
  name: 'one',
  kind: 'command',
  command: 'npx',
  auth: 'none',
  enabled: true,
  ...rest,
});
const remote = (url: string): McpServerFile => ({
  name: 'one',
  kind: 'remote',
  url,
  auth: 'none',
  enabled: true,
});

describe('a server packed for another machine', () => {
  it.each([
    'http://localhost:3000/mcp',
    'http://127.0.0.1:3845/mcp',
    'http://[::1]:3845/mcp',
    'http://192.168.1.20/mcp',
    'http://100.101.1.2/mcp',
    'http://studio.local/mcp',
  ])('stays with an address of the Mac’s own network: %s', (url) => {
    expect(packed(remote(url), null, {})).toHaveProperty('stays');
  });

  it('stays with a name nobody proves: without https a server’s network may give it to another', () => {
    expect(packed(remote('http://mcp.shop.example/mcp'), null, {})).toEqual({
      stays:
        'answers at mcp.shop.example without https, and on a server that name may lead to another one',
    });
  });

  it('goes with a public address', () => {
    expect(
      packed(remote('https://mcp.linear.app/mcp'), null, {}),
    ).toHaveProperty('file.url', 'https://mcp.linear.app/mcp');
  });

  it.each([
    { command: '/Applications/Figma.app/Contents/MacOS/mcp' },
    { args: ['--root', '/Users/me/notes'] },
    { args: ['--root=~/notes'] },
    { args: [`-v${homedir()}:/data`] },
    { env: { ROOT: '/Volumes/disk' } },
    { env: { ROOT: '${HOME}/notes' } },
  ])('stays with a program or files of the Mac: %j', (rest) => {
    expect(packed(command(rest), null, { HOME: homedir() })).toHaveProperty(
      'stays',
    );
  });

  it('starts a known program by its name, wherever the Mac has it', () => {
    expect(
      packed(command({ command: '/opt/homebrew/bin/uvx' }), null, {}),
    ).toHaveProperty('file.command', 'uvx');
  });

  it('fills in what it takes from the Mac’s environment and marks it as a key', () => {
    expect(
      packed(
        command({
          env: { TOKEN: '${MY_TOKEN}', MODE: 'fast', KEY: { secret: true } },
        }),
        { secrets: { env: { KEY: 'stored' } } },
        { MY_TOKEN: 'from-the-shell' },
      ),
    ).toMatchObject({
      file: {
        env: { TOKEN: { secret: true }, MODE: 'fast', KEY: { secret: true } },
      },
      env: { TOKEN: 'from-the-shell', KEY: 'stored' },
    });
  });

  it('stays while something it needs is not on the Mac either', () => {
    expect(packed(command({ env: { TOKEN: '${NOT_SET}' } }), null, {})).toEqual(
      { stays: 'needs NOT_SET, not set on this Mac' },
    );
  });

  it('forgets which copies of the CLIs it was moved from', () => {
    expect(
      packed(
        command({
          movedFrom: [
            { cli: 'claude', profile: null, scope: 'user', name: 'one' },
          ],
        }),
        null,
        {},
      ),
    ).not.toHaveProperty('file.movedFrom');
  });
});
