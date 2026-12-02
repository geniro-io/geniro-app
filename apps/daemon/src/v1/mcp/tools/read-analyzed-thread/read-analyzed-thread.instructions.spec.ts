import { describe, expect, it } from 'vitest';

import { readAnalyzedThreadInstructions } from './read-analyzed-thread.instructions';

describe('readAnalyzedThreadInstructions', () => {
  it('says view="pr" reads pull requests as GitHub or GitLab saw them', () => {
    expect(readAnalyzedThreadInstructions()).toContain(
      'as GitHub or GitLab saw them',
    );
  });
});
