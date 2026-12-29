import { describe, expect, it } from 'vitest';

import { noticesOf } from './project-card';

describe('noticesOf', () => {
  it('never says cards start from done, for a project saved with that intake', () => {
    const [notice] = noticesOf(
      {
        autopilotEnabled: true,
        autopilotIntakeStatus: 'done',
        autopilotMaxConcurrent: 1,
      },
      new Set(['autopilotEnabled']),
    );

    expect(notice).toContain('starts nothing');
  });
});
