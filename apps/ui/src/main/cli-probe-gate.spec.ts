import { describe, expect, it } from 'vitest';

import { CLI_PROBE_CONCURRENCY, execProbe } from './cli-probe-gate';

const IGNORES_SIGTERM =
  "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);";

describe('execProbe', () => {
  it('kills a probe that ignores SIGTERM at its deadline, so the slot is free for the next one', async () => {
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const hung = Array.from({ length: CLI_PROBE_CONCURRENCY }, () =>
      execProbe(process.execPath, ['-e', IGNORES_SIGTERM], env, 300),
    );
    const next = execProbe(
      process.execPath,
      ['-e', "process.stdout.write('ok')"],
      env,
      5000,
    );

    const settled = await Promise.allSettled(hung);

    expect(settled.map((one) => one.status)).toEqual(
      hung.map(() => 'rejected'),
    );
    expect(
      settled.map((one) =>
        one.status === 'rejected'
          ? (one.reason as { signal?: string }).signal
          : null,
      ),
    ).toEqual(hung.map(() => 'SIGKILL'));
    expect((await next).stdout).toBe('ok');
  });
});
