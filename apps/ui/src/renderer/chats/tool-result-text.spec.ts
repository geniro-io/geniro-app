import { describe, expect, it } from 'vitest';

import { failureLine, refusalReason } from './tool-result-text';

const MISSING_SUMMARY =
  'INVALID_ARGS: [\n  {\n    "expected": "string",\n    "code": "invalid_type",\n    "path": [\n      "summary"\n    ],\n    "message": "Invalid input: expected string, received undefined"\n  }\n]';

describe('refusalReason', () => {
  it('reads a validation refusal as the argument and what is wrong with it, not the bracket its list opens with', () => {
    expect(refusalReason(MISSING_SUMMARY)).toBe(
      'summary: Invalid input: expected string, received undefined',
    );
  });

  it('joins several problems with a semicolon, a numbered path step and an empty path included', () => {
    const text = `INVALID_ARGS: ${JSON.stringify(
      [
        { code: 'invalid_type', path: ['summary'], message: 'Required' },
        { code: 'too_small', path: ['items', 2, 'text'], message: 'Too short' },
        { code: 'custom', path: [], message: 'Nothing to record' },
      ],
      null,
      2,
    )}`;
    expect(refusalReason(text)).toBe(
      'summary: Required; items.2.text: Too short; Nothing to record',
    );
  });

  it('reads a list it cannot parse as one collapsed line instead of its first character', () => {
    expect(refusalReason('INVALID_ARGS: [\n  not json\n  at all')).toBe(
      '[ not json at all',
    );
    expect(refusalReason('INVALID_ARGS: {\n  "code":\n}')).toBe('{ "code": }');
  });

  it('keeps the first line of any other refusal', () => {
    expect(
      refusalReason(
        'DUPLICATE_FLAG: this thread already has a flag with the same summary.',
      ),
    ).toBe('this thread already has a flag with the same summary.');
    expect(
      refusalReason('TOO_LONG: summary is over 300 characters\nsecond line'),
    ).toBe('summary is over 300 characters');
    expect(refusalReason('  a bare line  \nnext')).toBe('a bare line');
    expect(refusalReason('')).toBe('');
  });
});

describe('failureLine', () => {
  const GOALS_REFUSAL =
    'INVALID_ARGS: [\n  {\n    "code": "unrecognized_keys",\n    "keys": [\n      "title"\n    ],\n    "path": [],\n    "message": "Unrecognized key: \\"title\\""\n  }\n]';

  it('reads a refusal that only opens a list as what the list says', () => {
    expect(failureLine(GOALS_REFUSAL)).toBe('Unrecognized key: "title"');
  });

  it('keeps the first line of any other failure as it is, code included', () => {
    expect(failureLine("INVALID_ARGS: unknown argument 'x'\nmore")).toBe(
      "INVALID_ARGS: unknown argument 'x'",
    );
    expect(failureLine('  the user denied it  \nsecond')).toBe(
      'the user denied it',
    );
  });

  it('has no line for no text', () => {
    expect(failureLine(null)).toBeNull();
    expect(failureLine('  \n')).toBeNull();
  });
});
