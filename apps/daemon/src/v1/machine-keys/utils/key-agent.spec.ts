import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { ProcessRegistry } from '../../agents/services/process-registry';
import { keyAgents } from './key-agent';

it('holds one key in an agent of its own that ends with the connection', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-agent-key-'));
  const file = join(dir, 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', file]);
  const start = keyAgents(new ProcessRegistry());

  const held = await start(readFileSync(file, 'utf8'));
  const [, mine] = readFileSync(`${file}.pub`, 'utf8').split(' ');
  expect(
    execFileSync('ssh-add', ['-L'], {
      encoding: 'utf8',
      env: { ...process.env, SSH_AUTH_SOCK: held!.socket },
    }).split(' ')[1],
  ).toBe(mine);
  expect(statSync(dirname(held!.socket)).mode & 0o777).toBe(0o700);

  held!.end();
  await vi.waitFor(() => expect(existsSync(held!.socket)).toBe(false));
  await expect(start('not a key')).resolves.toBeNull();
  rmSync(dir, { recursive: true, force: true });
});
