import { describe, expect, it } from 'vitest';

import {
  AGENT_FLAG_INSTRUCTION_CATEGORIES,
  AgentFlagInstructionSourceSchema,
  AUTO_FLAG_REFUSAL_STREAK,
} from '../chat.types';
import { flagsFirstSection } from './flags-first';

describe('flagsFirstSection', () => {
  it('tells the analysis how to tell geniro’s own flags from an agent’s', () => {
    const text = flagsFirstSection('period');

    expect(text).toContain(
      'A flag marked `automatic` was raised by geniro itself',
    );
    expect(text).toContain(
      `one refused ${AUTO_FLAG_REFUSAL_STREAK} times running in a conversation`,
    );
  });

  it('never lets the category alone send an analysis to the user’s own instruction file', () => {
    const text = flagsFirstSection('thread');

    expect(AGENT_FLAG_INSTRUCTION_CATEGORIES).toContain('user_instructions');
    expect(text).toContain(
      "the category `user_instructions` alone does not prove the cause is in the user's own instruction file",
    );
    for (const source of AgentFlagInstructionSourceSchema.options) {
      expect(text).toContain(`\`${source}\``);
    }
  });

  it('says the source and its reference are the raising agent’s own claim, never checked', () => {
    const text = flagsFirstSection('period');

    expect(text).toContain('`sourceClaim`');
    expect(text).toContain("the agent's own claim, never checked by geniro");
    expect(text).toContain('look the place up before relying on it');
  });
});
