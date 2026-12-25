import { describe, expect, it } from 'vitest';

import { projectInstructionsText } from './project-instructions';

describe('projectInstructionsText', () => {
  it('is null when both description and instructions are blank', () => {
    expect(
      projectInstructionsText({
        name: 'Billing',
        description: null,
        instructions: null,
      }),
    ).toBeNull();
    expect(
      projectInstructionsText({
        name: 'Billing',
        description: '  ',
        instructions: '\n',
      }),
    ).toBeNull();
  });

  it('drops control characters from a name saved before names refused them', () => {
    expect(
      projectInstructionsText({
        name: `Bil${String.fromCharCode(0)}ling`,
        description: 'The invoicing service.',
        instructions: null,
      }),
    ).toBe('Project: Billing\n\nThe invoicing service.');
  });

  it('omits the paragraph of whichever field is blank', () => {
    expect(
      projectInstructionsText({
        name: 'Billing',
        description: 'The invoicing service.',
        instructions: null,
      }),
    ).toBe('Project: Billing\n\nThe invoicing service.');
    expect(
      projectInstructionsText({
        name: 'Billing',
        description: ' ',
        instructions: 'Use pnpm.',
      }),
    ).toBe('Project: Billing\n\nUse pnpm.');
  });
});
