import { describe, expect, it } from 'vitest';

import {
  AgentFlagCategorySchema,
  AgentFlagCostSchema,
} from '../../../agents/chat.types';
import { GENIRO_UI_PREAMBLE } from '../../../agents/utils/agent-instructions';
import { FlagIssueArgsSchema, readFlagIssue } from './flag-issue.reader';

describe('readFlagIssue', () => {
  const base = {
    cost: 'work',
    category: 'geniro_tool',
    summary: 'The monitor never woke me',
    minutesLost: 30,
  };

  it('reads a work flag and an optional detail', () => {
    expect(readFlagIssue({ ...base, detail: ' polled by hand ' })).toEqual({
      cost: 'work',
      category: 'geniro_tool',
      summary: 'The monitor never woke me',
      detail: 'polled by hand',
      minutesLost: 30,
      instructionSource: null,
      sourceRef: null,
    });
  });

  it('reads a disagreement without minutes, and a null the model sent for detail as absent', () => {
    expect(
      readFlagIssue({
        cost: 'disagreement',
        category: 'user_instructions',
        summary: 'User wanted a draft PR',
        detail: null,
      }),
    ).toEqual({
      cost: 'disagreement',
      category: 'user_instructions',
      summary: 'User wanted a draft PR',
      detail: null,
      minutesLost: null,
      instructionSource: 'unknown',
      sourceRef: null,
    });
  });

  describe('the instruction source of a flag about instructions', () => {
    const about = {
      cost: 'disagreement',
      category: 'user_instructions',
      summary: 'The team rule demanded fresh confirmation',
    };

    it('keeps a named source that comes with where it lives, whichever it is', () => {
      for (const source of [
        'user_file',
        'team',
        'project',
        'repo',
        'host',
        'knowledge',
      ]) {
        expect(
          readFlagIssue({
            ...about,
            instructionSource: source,
            sourceRef: ' dev-team ',
          }),
        ).toMatchObject({ instructionSource: source, sourceRef: 'dev-team' });
      }
    });

    it('records unknown, never the user’s file, when the source comes with no reference or none is named', () => {
      for (const given of [
        { instructionSource: 'user_file' },
        { instructionSource: 'team', sourceRef: '   ' },
        { instructionSource: 'unknown' },
        {},
      ]) {
        expect(readFlagIssue({ ...about, ...given })).toMatchObject({
          instructionSource: 'unknown',
          sourceRef: null,
        });
      }
    });

    it('keeps a reference beside an unknown source', () => {
      expect(readFlagIssue({ ...about, sourceRef: 'AGENTS.md' })).toMatchObject(
        { instructionSource: 'unknown', sourceRef: 'AGENTS.md' },
      );
    });

    it('leaves a flag that is not about instructions with no source unless it names one', () => {
      expect(readFlagIssue({ ...base, sourceRef: 'x' })).toMatchObject({
        instructionSource: null,
        sourceRef: null,
      });
      expect(
        readFlagIssue({
          ...base,
          instructionSource: 'repo',
          sourceRef: 'AGENTS.md',
        }),
      ).toMatchObject({ instructionSource: 'repo', sourceRef: 'AGENTS.md' });
    });

    it('refuses a reference that is long, many lines or an unknown source', () => {
      expect(readFlagIssue({ ...about, sourceRef: 'x'.repeat(201) })).toEqual({
        error: expect.stringMatching(/^TOO_LONG: sourceRef/) as string,
      });
      expect(
        readFlagIssue({ ...about, sourceRef: 'rule one\nrule two' }),
      ).toEqual({
        error: expect.stringMatching(
          /^CONTROL_CHARACTERS: sourceRef/,
        ) as string,
      });
      expect(
        'error' in readFlagIssue({ ...about, instructionSource: 'personal' }),
      ).toBe(true);
    });
  });

  it('refuses a work flag that does not say what it cost', () => {
    const { minutesLost: _omitted, ...withoutMinutes } = base;
    expect(readFlagIssue(withoutMinutes)).toEqual({
      error: expect.stringMatching(/^MINUTES_REQUIRED:/) as string,
    });
  });

  it('refuses a summary or detail over its cap rather than cutting it', () => {
    expect(readFlagIssue({ ...base, summary: 'x'.repeat(301) })).toEqual({
      error: 'TOO_LONG: summary is over 300 characters',
    });
    expect(readFlagIssue({ ...base, detail: 'x'.repeat(2001) })).toEqual({
      error: 'TOO_LONG: detail is over 2000 characters',
    });
  });

  it('refuses control characters', () => {
    expect(readFlagIssue({ ...base, summary: 'bad\u0007bell' })).toEqual({
      error: expect.stringMatching(/^CONTROL_CHARACTERS:/) as string,
    });
  });

  it('refuses an unknown category, minutes out of range and a stray field', () => {
    expect('error' in readFlagIssue({ ...base, category: 'ui' })).toBe(true);
    expect('error' in readFlagIssue({ ...base, minutesLost: 601 })).toBe(true);
    expect('error' in readFlagIssue({ ...base, runId: 'other' })).toBe(true);
  });
});

describe('the flag_issue line of the host preamble', () => {
  const requiredKeys = Object.entries(FlagIssueArgsSchema.shape)
    .filter(([, schema]) => !schema.isOptional())
    .map(([key]) => key);

  function flagIssueLine(): string {
    const line = GENIRO_UI_PREAMBLE.split('\n').find((candidate) =>
      candidate.startsWith('- `flag_issue`'),
    );
    if (line === undefined) {
      throw new Error('the preamble has no flag_issue line');
    }
    return line;
  }

  it('names every argument the call requires, and minutesLost', () => {
    const line = flagIssueLine();

    for (const key of [...requiredKeys, 'minutesLost']) {
      expect(line).toContain(key + ':');
    }
  });

  it('names every cost and category the schemas accept', () => {
    const line = flagIssueLine();

    for (const option of [
      ...AgentFlagCostSchema.options,
      ...AgentFlagCategorySchema.options,
    ]) {
      expect(line).toContain('"' + option + '"');
    }
  });
});
