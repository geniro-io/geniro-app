import { describe, expect, it } from 'vitest';

import { callTitle, startedCallTitle } from './call-title';

describe('startedCallTitle', () => {
  it('reads the served title as it is', () => {
    expect(
      startedCallTitle({
        title: 'Независимая проверка PR #1055 …',
        message: 'Независимая проверка PR #1055 (draft).',
      }),
    ).toBe('Независимая проверка PR #1055 …');
  });

  it('is null for a call served with no title, or the empty one a live row carries', () => {
    expect(
      startedCallTitle({ title: null, message: 'Language: Russian' }),
    ).toBeNull();
    expect(
      startedCallTitle({ title: '', message: 'Language: Russian' }),
    ).toBeNull();
    expect(startedCallTitle({ message: 'Fix it' })).toBeNull();
  });
});

describe('callTitle', () => {
  it('words a broker call id', () => {
    expect(callTitle('call-10')).toBe('Call 10');
    expect(callTitle('x')).toBe('x');
  });
});
