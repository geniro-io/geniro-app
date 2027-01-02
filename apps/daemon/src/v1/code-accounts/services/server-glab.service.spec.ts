import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { delimiter, join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { environment } from '../../../environments';
import type { ReleasedArchive } from '../../../utils/released-archive';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { runManagedCommand } from '../../agents/utils/managed-command';
import type { CodeCommandRunner } from '../code-accounts.types';
import { CodeToolsService } from './code-tools.service';
import { ServerGlab } from './server-glab.service';

let home: string;
let system: string;
let site: Server;
let served: Buffer;
let release: ReleasedArchive | null;
let taken: number;
/** So many connections end before an answer. */
let breaksOff: number;
const was = environment.windowless;

const glabSaying = (version: string): string =>
  `#!/bin/sh\necho "glab ${version} (abc)"\n`;

const installed = (): ServerGlab => {
  const command: CodeCommandRunner = (options) =>
    runManagedCommand({ ...options, processes: new ProcessRegistry() });
  return new ServerGlab(new CodeToolsService(command), release, command);
};

beforeEach(async () => {
  Object.assign(environment, { windowless: true });
  home = tempDir('server-glab-home-');
  system = tempDir('server-glab-system-');
  vi.stubEnv('HOME', home);
  vi.stubEnv('PATH', [system, '/usr/bin', '/bin'].join(delimiter));

  // The one the distribution has, and before any of the computer these tests run on.
  writeFileSync(join(system, 'glab'), glabSaying('1.53.0'), { mode: 0o755 });

  const packed = tempDir('server-glab-release-');
  mkdirSync(join(packed, 'bin'));
  writeFileSync(join(packed, 'bin', 'glab'), glabSaying('1.141.0'));
  const archive = join(packed, 'glab.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', packed, 'bin']);
  served = readFileSync(archive);
  taken = 0;
  breaksOff = 0;
  site = createServer((request, response) => {
    if (breaksOff > 0) {
      breaksOff -= 1;
      request.socket.destroy();
      return;
    }
    taken += 1;
    response.end(served);
  });
  await new Promise<void>((resolve) => {
    site.listen(0, '127.0.0.1', resolve);
  });
  release = {
    url: `http://127.0.0.1:${(site.address() as AddressInfo).port}/glab`,
    bytes: served.length,
    sha256: createHash('sha256').update(served).digest('hex'),
  };
});

afterEach(() => {
  site.close();
  vi.unstubAllEnvs();
  Object.assign(environment, { windowless: was });
});

it('puts the published glab where a distribution has an old one, and agents find it', async () => {
  const glab = installed();
  await expect(glab.fits()).resolves.toBe(false);

  await Promise.all([glab.install(), glab.install()]);

  await expect(glab.fits()).resolves.toBe(true);
  expect(taken).toBe(1);
  expect(readdirSync(join(home, '.local', 'bin'))).toEqual(['glab']);
  expect(process.env.PATH!.split(delimiter)[0]).toBe(
    join(home, '.local', 'bin'),
  );
});

it('makes a connection that broke off again before it asks anybody', async () => {
  breaksOff = 2;
  await installed().install();
  expect(taken).toBe(1);
  await expect(installed().fits()).resolves.toBe(true);
});

it('leaves a fitting one of the owner as it is', async () => {
  writeFileSync(join(system, 'glab'), glabSaying('1.124.0'), { mode: 0o755 });
  const glab = installed();
  await glab.install();
  expect(taken).toBe(0);
  expect(existsSync(join(home, '.local'))).toBe(false);
});

it.each([
  [
    'another file than the published one',
    () => void (served = Buffer.from('something else')),
    'not the file GitLab published',
  ],
  ['no answer', () => void site.close(), 'did not give it'],
  [
    'a computer GitLab makes none for',
    () => void (release = null),
    'makes none',
  ],
])('puts nothing there for %s, and says so', async (_, happens, why) => {
  happens();
  await expect(installed().install()).rejects.toThrow(why);
  expect(existsSync(join(home, '.local', 'bin', 'glab'))).toBe(false);
});
