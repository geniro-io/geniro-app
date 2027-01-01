import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ghRunner } from './github-login';

it('lets gh finish renewing a login, however long its own limits allow', async () => {
  const dir = tempDir('github-login-');
  const [asked, renewed] = [join(dir, 'asked'), join(dir, 'renewed')];
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh\ntrap 'echo cut; exit 1' TERM\ntouch '${asked}'\nuntil [ -e '${renewed}' ]; do sleep 0.05; done\necho a-token\n`,
    { mode: 0o755 },
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const answer = ghRunner(gh, new ProcessRegistry())(['auth', 'token']);
    while (!existsSync(asked)) {
      await nextTurn();
    }
    vi.advanceTimersByTime(6 * 60_000);
    writeFileSync(renewed, '');

    await expect(answer).resolves.toMatchObject({
      code: 0,
      stdout: 'a-token\n',
      timedOut: false,
    });
  } finally {
    vi.useRealTimers();
  }
});

it('leaves no process of gh behind once it has given the sign-in', async () => {
  const dir = tempDir('github-login-');
  const pid = join(dir, 'pid');
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh\necho $$ > '${pid}'\nsleep 300 >/dev/null 2>&1 &\necho a-token\n`,
    { mode: 0o755 },
  );

  const said = await ghRunner(gh, new ProcessRegistry())(['auth', 'token']);

  expect(said).toMatchObject({ code: 0, stdout: 'a-token\n' });
  const group = -Number(readFileSync(pid, 'utf8'));
  await vi.waitFor(() => expect(() => process.kill(group, 0)).toThrow('ESRCH'));
});
