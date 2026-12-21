// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { BottomTabBar, phoneTabOf } from './bottom-tab-bar';
import type { AppView } from './nav-rail';
import { registerOverlayCloser } from './overlay-closers';
import * as backEntry from './use-phone-back-entry';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(
  view: AppView,
  options: {
    onNavigate?: (next: AppView) => void;
    details?: Partial<Record<AppView, string>>;
    counts?: Partial<Record<AppView, number>>;
  } = {},
): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <BottomTabBar
        view={view}
        onNavigate={options.onNavigate ?? (() => undefined)}
        details={options.details}
        counts={options.counts}
      />,
    );
  });
  return container;
}

const tabs = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>('nav[aria-label="Main"] button'),
];

const tabNamed = (el: HTMLElement, name: string): HTMLButtonElement =>
  tabs(el).find((tab) => tab.getAttribute('aria-label')?.startsWith(name))!;

describe('BottomTabBar', () => {
  it('closes the overlays open before it navigates to the tab pressed', () => {
    const order: string[] = [];
    const unregister = registerOverlayCloser(() => order.push('close'));
    const el = render('chats', {
      onNavigate: (next) => order.push(`navigate ${next}`),
    });

    act(() => {
      tabNamed(el, 'More').click();
    });

    expect(order).toEqual(['close', 'navigate more']);
    unregister();
  });

  it('drops the Back step of every picked sheet as it switches view, whose entry becomes the next view’s', () => {
    const forget = vi.spyOn(backEntry, 'forgetSheetSteps');
    const el = render('chats');

    act(() => {
      tabNamed(el, 'Tasks').click();
    });

    expect(forget).toHaveBeenCalledTimes(1);
    forget.mockRestore();
  });

  it('gives the view it switches to an entry over the open page, and none for the tab on show pressed again', () => {
    const push = vi.spyOn(backEntry, 'pushViewOverPage');
    const order: string[] = [];
    push.mockImplementation(() => order.push('push'));
    const el = render('chats', {
      onNavigate: (next) => order.push(`navigate ${next}`),
    });

    act(() => {
      tabNamed(el, 'Chats').click();
    });
    act(() => {
      tabNamed(el, 'Tasks').click();
    });

    expect(order).toEqual(['navigate chats', 'push', 'navigate tasks']);
    push.mockRestore();
  });

  it('offers exactly five tabs in order, each with its visible label', () => {
    const visible = tabs(render('chats')).map(
      (tab) => tab.querySelector('span[aria-hidden="true"]')?.textContent,
    );

    expect(visible).toEqual(['Chats', 'Command', 'Tasks', 'Teams', 'More']);
  });

  it('names the Command tab in full, as Command center', () => {
    const names = tabs(render('chats')).map((tab) =>
      tab.getAttribute('aria-label'),
    );

    expect(names).toEqual([
      'Chats',
      'Command center',
      'Tasks',
      'Teams',
      'More',
    ]);
  });

  it('marks the current tab as the page and only that one', () => {
    const current = tabs(render('tasks')).filter(
      (tab) => tab.getAttribute('aria-current') === 'page',
    );
    expect(current.map((tab) => tab.getAttribute('aria-label'))).toEqual([
      'Tasks',
    ]);
  });

  it('draws only the current tab’s icon in the primary ink', () => {
    const inked = tabs(render('tasks'))
      .filter((tab) =>
        tab.querySelector('svg')?.classList.contains('text-primary'),
      )
      .map((tab) => tab.getAttribute('aria-label'));

    expect(inked).toEqual(['Tasks']);
  });

  it('marks More as the current tab on each view it holds', () => {
    for (const view of [
      'projects',
      'knowledge',
      'stats',
      'settings',
      'more',
    ] as const) {
      const current = tabs(render(view)).filter(
        (tab) => tab.getAttribute('aria-current') === 'page',
      );
      expect(current.map((tab) => tab.getAttribute('aria-label'))).toEqual([
        'More',
      ]);
    }
  });

  it('navigates to the tab pressed, More included', () => {
    const onNavigate = vi.fn();
    const el = render('chats', { onNavigate });

    act(() => {
      tabNamed(el, 'More').click();
    });
    act(() => {
      tabNamed(el, 'Tasks').click();
    });

    expect(onNavigate.mock.calls).toEqual([['more'], ['tasks']]);
  });

  it('counts only what More lists under its own tab, and leaves the other tabs their counts', () => {
    const el = render('chats', {
      counts: { projects: 1, settings: 2, chats: 5 },
    });

    expect(tabNamed(el, 'More').getAttribute('aria-label')).toBe(
      'More, 3 waiting',
    );
    expect(
      tabNamed(el, 'More').querySelector('[data-slot="nav-count"]')
        ?.textContent,
    ).toBe('3');
    expect(
      tabNamed(el, 'Chats').querySelector('[data-slot="nav-count"]')
        ?.textContent,
    ).toBe('5');
  });

  it('names on More what a view it lists is waiting for', () => {
    const el = render('chats', {
      counts: { settings: 4 },
      details: {
        settings: '1 account needs sign-in · 3 waiting for your review',
      },
    });

    expect(tabNamed(el, 'More').getAttribute('aria-label')).toBe(
      'More, 4 waiting: 1 account needs sign-in · 3 waiting for your review',
    );
  });

  it('is drawn below sm only, at the tab bar height', () => {
    const nav = render('chats').querySelector('nav')!;

    expect(nav.classList.contains('h-tab-bar')).toBe(true);
    expect(nav.classList.contains('sm:hidden')).toBe(true);
    expect(nav.classList.contains('max-sm:hidden')).toBe(false);
  });
});

describe('phoneTabOf', () => {
  it('folds the four More views and More itself into the More tab', () => {
    for (const view of [
      'projects',
      'knowledge',
      'stats',
      'settings',
      'more',
    ] as const) {
      expect(phoneTabOf(view)).toBe('more');
    }
  });

  it('keeps every other view on its own tab', () => {
    for (const view of ['chats', 'command-center', 'teams', 'tasks'] as const) {
      expect(phoneTabOf(view)).toBe(view);
    }
  });
});

describe('BottomTabBar — typed input in an open window', () => {
  const button = (label: string): HTMLButtonElement =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (candidate) => candidate.textContent === label,
    )!;

  it('asks before a tab press closes a window holding typed input', () => {
    const close = vi.fn();
    const onNavigate = vi.fn();
    const unregister = registerOverlayCloser(close, () => true);
    try {
      const el = render('scheduled', { onNavigate });

      act(() => {
        tabNamed(el, 'Chats').click();
      });

      expect(document.body.textContent).toContain('Leave without saving?');
      expect(close).not.toHaveBeenCalled();
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('takes back Leave without saving? once the window holding typed input closes, as when Back leaves its page', () => {
    const close = vi.fn();
    const onNavigate = vi.fn();
    const unregister = registerOverlayCloser(close, () => true);
    let unregistered = false;
    try {
      const el = render('chats', { onNavigate });
      act(() => {
        tabNamed(el, 'Tasks').click();
      });
      expect(document.body.textContent).toContain('Leave without saving?');

      act(() => {
        unregister();
        unregistered = true;
      });

      expect(document.body.textContent).not.toContain('Leave without saving?');
      expect(onNavigate).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
    } finally {
      if (!unregistered) {
        unregister();
      }
    }
  });

  it('keeps Leave without saving? while the window holding typed input stays open', () => {
    const unregister = registerOverlayCloser(vi.fn(), () => true);
    try {
      const el = render('chats');
      act(() => {
        tabNamed(el, 'Tasks').click();
      });
      act(() => {
        registerOverlayCloser(vi.fn())();
      });

      expect(document.body.textContent).toContain('Leave without saving?');
    } finally {
      unregister();
    }
  });

  it('keeps the window and the page on Keep editing', () => {
    const close = vi.fn();
    const onNavigate = vi.fn();
    const unregister = registerOverlayCloser(close, () => true);
    try {
      const el = render('scheduled', { onNavigate });
      act(() => {
        tabNamed(el, 'Chats').click();
      });

      act(() => {
        button('Keep editing').click();
      });

      expect(document.body.textContent).not.toContain('Leave without saving?');
      expect(close).not.toHaveBeenCalled();
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('gives focus back into the window on Keep editing, to where it was before the tab press', () => {
    const unregister = registerOverlayCloser(vi.fn(), () => true);
    const field = document.createElement('input');
    document.body.appendChild(field);
    try {
      const el = render('scheduled');
      field.focus();
      const tab = tabNamed(el, 'Chats');
      tab.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      tab.focus();
      act(() => {
        tab.click();
      });

      act(() => {
        [...document.querySelectorAll<HTMLButtonElement>('button')]
          .find((candidate) => candidate.textContent === 'Keep editing')!
          .click();
      });

      expect(document.activeElement).toBe(field);
    } finally {
      unregister();
      field.remove();
    }
  });

  it('closes the window and goes to the tab on Leave', () => {
    const close = vi.fn();
    const onNavigate = vi.fn();
    const unregister = registerOverlayCloser(close, () => true);
    try {
      const el = render('scheduled', { onNavigate });
      act(() => {
        tabNamed(el, 'Chats').click();
      });

      act(() => {
        button('Leave').click();
      });

      expect(close).toHaveBeenCalledTimes(1);
      expect(onNavigate).toHaveBeenCalledWith('chats');
    } finally {
      unregister();
    }
  });
});
