import { describe, expect, it } from 'vitest';

import { noticesOf } from './project-card';

const next = (approval: string | null) => ({
  autopilotEnabled: false,
  autopilotIntakeStatus: 'todo',
  autopilotMaxConcurrent: 1,
  approval,
});

describe('noticesOf', () => {
  it('warns when approval becomes auto', () => {
    expect(noticesOf(next('auto'), new Set(['approval']))).toEqual([
      'Runs without asking: the agent runs every tool without a question.',
    ]);
  });

  it('stays quiet for autoReview, which can still ask', () => {
    expect(noticesOf(next('autoReview'), new Set(['approval']))).toEqual([]);
  });
});
