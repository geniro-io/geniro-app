import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { gitIdentityMissing } from './git-identity';

function machine(gitconfig: string | null): NodeJS.ProcessEnv {
  const home = mkdtempSync(join(tmpdir(), 'git-identity-'));
  if (gitconfig !== null) {
    writeFileSync(join(home, '.gitconfig'), gitconfig);
  }
  return { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
}

describe('gitIdentityMissing', () => {
  it('is said only while git has no name and email of the user’s to commit with', async () => {
    await expect(gitIdentityMissing(machine(null))).resolves.toBe(true);
    await expect(
      gitIdentityMissing(machine('[user]\n\tname = Ada\n')),
    ).resolves.toBe(true);
    await expect(
      gitIdentityMissing(
        machine('[user]\n\tname = Ada\n\temail = ada@example.com\n'),
      ),
    ).resolves.toBe(false);
  });

  it('claims nothing where git cannot be asked', async () => {
    await expect(
      gitIdentityMissing({ ...machine(null), PATH: '/nowhere' }),
    ).resolves.toBe(false);
  });
});
