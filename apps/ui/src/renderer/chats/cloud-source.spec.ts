import { describe, expect, it } from 'vitest';

import type { CloudSourceReading } from '../../shared/contracts';
import { CODEX_CLOUD, CURSOR_CLOUD } from '../__fixtures__/cloud-places';
import { cloudSourceWords } from './cloud-source';

const PUSHED: CloudSourceReading = {
  repositoryUrl: 'https://github.com/acme/shop',
  ref: 'feat/cart',
  pushed: true,
  dirtyFiles: 0,
  unpushedCommits: 0,
};

describe('cloudSourceWords', () => {
  it('says nothing of a pushed branch with nothing left behind', () => {
    expect(cloudSourceWords(PUSHED, CURSOR_CLOUD)).toEqual({
      refusal: null,
      push: null,
      stays: null,
    });
  });

  it('refuses a folder with no repository at “origin”, with nothing to push', () => {
    const words = cloudSourceWords(
      { ...PUSHED, repositoryUrl: null, ref: null, pushed: false },
      CODEX_CLOUD,
    );

    expect(words.refusal).not.toBeNull();
    expect(words.push).toBeNull();
  });

  it('offers to push the branch a cloud starts from while it is not at “origin”', () => {
    const words = cloudSourceWords({ ...PUSHED, pushed: false }, CURSOR_CLOUD);

    expect(words.refusal).toContain('feat/cart');
    expect(words.push).toBe('feat/cart');
  });

  it('lets a cloud that takes no branch start from an unpushed one, and says so', () => {
    const words = cloudSourceWords({ ...PUSHED, pushed: false }, CODEX_CLOUD);

    expect(words.refusal).toBeNull();
    expect(words.stays).toContain('not this branch');
  });

  it('counts the work the cloud will not see', () => {
    const words = cloudSourceWords(
      { ...PUSHED, dirtyFiles: 3, unpushedCommits: 1 },
      CURSOR_CLOUD,
    );

    expect(words.refusal).toBeNull();
    expect(words.stays).toBe(
      '3 uncommitted files and 1 unpushed commit stay on this Mac',
    );
  });
});
