// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type AppView, NAV_ITEMS, NavRail, sectionPages } from './nav-rail';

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
    head?: React.ReactNode;
    foot?: React.ReactNode;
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
        head={options.head}
        foot={options.foot}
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
  it('lists the five sections in the rail’s order, with Settings alone in the bottom group', () => {
    const el = rail('chats');

    expect(
      buttons(el).map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Chats', 'Tasks', 'Projects', 'Agents', 'Settings']);
    const settings = byName(el, 'Settings').parentElement!;
    expect(settings.classList.contains('mt-auto')).toBe(true);
    expect(settings.querySelectorAll('button')).toHaveLength(1);
    expect(byName(el, 'Chats').parentElement).not.toBe(settings);
  });

  it('scrolls its upper tiles under the logo, so the menu button stays on a low screen', () => {
    const el = rail('chats', {
      head: <span data-testid="head" />,
      foot: <button type="button" aria-label="Keep menu open" />,
    });

    const scroller = byName(el, 'Chats').closest('.overflow-y-auto');
    expect(scroller?.classList.contains('min-h-0')).toBe(true);
    expect(scroller?.contains(el.querySelector('[data-testid="head"]'))).toBe(
      false,
    );
    expect(scroller?.contains(byName(el, 'Settings'))).toBe(false);
    expect(scroller?.contains(byName(el, 'Keep menu open'))).toBe(false);
  });

  it('tags the Chats and Projects items for the practice tour', () => {
    const el = rail('chats');

    expect(byName(el, 'Chats').getAttribute('data-tour')).toBe('nav-chats');
    expect(byName(el, 'Projects').getAttribute('data-tour')).toBe(
      'nav-projects',
    );
  });

  it('draws a count beside its destination and says so in its name', () => {
    const el = rail('settings', { counts: { chats: 3 } });
    const chats = byName(el, 'Chats, 3 waiting');

    expect(chats.querySelector('[data-slot="nav-count"]')?.textContent).toBe(
      '3',
    );
    expect(
      byName(el, 'Agents').querySelector('[data-slot="nav-count"]'),
    ).toBeNull();
  });

  it('marks what waits in Settings with a dot, leaving the one figure to what needs you', () => {
    const el = rail('chats', { counts: { settings: 2 } });
    const settings = byName(el, 'Settings, 2 waiting');

    expect(settings.querySelector('[data-slot="nav-dot"]')).not.toBeNull();
    expect(settings.querySelector('[data-slot="nav-count"]')).toBeNull();
  });

  it('gives a section the sum of what waits on its pages, and says each part', () => {
    const el = rail('chats', {
      counts: { knowledge: 2, mcp: 1 },
      details: { knowledge: '2 to review', mcp: '1 needs sign-in' },
    });

    const agents = byName(
      el,
      'Agents, 3 waiting: 2 to review · 1 needs sign-in',
    );
    expect(agents.querySelector('[data-slot="nav-count"]')?.textContent).toBe(
      '3',
    );
  });

  it('reaches every view through its section: a rail item or one of its tabs', () => {
    const VIEWS: Record<AppView, true> = {
      chats: true,
      agents: true,
      teams: true,
      tasks: true,
      initiatives: true,
      scheduled: true,
      projects: true,
      knowledge: true,
      mcp: true,
      settings: true,
    };

    expect(
      NAV_ITEMS.flatMap((item) =>
        sectionPages(item.view).map((page) => page.view),
      ).sort(),
    ).toEqual(Object.keys(VIEWS).sort());
  });

  it('keeps a section selected on each of its pages', () => {
    const el = rail('knowledge');

    expect(byName(el, 'Agents').getAttribute('aria-current')).toBe('page');
  });
});
