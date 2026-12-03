import { describe, expect, it } from 'vitest';

import { parseGrokVersion } from './grok-version.utils';

describe('parseGrokVersion', () => {
  it('reads the semver off grok --version (recorded shape)', () => {
    expect(
      parseGrokVersion('grok 2.0.9 (a1b2c3d, public 2.0.9) [unified]'),
    ).toBe('2.0.9');
  });

  it('keeps a prerelease tag (documented shape)', () => {
    expect(
      parseGrokVersion('grok 2.1.0-beta.3 (abc, public 2.1.0) [unified]'),
    ).toBe('2.1.0-beta.3');
  });

  it('answers null for another program’s line or none (documented shape)', () => {
    expect(parseGrokVersion('cursor-agent 2026.09.10')).toBeNull();
    expect(parseGrokVersion(null)).toBeNull();
  });
});
