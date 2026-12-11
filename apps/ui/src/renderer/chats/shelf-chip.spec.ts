import { describe, expect, it } from 'vitest';

import { cn } from '../components/ui/utils';
import {
  SHELF_ACTION_CLASS,
  SHELF_COUNTER_CLASS,
  shelfChip,
} from './shelf-chip';

const tokens = (classes: string): string[] => classes.split(' ');

describe('shelfChip — one chip look in two roles', () => {
  it('draws a reading on the card ground with its hairline and a press on the button ground', () => {
    expect(tokens(SHELF_COUNTER_CLASS)).toEqual(
      expect.arrayContaining([
        'bg-card',
        'shadow-[inset_0_0_0_1px_var(--border)]',
      ]),
    );
    expect(tokens(SHELF_COUNTER_CLASS)).not.toContain('bg-accent');
    expect(tokens(SHELF_ACTION_CLASS)).toEqual(
      expect.arrayContaining(['bg-accent', 'font-medium']),
    );
    expect(tokens(SHELF_ACTION_CLASS)).not.toContain('bg-card');
  });

  it('keeps a counter hairline inside its box in every tone, where a shelf mask cannot cut it', () => {
    for (const tone of ['neutral', 'attention', 'destructive'] as const) {
      const classes = tokens(shelfChip({ role: 'counter', tone }));
      expect(classes).toContain('shadow-[inset_0_0_0_1px_var(--border)]');
      expect(classes).not.toContain('shadow-[0_0_0_1px_var(--border)]');
    }
  });

  it('tints a counter only for a subject that needs the user, and never an action', () => {
    const attention = tokens(shelfChip({ role: 'counter', tone: 'attention' }));
    expect(attention).toContain('bg-attention-soft');
    expect(attention).not.toContain('bg-card');
    const failed = tokens(shelfChip({ role: 'counter', tone: 'destructive' }));
    expect(failed).toContain('bg-destructive-soft');
    expect(failed).not.toContain('bg-card');
    const action = tokens(shelfChip({ role: 'action', tone: 'destructive' }));
    expect(action).not.toContain('bg-destructive-soft');
    expect(action).toContain('bg-accent');
  });

  it('keeps an attention action on its fill under the pointer, as the shelf merges its classes', () => {
    const more = tokens(cn(shelfChip({ role: 'action', tone: 'attention' })));
    expect(more).toContain('bg-attention-soft');
    expect(more).toContain('is-hover:bg-attention-soft');
    expect(more).not.toContain('is-hover:bg-card');
    expect(more).not.toContain('bg-accent');
  });
});
