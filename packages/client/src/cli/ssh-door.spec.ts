import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { openSshDoor } from './ssh-door.js';

/** An `ssh` that writes down its arguments and does what `-W` asks, on this machine. */
function fakeSsh(): { path: string; args: () => string[] } {
  const folder = mkdtempSync(join(tmpdir(), 'ssh-'));
  const path = join(folder, 'ssh');
  writeFileSync(
    `${path}.mjs`,
    `import { writeFileSync } from 'node:fs';
import { connect } from 'node:net';
const args = process.argv.slice(2);
writeFileSync(${JSON.stringify(`${path}.args`)}, JSON.stringify(args));
if (args.at(-1) === 'nobody') {
  process.stderr.write('nobody: Permission denied (publickey).');
  process.exit(255);
}
const [host, port] = args[args.indexOf('-W') + 1].split(':');
const socket = connect(Number(port), host);
process.stdin.pipe(socket).pipe(process.stdout);
`,
  );
  writeFileSync(
    path,
    `#!/bin/sh\nexec '${process.execPath}' '${path}.mjs' "$@"\n`,
  );
  chmodSync(path, 0o755);
  return {
    path,
    args: () => JSON.parse(readFileSync(`${path}.args`, 'utf8')) as string[],
  };
}

describe('openSshDoor', () => {
  it('carries a request to the far loopback port, with nothing of the user’s shared', async () => {
    const far = createServer((_req, res) => res.end('far')).listen(
      0,
      '127.0.0.1',
    );
    await once(far, 'listening');
    const { port } = far.address() as AddressInfo;
    const ssh = fakeSsh();
    const door = await openSshDoor('me@box', port, ssh.path);
    try {
      expect(await (await fetch(door.url)).text()).toBe('far');
    } finally {
      door.close();
      far.closeAllConnections();
      far.close();
    }
    const args = ssh.args();
    expect(args.slice(-4)).toEqual(['-W', `127.0.0.1:${port}`, '--', 'me@box']);
    expect(args).toEqual(
      expect.arrayContaining([
        'BatchMode=yes',
        'ForwardAgent=no',
        'ForwardX11=no',
      ]),
    );
    await expect(fetch(door.url)).rejects.toThrow();
  });

  it('keeps what ssh said when it could not connect', async () => {
    const door = await openSshDoor('nobody', 1, fakeSsh().path);
    try {
      await expect(fetch(door.url)).rejects.toThrow();
      expect(door.said()).toContain('Permission denied');
    } finally {
      door.close();
    }
  });
});
