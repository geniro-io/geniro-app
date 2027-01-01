// @vitest-environment jsdom
import { act, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { anyOverlayOpen } from './browser-occlusion';
import { MainMenu } from './main-menu';
import type { AppView } from './nav-rail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

const openRoot = mountRoots();

let el: HTMLDivElement;
let visited: AppView[];

function mount(
  start: AppView = 'chats',
  { wide = false, footToggle = false } = {},
): void {
  visited = [];
  function Host(): React.JSX.Element {
    const [view, setView] = useState(start);
    return (
      <MainMenu
        wide={wide}
        footToggle={footToggle}
        view={view}
        onNavigate={(next) => {
          visited.push(next);
          setView(next);
        }}
        onToggle={() => undefined}
      />
    );
  }
  const { root, container } = openRoot();
  act(() => root.render(<Host />));
  el = container;
}

const menu = (): HTMLElement | null =>
  el.querySelector('[data-slot="menu-over"]');
const tile = (view: AppView): HTMLElement =>
  el.querySelector<HTMLElement>(`[data-slot="nav-rail"] [data-nav="${view}"]`)!;
const row = (view: AppView): HTMLElement =>
  menu()!.querySelector<HTMLElement>(`[data-nav="${view}"]`)!;

type Pointer = 'mouse' | 'touch';

function point(
  target: Element,
  type: string,
  init: PointerEventInit = {},
): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        ...init,
      }),
    );
  });
}

function press(target: Element, pointerType: Pointer = 'mouse'): void {
  point(target, 'pointerdown', { pointerType });
  act(() => {
    target.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
    );
  });
}

const key = (name: string): void =>
  act(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

describe('MainMenu folded to the rail', () => {
  beforeEach(() => {
    localStorage.clear();
    mount();
  });

  it('opens nothing for a mouse that rests on the rail, and a press on a tile goes to its section', () => {
    vi.useFakeTimers();
    try {
      point(tile('projects'), 'pointerover');
      point(tile('projects'), 'pointermove', { clientX: 30, clientY: 150 });
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(menu()).toBeNull();

      press(tile('projects'));

      expect(visited).toEqual(['projects']);
      expect(menu()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the whole menu on a tap, and has the in-app browser’s page step aside under it', () => {
    expect(anyOverlayOpen()).toBe(false);
    press(tile('tasks'), 'touch');
    expect(anyOverlayOpen()).toBe(true);
    expect(
      [...menu()!.querySelectorAll<HTMLElement>('[data-nav]')].map(
        (item) => item.dataset.nav,
      ),
    ).toEqual([
      'chats',
      'tasks',
      'initiatives',
      'scheduled',
      'projects',
      'agents',
      'teams',
      'knowledge',
      'mcp',
      'settings',
    ]);
    act(() => row('tasks').focus());
    key('Escape');
    expect(anyOverlayOpen()).toBe(false);
  });

  it('goes to a page on the next tap, and closes on a tap beside the menu', () => {
    press(tile('agents'), 'touch');
    expect(visited).toEqual([]);
    press(row('knowledge'), 'touch');
    expect(visited).toEqual(['knowledge']);
    expect(menu()).toBeNull();

    press(tile('agents'), 'touch');
    expect(menu()).not.toBeNull();
    point(document.body, 'pointerdown', { pointerType: 'touch' });
    expect(menu()).toBeNull();
  });

  it('opens with → on the section’s row, and Esc gives the keyboard back to its tile', () => {
    act(() => tile('agents').focus());
    key('ArrowRight');
    expect(document.activeElement).toBe(row('agents'));

    act(() => row('knowledge').focus());
    key('Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(tile('agents'));
  });
});

/** Where the logos stand: the menu kept open, the rail, or the menu over the page. */
const logos = (): string[] =>
  [...el.querySelectorAll('img[alt="Geniro"]')].map((logo) => {
    expect(logo.closest('[data-nav], button')).toBeNull();
    return logo.closest<HTMLElement>('[data-slot="menu-over"]')
      ? 'over'
      : el.querySelector('[data-slot="nav-rail"]')?.contains(logo)
        ? 'rail'
        : 'wide';
  });

describe('MainMenu and the logo', () => {
  beforeEach(() => localStorage.clear());

  it('heads the menu, the rail and the menu over the page where no title bar is drawn', () => {
    mount('chats', { wide: true, footToggle: true });
    expect(logos()).toEqual(['wide']);

    mount('chats', { footToggle: true });
    expect(logos()).toEqual(['rail']);
    press(tile('tasks'), 'touch');
    expect(logos()).toEqual(['rail', 'over']);
  });

  it('holds no logo under a title bar, which shows it', () => {
    mount('chats', { wide: true });
    expect(logos()).toEqual([]);

    mount('chats');
    press(tile('tasks'), 'touch');
    expect(logos()).toEqual([]);
  });
});
