// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../__tests__/after-popstate';
import { mountRoots } from '../__tests__/mount-into-document';
import { BottomTabBar, phoneTabOf } from './bottom-tab-bar';
import type { AppView } from './nav-rail';
import { registerOverlayCloser } from './overlay-closers';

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
      'More, 1 waiting',
    );
    expect(
      tabNamed(el, 'More').querySelector('[data-slot="nav-count"]')
        ?.textContent,
    ).toBe('1');
    expect(
      tabNamed(el, 'Chats').querySelector('[data-slot="nav-count"]')
        ?.textContent,
    ).toBe('5');
  });

  it('marks More with a dot for what only Settings holds', () => {
    const el = render('chats', { counts: { settings: 2 } });
    const more = tabNamed(el, 'More');

    expect(more.getAttribute('aria-label')).toBe('More, 2 waiting');
    expect(more.querySelector('[data-slot="nav-dot"]')).not.toBeNull();
    expect(more.querySelector('[data-slot="nav-count"]')).toBeNull();
  });
});

describe('BottomTabBar held for the keyboard', () => {
  it('keeps what the window has not taken of its height, out of sight and out of reach', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <BottomTabBar view="chats" held={20} onNavigate={() => undefined} />,
      );
    });
    const bar = container.querySelector<HTMLElement>(
      '[data-slot="bottom-tab-bar"]',
    )!;

    expect(bar.classList).toContain(
      'h-[max(0px,calc(var(--tab-bar-height)-var(--keyboard-taken)))]',
    );
    expect(bar.classList).not.toContain('h-tab-bar');
    expect(bar.style.getPropertyValue('--keyboard-taken')).toBe('20px');
    expect(bar.hasAttribute('data-held')).toBe(true);
    expect(
      [...bar.querySelectorAll('button')].map((tab) =>
        tab.classList.contains('invisible'),
      ),
    ).toEqual([true, true, true, true]);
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

  it('keeps the window on a Back over Leave without saving?, taking that Back itself', async () => {
    history.replaceState(null, '');
    const close = vi.fn();
    const onNavigate = vi.fn();
    const unregister = registerOverlayCloser(close, () => true);
    try {
      const el = render('scheduled', { onNavigate });
      await act(async () => {
        tabNamed(el, 'Chats').click();
      });

      await afterPopstate(() => history.back(), 'the platform back');

      expect(document.body.textContent).not.toContain('Leave without saving?');
      expect(close).not.toHaveBeenCalled();
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      unregister();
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
