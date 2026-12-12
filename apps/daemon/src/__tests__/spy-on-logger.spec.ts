import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { spyOnLogger } from './spy-on-logger';

describe('spyOnLogger', () => {
  it("records only its own context's lines", () => {
    const lines = spyOnLogger('Mine');

    new Logger('Mine').warn('kept');
    new Logger('Someone else').warn('dropped');

    expect(lines.mock.calls).toEqual([['kept']]);
  });

  it('keeps every recorder of a level when a test has two', () => {
    const first = spyOnLogger('First');
    const second = spyOnLogger('Second');

    new Logger('First').warn('a');
    new Logger('Second').warn('b');

    expect(first.mock.calls).toEqual([['a']]);
    expect(second.mock.calls).toEqual([['b']]);
  });

  it('gives the prototype back once its test ends', () => {
    expect(vi.isMockFunction(Logger.prototype.warn)).toBe(false);
  });
});
