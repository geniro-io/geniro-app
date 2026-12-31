import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { parsePlaces, procFiles, readProcessPlaces } from './process-places';

describe('parsePlaces', () => {
  it('reads each process its folder and its ports, one port on two addresses once', () => {
    expect(
      parsePlaces(
        'p500\nfcwd\nn/Users/me/projects/shop\nftxt\nn/usr/local/bin/node\nftxt\nn/usr/lib/dyld\np501\nfcwd\nn/\n',
        'p500\nf21\nn*:5180\nf22\nn[::1]:3000\nf23\nn127.0.0.1:5180\n',
      ),
    ).toEqual(
      new Map([
        [
          500,
          {
            folder: '/Users/me/projects/shop',
            ports: [3000, 5180],
            executable: '/usr/local/bin/node',
          },
        ],
        [501, { folder: '/', ports: [], executable: null }],
      ]),
    );
  });

  it('takes nothing from an answer that names no folder and no port', () => {
    expect(
      parsePlaces('p500\nfcwd\nnunknown (Permission denied)\n', 'p501\nn*:*\n'),
    ).toEqual(new Map([[501, { folder: null, ports: [], executable: null }]]));
  });
});

describe('procFiles', () => {
  it('finds the folder and the program of a process where there is no lsof, one replaced while it runs too', async () => {
    const proc = mkdtempSync(join(tmpdir(), 'proc-'));
    for (const [pid, exe] of [
      ['500', '/usr/bin/node'],
      ['501', '/srv/shop/server (deleted)'],
    ] as const) {
      mkdirSync(join(proc, pid));
      symlinkSync('/srv/shop', join(proc, pid, 'cwd'));
      symlinkSync(exe, join(proc, pid, 'exe'));
    }

    expect(parsePlaces(await procFiles([500, 501, 502], proc), '')).toEqual(
      new Map([
        [500, { folder: '/srv/shop', ports: [], executable: '/usr/bin/node' }],
        [
          501,
          { folder: '/srv/shop', ports: [], executable: '/srv/shop/server' },
        ],
      ]),
    );
  });
});

describe.runIf(process.platform === 'darwin')('readProcessPlaces', () => {
  it('finds the folder and the port of a running server', async () => {
    const folder = join(
      realpathSync(mkdtempSync(join(tmpdir(), 'places-'))),
      'Проект',
    );
    mkdirSync(folder);
    const server = spawn(
      process.execPath,
      [
        '-e',
        "const s=require('node:http').createServer().listen(0,'127.0.0.1',()=>console.log(s.address().port))",
      ],
      { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    onTestFinished(() => void server.kill());
    const [port] = (await once(server.stdout, 'data')) as [Buffer];

    const places = await readProcessPlaces([server.pid as number, 999_999]);

    expect(places).toEqual(
      new Map([
        [
          server.pid,
          {
            folder,
            ports: [Number(port)],
            executable: realpathSync(process.execPath),
          },
        ],
      ]),
    );
  });
});
