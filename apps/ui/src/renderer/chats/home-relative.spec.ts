import { describe, expect, it } from 'vitest';

import { shortenPath } from './directory-select';
import { homeRelative } from './home-relative';

describe('homeRelative', () => {
  it('writes a path under the home folder with a leading ~', () => {
    expect(homeRelative('/Users/me')('/Users/me/code/atlas-web')).toBe(
      '~/code/atlas-web',
    );
  });

  it('does not take a sibling that only shares the name for a folder under home', () => {
    expect(homeRelative('/Users/me')('/Users/meow/code')).toBe(
      shortenPath('/Users/meow/code'),
    );
  });
});
