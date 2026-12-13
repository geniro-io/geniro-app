import { tmpdir } from 'node:os';
import { basename } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('the temp directory a suite runs in', () => {
  it('is the run’s own, so what a spec leaves in it goes with the run', () => {
    expect(basename(tmpdir())).toMatch(/^geniro-test-/);
  });
});
