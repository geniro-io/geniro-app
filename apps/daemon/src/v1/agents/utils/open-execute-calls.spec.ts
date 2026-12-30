import { describe, expect, it, vi } from 'vitest';

import { OpenExecuteCalls } from './open-execute-calls';

describe('OpenExecuteCalls', () => {
  it('ties each of several parallel scripts to the call that sent its own code', () => {
    const calls = new OpenExecuteCalls();
    calls.open('run', 'toolu_a', { code: 'return geniro.get_task({key:"A"})' });
    calls.open('run', 'toolu_b', { code: 'return geniro.get_task({key:"B"})' });
    calls.open('run', 'toolu_c', { code: 'return geniro.describe("x")' });

    expect(calls.claim('run', 'return geniro.describe("x")')).toBe('toolu_c');
    expect(calls.claim('run', 'return geniro.get_task({key:"B"})')).toBe(
      'toolu_b',
    );
    expect(calls.claim('run', 'return geniro.get_task({key:"A"})')).toBe(
      'toolu_a',
    );
  });

  it('gives two scripts with the same code one call each, oldest first', () => {
    const calls = new OpenExecuteCalls();
    calls.open('run', 'first', { code: 'same' });
    calls.open('run', 'second', { code: 'same' });

    expect(calls.claim('run', 'same')).toBe('first');
    expect(calls.claim('run', 'same')).toBe('second');
    expect(calls.claim('run', 'same')).toBeNull();
  });

  it('files under no call rather than another script’s when the code matches none', () => {
    const calls = new OpenExecuteCalls();
    calls.open('run', 'toolu_a', { code: 'one' });
    calls.open('run', 'toolu_b', { code: 'two' });

    expect(calls.claim('run', 'three')).toBeNull();
  });

  it('takes the one open call whose code its CLI did not send', () => {
    const calls = new OpenExecuteCalls();
    calls.open('run', 'toolu_a', {});

    expect(calls.claim('run', 'anything')).toBe('toolu_a');
  });

  it('gives scripts that ran before their calls were announced each its own call as it opens', async () => {
    const calls = new OpenExecuteCalls();
    const alpha = calls.claimWithin('run', 'alpha', 60_000);
    const bravo = calls.claimWithin('run', 'bravo', 60_000);

    calls.open('other', 'elsewhere', { code: 'alpha' });
    calls.open('run', 'second', { code: 'bravo' });
    calls.open('run', 'first', { code: 'alpha' });

    expect(await Promise.all([alpha, bravo])).toEqual(['first', 'second']);
    expect(calls.claim('run', 'alpha')).toBeNull();
  });

  it('waits no longer than it was told, and not at all for a caller that is gone', async () => {
    vi.useFakeTimers();
    try {
      const calls = new OpenExecuteCalls();
      const late = calls.claimWithin('run', 'code', 500);
      vi.advanceTimersByTime(500);
      expect(await late).toBeNull();
      calls.open('run', 'toolu_a', { code: 'code' });
      expect(calls.claim('run', 'code')).toBe('toolu_a');

      const gone = calls.claimWithin('run', 'code', 500);
      calls.forget((key) => key === 'run');
      expect(await gone).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets a call once its result arrived, and every call of a key it is told to', () => {
    const calls = new OpenExecuteCalls();
    calls.open('run::a', 'one', { code: 'x' });
    calls.open('run::b', 'two', { code: 'x' });
    calls.close('run::a', 'one');
    expect(calls.claim('run::a', 'x')).toBeNull();

    calls.forget((key) => key.startsWith('run::'));
    expect(calls.claim('run::b', 'x')).toBeNull();
  });
});
