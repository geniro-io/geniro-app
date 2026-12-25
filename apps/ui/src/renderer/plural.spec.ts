import { describe, expect, it } from 'vitest';

import { plural } from './plural';

describe('plural', () => {
  it('names one thing with the singular and every other count with the plural', () => {
    expect(plural(1, 'run', 'runs')).toBe('1 run');
    expect(plural(0, 'run', 'runs')).toBe('0 runs');
    expect(plural(2, 'run', 'runs')).toBe('2 runs');
  });

  it('adds an s to the noun when no plural form is given', () => {
    expect(plural(1, 'line')).toBe('1 line');
    expect(plural(0, 'line')).toBe('0 lines');
    expect(plural(3, 'line')).toBe('3 lines');
  });

  it('writes the count with the formatter it is given', () => {
    const grouped = (value: number) => value.toLocaleString('en-US');

    expect(plural(1234, 'note', 'notes', grouped)).toBe('1,234 notes');
    expect(plural(1000, 'field', undefined, grouped)).toBe('1,000 fields');
    expect(plural(1, 'note', 'notes', grouped)).toBe('1 note');
    expect(plural(0, 'note', 'notes', grouped)).toBe('0 notes');
  });

  it('keeps an irregular plural as given', () => {
    expect(plural(1, 'shared link waits', 'shared links wait')).toBe(
      '1 shared link waits',
    );
    expect(plural(2, 'shared link waits', 'shared links wait')).toBe(
      '2 shared links wait',
    );
  });
});
