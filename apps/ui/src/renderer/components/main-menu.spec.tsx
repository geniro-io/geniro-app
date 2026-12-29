// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { anyOverlayOpen, dismissTips } from './browser-occlusion';
import { MainMenu, OPEN_REST_MS, TILE_PRESS_MS } from './main-menu';
import type { AppView } from './nav-rail';
import { POINTER_GRACE_MS } from './use-pointer-grace';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

const openRoot = mountRoots();

let el: HTMLDivElement;
let visited: AppView[];

function mount(start: AppView = 'chats'): void {
  visited = [];
  function Host(): React.JSX.Element {
    const [view, setView] = useState(start);
    return (
      <MainMenu
        wide={false}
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

const wait = (ms: number): void =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

type Pointer = 'mouse' | 'touch';

/** Where the mouse lies on the rail when the menu comes up. */
const AT_REST = { clientX: 30, clientY: 150 };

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

const move = (target: Element, clientX: number, clientY: number): void =>
  point(target, 'pointermove', { clientX, clientY });

function press(
  target: Element,
  pointerType: Pointer = 'mouse',
  at: { clientX: number; clientY: number } = AT_REST,
): void {
  point(target, 'pointerdown', { pointerType, ...at });
  act(() => {
    target.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
        ...at,
      }),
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

function restOn(view: AppView): void {
  move(tile(view), AT_REST.clientX, AT_REST.clientY);
  wait(OPEN_REST_MS);
}

describe('MainMenu folded to the rail', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    mount();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the whole menu once the mouse lies still on the rail, and not for one that crosses it', () => {
    for (let step = 0; step < 20; step += 1) {
      move(tile('tasks'), 60 - step * 3, 100 + step * 6);
      wait(OPEN_REST_MS / 4);
    }
    expect(menu()).toBeNull();
    point(tile('tasks'), 'pointerout', { relatedTarget: document.body });
    wait(OPEN_REST_MS * 2);
    expect(menu()).toBeNull();

    restOn('tasks');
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
  });

  it('has the in-app browser’s page step aside while it stands over the page', () => {
    expect(anyOverlayOpen()).toBe(false);
    restOn('tasks');
    expect(anyOverlayOpen()).toBe(true);
    key('Escape');
    expect(anyOverlayOpen()).toBe(false);
  });

  it('closes on a key pressed in the in-app browser’s page, which keeps the keyboard', () => {
    restOn('tasks');
    act(() => dismissTips());
    expect(menu()).toBeNull();
  });

  it('goes to the section on a press of its tile and opens nothing over the page then', () => {
    move(tile('projects'), 30, 150);
    press(tile('projects'));
    expect(visited).toEqual(['projects']);

    move(tile('projects'), 40, 160);
    wait(OPEN_REST_MS * 2);
    expect(menu()).toBeNull();
  });

  it('takes a press as the menu comes up for the tile only where the mouse still lies on it', () => {
    restOn('projects');
    press(row('scheduled'));
    expect(visited).toEqual(['projects']);
    expect(menu()).toBeNull();

    point(tile('projects'), 'pointerout', { relatedTarget: document.body });
    restOn('projects');
    press(row('knowledge'), 'mouse', { clientX: 90, clientY: 270 });
    expect(visited).toEqual(['projects', 'knowledge']);

    point(tile('projects'), 'pointerout', { relatedTarget: document.body });
    restOn('projects');
    const fold = menu()!.querySelector('[data-nav-fold="agents"]')!;
    press(fold, 'mouse', { clientX: 190, clientY: 206 });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(visited).toEqual(['projects', 'knowledge']);
    key('Escape');

    point(tile('projects'), 'pointerout', { relatedTarget: document.body });
    restOn('projects');
    wait(TILE_PRESS_MS);
    press(row('scheduled'));
    expect(visited).toEqual(['projects', 'knowledge', 'scheduled']);
    expect(menu()).toBeNull();
  });

  it('closes a moment after the mouse leaves, not when it comes back at once', () => {
    restOn('tasks');
    move(document.body, 400, 100);
    wait(POINTER_GRACE_MS / 2);
    move(row('teams'), 100, 100);
    wait(POINTER_GRACE_MS * 2);
    expect(menu()).not.toBeNull();

    move(document.body, 400, 100);
    wait(POINTER_GRACE_MS);
    expect(menu()).toBeNull();
  });

  it('opens on a tap, goes to a page on the next one, and closes on a tap beside it', () => {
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
