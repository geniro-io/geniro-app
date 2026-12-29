// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type AppView, NAV_ITEMS, NavRail, sectionPages } from './nav-rail';
import { TOUCH_DEVICE_QUERY } from './use-touch-device';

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

  it('reaches every view through its section: its own item or one of its pages', () => {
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

  const pages = (): HTMLButtonElement[] => [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="popover-panel"] [data-nav]',
    ),
  ];
  const press = (key: string): void =>
    act(() => {
      for (const type of ['keydown', 'keyup']) {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
        );
      }
    });

  it('opens a section’s pages beside its tile with →, and ← gives the keyboard back to the tile', () => {
    const opened: AppView[] = [];
    const el = rail('chats', { onNavigate: (next) => opened.push(next) });

    act(() => byName(el, 'Agents').focus());
    press('ArrowRight');
    expect(pages().map((page) => page.dataset.nav)).toEqual([
      'agents',
      'teams',
      'knowledge',
      'mcp',
    ]);
    expect(document.activeElement).toBe(pages()[0]);

    press('ArrowLeft');
    expect(pages()).toEqual([]);
    expect(document.activeElement).toBe(byName(el, 'Agents'));

    press('ArrowRight');
    act(() => pages()[2]!.click());
    expect(opened).toEqual(['knowledge']);
    expect(pages()).toEqual([]);
  });

  it('opens a section’s pages under a resting pointer, and leaves the keyboard where it was once the pointer goes', () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const tile = byName(rail('chats'), 'Tasks').parentElement!;
    const move = (type: 'mouseover' | 'mouseout'): void =>
      act(() => {
        tile.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        vi.advanceTimersByTime(1_000);
      });

    move('mouseover');
    expect(pages()).toHaveLength(3);
    move('mouseout');
    expect(pages()).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  it('opens the section on a press of its tile, and its pages where only touch can press it', () => {
    const opened: AppView[] = [];
    const onNavigate = (next: AppView): number => opened.push(next);
    const mouse = rail('chats', { onNavigate });
    act(() => byName(mouse, 'Tasks').click());
    expect(opened).toEqual(['tasks']);
    expect(pages()).toEqual([]);

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === TOUCH_DEVICE_QUERY,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const touch = rail('chats', { onNavigate });
    act(() => byName(touch, 'Tasks').click());
    expect(opened).toEqual(['tasks']);
    act(() => pages()[2]!.click());
    expect(opened).toEqual(['tasks', 'scheduled']);
  });
});
