import { app } from 'electron';

import { readSettings } from '../settings';

/**
 * The count on the Dock icon. The main window's renderer says how many cards
 * wait on the user; the setting decides whether the count is drawn.
 */
export class DockBadge {
  private count = 0;

  constructor(
    private readonly enabled: () => boolean,
    private readonly draw: (count: number) => void,
  ) {}

  set(count: number): void {
    this.count = count;
    this.refresh();
  }

  refresh(): void {
    this.draw(this.enabled() ? this.count : 0);
  }
}

export const dockBadge = new DockBadge(
  () => readSettings().dockBadge,
  (count) => app.setBadgeCount(count),
);
