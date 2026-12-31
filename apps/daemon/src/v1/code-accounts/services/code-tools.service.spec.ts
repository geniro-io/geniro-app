import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { runManagedCommand } from '../../agents/utils/managed-command';
import { CodeToolsService } from './code-tools.service';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('leaves no process of gh behind once it has said whether it holds a login', async () => {
  const dir = tempDir('code-tools-');
  const pid = join(dir, 'pid');
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh\necho $$ > '${pid}'\nsleep 300 >/dev/null 2>&1 &\necho "$*"\n`,
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
  const processes = new ProcessRegistry();
  const tools = new CodeToolsService((options) =>
    runManagedCommand({ ...options, processes }),
  );

  const said = await tools.readLogin(['auth', 'token']);

  expect(said).toMatchObject({
    code: 0,
    stdout: 'auth token --no-refresh\n',
  });
  const group = -Number(readFileSync(pid, 'utf8'));
  await vi.waitFor(() => expect(() => process.kill(group, 0)).toThrow('ESRCH'));
});
