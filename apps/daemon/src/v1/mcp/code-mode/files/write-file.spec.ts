import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { textOf, writeWhole } from './write-file';

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'write-file-'));
  made.push(dir);
  return dir;
}

describe('textOf', () => {
  it('reads UTF-8 text as it is', () => {
    expect(textOf(Buffer.from('café\n', 'utf8'), 'a.txt')).toBe('café\n');
  });

  it('refuses bytes holding a NUL, and bytes that are not UTF-8', () => {
    for (const bytes of [
      Buffer.from([0x61, 0x00, 0x62]),
      Buffer.from([0x63, 0x61, 0x66, 0xe9]),
    ]) {
      expect(() => textOf(bytes, 'a.bin')).toThrow(
        'a.bin is not a UTF-8 text file',
      );
    }
  });
});

describe('writeWhole', () => {
  it('writes a new file and keeps the mode it is given', async () => {
    const dir = await folder();
    const path = join(dir, 'a.txt');

    await writeWhole(path, 'one', 0o600);

    expect(await readFile(path, 'utf8')).toBe('one');
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(dir)).toEqual(['a.txt']);
  });

  it('leaves no file of its own behind when the last step fails', async () => {
    const dir = await folder();
    await mkdir(join(dir, 'target'));

    await expect(writeWhole(join(dir, 'target'), 'x', null)).rejects.toThrow();

    expect(await readdir(dir)).toEqual(['target']);
  });
});
