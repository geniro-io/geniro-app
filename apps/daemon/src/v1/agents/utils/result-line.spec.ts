import { describe, expect, it } from 'vitest';

import { callResultLine, RESULT_LINE_MAX, resultLine } from './result-line';

describe('the one line a finished agent is shown by', () => {
  it('is the first line that says something, without its Markdown', () => {
    expect(
      resultLine(
        '# Report\n\n---\n\n- **Promo codes** now apply after VAT in [cart.ts](src/cart.ts)\n\nMore.',
      ),
    ).toBe('Promo codes now apply after VAT in cart.ts');
  });

  it('is the heading when nothing follows it, and nothing when no line says anything', () => {
    expect(resultLine('## All done\n')).toBe('All done');
    expect(resultLine('```\n\n---')).toBeNull();
  });

  it('is cut between words', () => {
    const line = resultLine('word '.repeat(100))!;

    expect(line.length).toBeLessThanOrEqual(RESULT_LINE_MAX);
    expect(line.endsWith('word…')).toBe(true);
  });

  it('says why a call failed without its code, and nothing of a stopped one', () => {
    expect(
      callResultLine(
        { error: 'CALLEE_FAILED[crashed]: codex exited with code 1' },
        'failed',
      ),
    ).toBe('codex exited with code 1');
    expect(callResultLine({ result: 'Half' }, 'cancelled')).toBeNull();
  });
});
