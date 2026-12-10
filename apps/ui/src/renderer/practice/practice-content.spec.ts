import { describe, expect, it } from 'vitest';

import { PROJECT_MEANING } from '../projects/project-meaning';
import { PRACTICE_STEPS } from './practice-content';

describe('PRACTICE_STEPS', () => {
  it('says what a project is in the project step', () => {
    const step = PRACTICE_STEPS.find((content) => content.id === 'project');

    expect(step).toBeDefined();
    expect(step?.sentence).toContain(PROJECT_MEANING);
  });
});
