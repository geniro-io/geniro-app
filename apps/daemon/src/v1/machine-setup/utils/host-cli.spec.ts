import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { hostCliRunner } from './host-cli';

it('lets gh finish renewing a login, however long its own limits allow', async () => {
  const dir = tempDir('host-cli-');
  const [asked, renewed] = [join(dir, 'asked'), join(dir, 'renewed')];
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh\ntrap 'echo cut; exit 1' TERM\ntouch '${asked}'\nuntil [ -e '${renewed}' ]; do sleep 0.05; done\necho a-token\n`,
    { mode: 0o755 },
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const answer = hostCliRunner(
      'gh',
      () => gh,
      new ProcessRegistry(),
    )(['auth', 'token']);
    while (!existsSync(asked)) {
      await nextTurn();
    }
    vi.advanceTimersByTime(6 * 60_000);
    writeFileSync(renewed, '');

    await expect(answer).resolves.toMatchObject({
      code: 0,
      stdout: 'a-token\n',
    });
  } finally {
    vi.useRealTimers();
  }
});

it('leaves no process of gh behind once it has given the sign-in', async () => {
  const dir = tempDir('host-cli-');
  const pid = join(dir, 'pid');
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh\necho $$ > '${pid}'\nsleep 300 >/dev/null 2>&1 &\necho a-token\n`,
    { mode: 0o755 },
  );

  const said = await hostCliRunner(
    'gh',
    () => gh,
    new ProcessRegistry(),
  )(['auth', 'token']);

  expect(said).toMatchObject({ code: 0, stdout: 'a-token\n' });
  const group = -Number(readFileSync(pid, 'utf8'));
  await vi.waitFor(() => expect(() => process.kill(group, 0)).toThrow('ESRCH'));
});

it.runIf(process.platform === 'darwin')(
  'keeps what it runs away from the Keychain when it is told to, and only then',
  async () => {
    const dir = tempDir('host-cli-');
    const gh = join(dir, 'gh');
    writeFileSync(
      gh,
      '#!/bin/sh\n/usr/bin/security help >/dev/null 2>&1\necho "security ended with $?"\n',
      { mode: 0o755 },
    );
    const run = hostCliRunner('gh', () => gh, new ProcessRegistry());

    const free = await run([]);
    const kept = await run([], undefined, { withoutKeychain: true });

    expect(free.stdout).toBe('security ended with 0\n');
    expect(kept.stdout).toBe('security ended with 126\n');
  },
);

it('gives a person the time their sign-in takes, past the limit of a command', async () => {
  const dir = tempDir('host-cli-');
  const [asked, typed] = [join(dir, 'asked'), join(dir, 'typed')];
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh\ntrap 'echo cut; exit 1' TERM\ntouch '${asked}'\nuntil [ -e '${typed}' ]; do sleep 0.05; done\necho signed in\n`,
    { mode: 0o755 },
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const answer = hostCliRunner('gh', () => gh, new ProcessRegistry())(
      ['auth', 'login'],
      undefined,
      { timeoutMs: 25 * 60_000 },
    );
    while (!existsSync(asked)) {
      await nextTurn();
    }
    vi.advanceTimersByTime(11 * 60_000);
    writeFileSync(typed, '');

    await expect(answer).resolves.toMatchObject({
      code: 0,
      stdout: 'signed in\n',
    });
  } finally {
    vi.useRealTimers();
  }
});
