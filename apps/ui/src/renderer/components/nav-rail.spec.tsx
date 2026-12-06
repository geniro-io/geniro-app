// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RAIL_WIDTH } from '../../shared/contracts';
import { type AppView, NavRail } from './nav-rail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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

  it('shows Command center as Command, and names it Command center', () => {
    const button = byName(rail('chats'), 'Command center');

    expect(button.textContent).toBe('Command');
  });

  it('marks the current destination as the page, with the accent tone and ink', () => {
    const el = rail('stats');
    const current = byName(el, 'Stats');

    expect(current.getAttribute('aria-current')).toBe('page');
    expect(current.classList.contains('bg-accent')).toBe(true);
    expect(current.classList.contains('text-foreground')).toBe(true);

    const other = byName(el, 'Chats');
    expect(other.hasAttribute('aria-current')).toBe(false);
    expect(other.classList.contains('bg-accent')).toBe(false);
  });

  it('draws only the current destination’s icon in the primary ink', () => {
    const el = rail('stats');

    expect(
      byName(el, 'Stats')
        .querySelector('svg')
        ?.classList.contains('text-primary'),
    ).toBe(true);
    expect(
      byName(el, 'Chats')
        .querySelector('svg')
        ?.classList.contains('text-primary'),
    ).toBe(false);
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

  it('draws Settings as one count and names what it is made of', () => {
    const el = rail('chats', {
      counts: { settings: 4 },
      details: {
        settings: '1 account needs sign-in · 3 waiting for your review',
      },
    });
    const settings = byName(
      el,
      'Settings, 4 waiting: 1 account needs sign-in · 3 waiting for your review',
    );

    expect(settings.querySelector('[data-slot="nav-count"]')?.textContent).toBe(
      '4',
    );
    expect(settings.title).toBe(
      'Settings, 1 account needs sign-in · 3 waiting for your review',
    );
  });

  it('has no collapse control and no logo, only its destinations', () => {
    const el = rail('chats');

    expect(el.querySelector('[aria-label="Collapse menu"]')).toBeNull();
    expect(el.querySelector('[aria-label="Expand menu"]')).toBeNull();
    expect(buttons(el)).toHaveLength(9);
    expect(
      [...el.querySelectorAll('svg')].every((svg) => svg.closest('button')),
    ).toBe(true);
  });

  it('stands at the rail width', () => {
    const nav = rail('chats').querySelector<HTMLElement>(
      '[data-slot="nav-rail"]',
    )!;

    expect(RAIL_WIDTH).toBe(64);
    expect(nav.style.width).toBe(`${RAIL_WIDTH}px`);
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
