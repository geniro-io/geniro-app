import { describe, expect, it } from 'vitest';

import type { CalleeTurnOutcome } from '../../teams/teams.types';
import {
  calleeFailedEnvelopeError,
  withResetWakeHint,
} from '../../teams/utils/callee-failure';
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

  it('passes over a table for the words under it, and is its first row when there is nothing else', () => {
    const table = '| File | Change |\n| --- | :---: |\n| `a.ts` | **new** |';

    expect(resultLine(`${table}\n\nBoth files are in.`)).toBe(
      'Both files are in.',
    );
    expect(resultLine(table)).toBe('a.ts · new');
    expect(resultLine(`## Changed files\n\n${table}`)).toBe('Changed files');
  });

  it('is cut between words', () => {
    const line = resultLine('word '.repeat(100))!;

    expect(line.length).toBeLessThanOrEqual(RESULT_LINE_MAX);
    expect(line.endsWith('word…')).toBe(true);
  });

  const failed = (fields: Partial<CalleeTurnOutcome>): CalleeTurnOutcome => ({
    status: 'failed',
    finalText: null,
    error: null,
    failureClass: 'crashed',
    resetsAt: null,
    sessionId: 's-1',
    ...fields,
  });

  it.each([
    [
      'CALLEE_FAILED[crashed]: No network',
      calleeFailedEnvelopeError(failed({ error: 'No network' }), 'call-1'),
    ],
    [
      'CALLEE_FAILED[rate_limited]: Usage limit reached — resets Sun 16:00',
      withResetWakeHint(
        calleeFailedEnvelopeError(
          failed({
            error: 'Usage limit reached',
            failureClass: 'rate_limited',
            resetsAt: 'Sun 16:00',
          }),
          'call-1',
        ),
      ),
    ],
    [
      'CALLEE_BLOCKED[workspace_trust_required]: the callee\'s CLI did not start, because the user has not trusted the folder "/shop".',
      calleeFailedEnvelopeError(
        failed({
          untrustedFolder: {
            path: '/shop',
            press: 'Trust',
            consequence: 'It may run what is there',
          },
        }),
        'call-1',
      ),
    ],
    [
      'CALLEE_ENDED_ASKING: the callee ended its turn with its question to you unanswered: "Which one?".',
      calleeFailedEnvelopeError(
        failed({ unansweredQuestion: 'Which one?' }),
        'call-1',
      ),
    ],
  ])(
    'tells the user why it failed, never what its caller is told to do: %s',
    (line, error) => {
      expect(callResultLine({ status: 'error', error }, 'failed')).toBe(line);
    },
  );

  it('says why a call failed with its code, which the client words, and nothing of a stopped one', () => {
    expect(
      callResultLine(
        { error: 'CALLEE_FAILED[crashed]: codex exited with code 1' },
        'failed',
      ),
    ).toBe('CALLEE_FAILED[crashed]: codex exited with code 1');
    expect(callResultLine({ result: 'Half' }, 'cancelled')).toBeNull();
  });
});
