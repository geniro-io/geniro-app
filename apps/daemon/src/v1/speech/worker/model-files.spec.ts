import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { modelFiles } from './transcriber';

async function folderOf(...names: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'speech-model-'));
  for (const name of names) {
    await writeFile(join(dir, name), '');
  }
  return dir;
}

it('finds the files of a model this build does not pin', async () => {
  const dir = await folderOf(
    'ready.json',
    'parrot-Q8.gguf',
    'some-vad-v9.gguf',
  );
  expect(await modelFiles(dir)).toEqual({
    vad: join(dir, 'some-vad-v9.gguf'),
    model: join(dir, 'parrot-Q8.gguf'),
  });
});

it('refuses a folder it cannot tell apart', async () => {
  await expect(modelFiles(await folderOf('a.gguf', 'b.gguf'))).rejects.toThrow(
    'one detector and one recogniser',
  );
});
