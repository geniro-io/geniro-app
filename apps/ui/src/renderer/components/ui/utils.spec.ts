import { describe, expect, it } from 'vitest';

import { cn } from './utils';

describe('cn', () => {
  it('lets a later radius replace a theme radius name', () => {
    expect(cn('rounded-control', 'rounded-[14px]')).toBe('rounded-[14px]');
    expect(cn('rounded-card', 'rounded-sheet')).toBe('rounded-sheet');
  });

  it('reads a theme text size apart from a text colour', () => {
    expect(cn('text-title', 'text-foreground')).toBe(
      'text-title text-foreground',
    );
    expect(cn('text-title', 'text-[12px]')).toBe('text-[12px]');
  });
});
