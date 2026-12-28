import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveFolder } from './resolve-folder';

describe('resolveFolder', () => {
  it('answers the folder a typed path names, and says why one cannot be used', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-folder-'));
    writeFileSync(join(dir, 'file.txt'), '');

    await expect(resolveFolder(`${dir}/`)).resolves.toBe(dir);
    await expect(resolveFolder('~')).resolves.toBe(homedir());
    await expect(resolveFolder('projects/app')).rejects.toThrow('whole path');
    await expect(resolveFolder(join(dir, 'nope'))).rejects.toThrow('no folder');
    await expect(resolveFolder(join(dir, 'file.txt'))).rejects.toThrow(
      'a file',
    );
  });
});
