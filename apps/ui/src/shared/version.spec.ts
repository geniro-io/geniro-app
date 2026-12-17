import { describe, expect, it } from 'vitest';

import {
  compareVersions,
  isNewerVersion,
  isPrerelease,
  normalizeVersion,
  parseVersion,
} from './version';

describe('isNewerVersion', () => {
  it('compares numerically, not lexically (1.10.0 > 1.9.0)', () => {
    expect(isNewerVersion('1.10.0', '1.9.0')).toBe(true);
    expect(isNewerVersion('1.9.0', '1.10.0')).toBe(false);
  });

  it('never offers a downgrade or a re-install of the running version', () => {
    expect(isNewerVersion('0.9.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
  });

  it('refuses to update when either version is unparseable', () => {
    expect(isNewerVersion('not-a-version', '1.0.0')).toBe(false);
    expect(isNewerVersion('2.0.0', 'nightly')).toBe(false);
  });

  it('tolerates the tag feed’s leading v', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(isNewerVersion('v1.2.3', '1.2.2')).toBe(true);
  });
});

describe('compareVersions', () => {
  it('sorts versions newest last by each numeric component', () => {
    const sorted = ['1.10.0', '1.9.3', '2.0.0', '1.9.10', '1.0.0'].sort(
      compareVersions,
    );
    expect(sorted).toEqual(['1.0.0', '1.9.3', '1.9.10', '1.10.0', '2.0.0']);
  });

  it('reads an unparseable side as equal rather than ordering it', () => {
    expect(compareVersions('nightly', '1.0.0')).toBe(0);
  });

  it('orders a beta after the release before it and before its own release', () => {
    const sorted = [
      '1.449.0',
      '1.449.0-beta.10',
      '1.448.6',
      '1.449.0-beta.2',
    ].sort(compareVersions);
    expect(sorted).toEqual([
      '1.448.6',
      '1.449.0-beta.2',
      '1.449.0-beta.10',
      '1.449.0',
    ]);
  });

  it('compares numeric identifiers numerically and a shorter pre-release first', () => {
    expect(compareVersions('1.0.0-beta.9', '1.0.0-beta.10')).toBeLessThan(0);
    expect(compareVersions('1.0.0-beta', '1.0.0-beta.1')).toBeLessThan(0);
    expect(compareVersions('1.0.0-1', '1.0.0-beta')).toBeLessThan(0);
    expect(compareVersions('v1.0.0-beta.3', '1.0.0-beta.3')).toBe(0);
  });
});

describe('pre-release versions', () => {
  it('offers the release over its own beta and a beta over the release before it', () => {
    expect(isNewerVersion('1.449.0', '1.449.0-beta.2')).toBe(true);
    expect(isNewerVersion('1.449.0-beta.2', '1.449.0')).toBe(false);
    expect(isNewerVersion('1.449.0-beta.2', '1.448.6')).toBe(true);
  });

  it('normalizes a tag keeping its pre-release', () => {
    expect(normalizeVersion('v1.449.0-beta.2')).toBe('1.449.0-beta.2');
    expect(normalizeVersion('v1.449.0')).toBe('1.449.0');
    expect(normalizeVersion('nightly')).toBeNull();
  });

  it('tells a pre-release from a release', () => {
    expect(isPrerelease('1.449.0-beta.2')).toBe(true);
    expect(isPrerelease('1.449.0')).toBe(false);
    expect(isPrerelease('nightly')).toBe(false);
  });
});
