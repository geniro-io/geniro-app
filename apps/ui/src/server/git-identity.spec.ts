import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adoptGitIdentity, gitIdentityMissing } from './git-identity';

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

describe('adoptGitIdentity', () => {
  const ADA = { name: 'Ada', email: 'ada@example.com' };

  it('names the owner where git has nobody, and never over what is set there', async () => {
    const bare = machine(null);
    await expect(adoptGitIdentity(ADA, bare)).resolves.toBe(true);
    await expect(gitIdentityMissing(bare)).resolves.toBe(false);

    const own = '[user]\n\tname = Bob\n\temail = bob@example.com\n';
    const named = machine(own);
    await expect(adoptGitIdentity(ADA, named)).resolves.toBe(true);
    expect(readFileSync(join(named.HOME!, '.gitconfig'), 'utf8')).toBe(own);

    const half = machine('[user]\n\tname = Bob\n');
    await expect(adoptGitIdentity(ADA, half)).resolves.toBe(true);
    const kept = readFileSync(join(half.HOME!, '.gitconfig'), 'utf8');
    expect(kept).toContain('name = Bob');
    expect(kept).toContain('email = ada@example.com');
  });

  it('says that nobody signs there when the Mac has no name either', async () => {
    await expect(adoptGitIdentity(null, machine(null))).resolves.toBe(false);
  });
});
