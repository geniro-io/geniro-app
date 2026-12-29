import { describe, expect, it, vi } from 'vitest';

import { DockBadge } from './dock-badge';

vi.mock('electron', () => ({ app: {} }));

describe('DockBadge', () => {
  it('draws the count, and nothing once nothing waits', () => {
    const drawn: number[] = [];
    const badge = new DockBadge(
      () => true,
      (count) => drawn.push(count),
    );

    badge.set(3);
    badge.set(0);

    expect(drawn).toEqual([3, 0]);
  });

  it('clears the icon when the setting is turned off, and brings the count back when it is on again', () => {
    let enabled = true;
    const drawn: number[] = [];
    const badge = new DockBadge(
      () => enabled,
      (count) => drawn.push(count),
    );
    badge.set(2);

    enabled = false;
    badge.refresh();
    badge.set(5);
    enabled = true;
    badge.refresh();

    expect(drawn).toEqual([2, 0, 0, 5]);
  });
});
