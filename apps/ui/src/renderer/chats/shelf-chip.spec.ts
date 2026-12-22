import { describe, expect, it } from 'vitest';

import { cn } from '../components/ui/utils';
import {
  SHELF_ACTION_CLASS,
  SHELF_COUNTER_CLASS,
  shelfChip,
} from './shelf-chip';

const tokens = (classes: string): string[] => classes.split(' ');

describe('shelfChip — one chip look in two roles', () => {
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
});
