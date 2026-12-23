import { fork } from 'node:child_process';
import { join } from 'node:path';

import { expect, inject, it } from 'vitest';

it('the compiled speech worker loads its native library', async () => {
  const child = fork(
    join(
      inject('compiledDaemonDir'),
      'dist',
      'v1',
      'speech',
      'worker',
      'speech-worker.js',
    ),
    [],
    { serialization: 'advanced', execArgv: [] },
  );
  try {
    const answer = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('exit', (code) =>
        reject(new Error(`the worker exited with code ${String(code)}`)),
      );
      child.send({ id: 1, op: 'load', modelDir: '/no-such-model' });
    });

    expect(answer).toMatchObject({
      id: 1,
      ok: false,
      error: expect.stringContaining('file not found'),
    });
  } finally {
    child.kill();
  }
});
