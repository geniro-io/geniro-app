import { describe, expect, it } from 'vitest';

import { startThreadInstructions } from './start-thread.instructions';

describe('startThreadInstructions', () => {
  it('tells the manager to start a thread for every piece of work, however small', () => {
    expect(startThreadInstructions()).toContain(
      'Use it for every piece of work the user brings that no thread on your roster already holds',
    );
  });
});
