import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { denyReadsProfile } from './deny-reads.utils';

describe('denyReadsProfile', () => {
  it('names a file kept elsewhere by a link where it really is', () => {
    const home = join(tmpdir(), 'деня "home"');
    mkdirSync(home);
    writeFileSync(join(tmpdir(), 'dotfiles.md'), 'mine');
    symlinkSync(join(tmpdir(), 'dotfiles.md'), join(home, 'AGENTS.md'));
    const real = realpathSync(tmpdir());

    const profile = denyReadsProfile([join(home, 'AGENTS.md')]);

    expect(profile).toMatch(
      /^\(version 1\)\(allow default\)\(deny file-read\* /,
    );
    expect(profile).toContain(
      `(literal ${JSON.stringify(join(real, 'деня "home"', 'AGENTS.md'))})`,
    );
    expect(profile).toContain(
      `(literal ${JSON.stringify(join(real, 'dotfiles.md'))})`,
    );
  });
});
