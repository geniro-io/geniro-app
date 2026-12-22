// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { RAIL_WIDTH } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { type AppView, NavRail } from './nav-rail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function rail(
  view: AppView,
  options: {
    onNavigate?: (next: AppView) => void;
    counts?: Partial<Record<AppView, number>>;
    details?: Partial<Record<AppView, string>>;
  } = {},
): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <NavRail
        view={view}
        onNavigate={options.onNavigate ?? (() => undefined)}
        counts={options.counts}
        details={options.details}
      />,
    );
  });
  return container;
}

const buttons = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>('[data-slot="nav-rail"] button'),
];

const byName = (el: HTMLElement, name: string): HTMLButtonElement =>
  buttons(el).find((button) => button.getAttribute('aria-label') === name)!;

describe('NavRail', () => {
  it('lists the destinations in the rail’s order, with Settings alone in the bottom group', () => {
    const el = rail('chats');

    expect(
      buttons(el).map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      'Chats',
      'Command center',
      'Teams',
      'Tasks',
      'Scheduled',
      'Projects',
      'Knowledge',
      'Stats',
      'Settings',
    ]);
    const settings = byName(el, 'Settings').parentElement!;
    expect(settings.classList.contains('mt-auto')).toBe(true);
    expect(settings.querySelectorAll('button')).toHaveLength(1);
    expect(byName(el, 'Chats').parentElement).not.toBe(settings);
  });

  it('tags the Chats and Projects items for the practice tour', () => {
    const el = rail('chats');

    expect(byName(el, 'Chats').getAttribute('data-tour')).toBe('nav-chats');
    expect(byName(el, 'Projects').getAttribute('data-tour')).toBe(
      'nav-projects',
    );
  });

  it('draws a count beside its destination and says so in its name', () => {
    const el = rail('stats', { counts: { chats: 3 } });
    const chats = byName(el, 'Chats, 3 waiting');

    expect(chats.querySelector('[data-slot="nav-count"]')?.textContent).toBe(
      '3',
    );
    expect(
      byName(el, 'Teams').querySelector('[data-slot="nav-count"]'),
    ).toBeNull();
  });

  it('reaches every view but More, each through its own destination', () => {
    const LABELS: Record<Exclude<AppView, 'more'>, string> = {
      chats: 'Chats',
      'command-center': 'Command center',
      teams: 'Teams',
      tasks: 'Tasks',
      scheduled: 'Scheduled',
      projects: 'Projects',
      knowledge: 'Knowledge',
      stats: 'Stats',
      settings: 'Settings',
    };
    for (const [view, label] of Object.entries(LABELS) as [
      Exclude<AppView, 'more'>,
      string,
    ][]) {
      const onNavigate = vi.fn();
      const el = rail(view === 'chats' ? 'stats' : 'chats', { onNavigate });

      act(() => {
        byName(el, label).click();
      });

      expect(onNavigate).toHaveBeenCalledWith(view);
    }
  });
});
