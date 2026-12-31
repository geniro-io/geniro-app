import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ghRunner } from './github-login';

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
