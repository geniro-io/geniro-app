import { fork } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, inject, it } from 'vitest';

it('the compiled speech worker loads its native library', async () => {
  const modelDir = await mkdtemp(join(tmpdir(), 'not-a-model-'));
  await writeFile(join(modelDir, 'vad.gguf'), 'not a model');
  await writeFile(join(modelDir, 'words.gguf'), 'not a model');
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
      child.send({ id: 1, op: 'load', modelDir });
    });

    expect(answer).toMatchObject({
      id: 1,
      ok: false,
      error: expect.stringContaining('gguf load error'),
    });
  } finally {
    child.kill();
  }
});
