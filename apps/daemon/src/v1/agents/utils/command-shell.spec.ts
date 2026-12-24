import { describe, expect, it } from 'vitest';

import { pickCommandShell } from './command-shell';

describe('pickCommandShell', () => {
  it('takes zsh where the Mac has it', () => {
    expect(pickCommandShell(() => true)).toBe('/bin/zsh');
  });

  it('falls back to /bin/sh where there is no zsh', () => {
    expect(pickCommandShell((path) => path !== '/bin/zsh')).toBe('/bin/sh');
  });
});
