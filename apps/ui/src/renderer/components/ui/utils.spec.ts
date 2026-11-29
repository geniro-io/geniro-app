import { describe, expect, it } from 'vitest';

import { cn } from './utils';

describe('cn', () => {
  it('lets a later radius replace a theme radius name', () => {
    expect(cn('rounded-control', 'rounded-[14px]')).toBe('rounded-[14px]');
    expect(cn('rounded-card', 'rounded-sheet')).toBe('rounded-sheet');
  });

  it('lets a later height replace a theme height name', () => {
    expect(cn('h-control', 'h-[26px]')).toBe('h-[26px]');
    expect(cn('min-h-row', 'min-h-menu-item')).toBe('min-h-menu-item');
  });

  it('reads a theme text size apart from a text colour', () => {
    expect(cn('text-title', 'text-foreground')).toBe(
      'text-title text-foreground',
    );
    expect(cn('text-kpi', 'text-[12px]')).toBe('text-[12px]');
  });

  it('lets a later shadow replace a theme shadow name', () => {
    expect(cn('shadow-panel-lg', 'shadow-none')).toBe('shadow-none');
  });

  it('keeps a side radius beside the whole-corner radius', () => {
    expect(cn('rounded-control', 'rounded-r-none')).toBe(
      'rounded-control rounded-r-none',
    );
  });
});
