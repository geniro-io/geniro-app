// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { shareCoveredConnection } from './alert-strip';
import { SideSheet } from './side-sheet';
import { Dialog } from './ui/dialog';
import { pushEscapeLayer } from './ui/escape-layers';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

describe('SideSheet', () => {
  it('gives focus back to what opened it when it closes with focus inside', () => {
    function Harness({ open }: { open: boolean }): React.JSX.Element {
      return (
        <>
          <button type="button">Ada</button>
          <SideSheet open={open} onClose={() => {}} title="Ada">
            <input aria-label="Name" />
          </SideSheet>
        </>
      );
    }
    const host = render(<Harness open={false} />);
    const opener = host.querySelector('button')!;
    opener.focus();
    act(() => {
      root!.render(<Harness open />);
    });
    host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!.focus();
    act(() => {
      root!.render(<Harness open={false} />);
    });
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus where the user moved it outside the sheet', () => {
    function Harness({ open }: { open: boolean }): React.JSX.Element {
      return (
        <>
          <button type="button">Ada</button>
          <button type="button">Elsewhere</button>
          <SideSheet open={open} onClose={() => {}} title="Ada">
            <input aria-label="Name" />
          </SideSheet>
        </>
      );
    }
    const host = render(<Harness open={false} />);
    const [opener, elsewhere] = host.querySelectorAll('button');
    opener!.focus();
    act(() => {
      root!.render(<Harness open />);
    });
    elsewhere!.focus();
    act(() => {
      root!.render(<Harness open={false} />);
    });
    expect(document.activeElement).toBe(elsewhere);
  });

  it('calls onClose on Escape', () => {
    const onClose = vi.fn();
    render(
      <SideSheet open onClose={onClose} title="Planner">
        <p>body</p>
      </SideSheet>,
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays under an overlay opened after it when re-rendered with a new onClose', () => {
    const first = vi.fn();
    render(
      <SideSheet open onClose={first} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    const later = vi.fn();
    const pop = pushEscapeLayer({ close: later });
    const second = vi.fn();
    act(() => {
      root!.render(
        <SideSheet open onClose={second} title="Planner">
          <p>body</p>
        </SideSheet>,
      );
    });

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(later).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    pop();
  });

  it('stays under a dialog that opens inside it in the same commit', () => {
    const closeSheet = vi.fn();
    const closeDialog = vi.fn();
    render(
      <SideSheet open onClose={closeSheet} title="Lead">
        <Dialog open onClose={closeDialog} title="MCP servers — Lead">
          <p>servers</p>
        </Dialog>
      </SideSheet>,
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(closeDialog).toHaveBeenCalledTimes(1);
    expect(closeSheet).not.toHaveBeenCalled();
  });

  it('draws its scrim only when asked to', () => {
    const plain = render(
      <SideSheet open onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(plain.querySelector('[data-slot="side-sheet-scrim"]')).toBeNull();

    act(() => {
      root?.unmount();
    });
    container?.remove();

    const scrimmed = render(
      <SideSheet open scrim onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(
      scrimmed.querySelector('[data-slot="side-sheet-scrim"]'),
    ).not.toBeNull();
  });

  it('dims the page with the overlay colour and no entering animation', () => {
    const el = render(
      <SideSheet open scrim onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    const scrim = el.querySelector<HTMLElement>(
      '[data-slot="side-sheet-scrim"]',
    )!;
    expect(scrim.classList.contains('bg-overlay')).toBe(true);
    expect(scrim.className).not.toMatch(/animate-/);
  });

  it('takes the 420px width when asked for it', () => {
    const el = render(
      <SideSheet open onClose={() => {}} title="Planner" width={420}>
        <p>body</p>
      </SideSheet>,
    );

    const aside = el.querySelector<HTMLElement>('[data-slot="side-sheet"]');
    expect(aside?.style.width).toBe('420px');
  });

  it('slides over the page by default and stands in its row when beside', () => {
    const over = render(
      <SideSheet open onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    const overAside = over.querySelector('[data-slot="side-sheet"]')!;
    expect(overAside.classList.contains('absolute')).toBe(true);

    act(() => {
      root?.unmount();
    });
    container?.remove();

    const beside = render(
      <SideSheet open placement="beside" onClose={() => {}} title="Tess">
        <p>body</p>
      </SideSheet>,
    );
    const besideAside = beside.querySelector('[data-slot="side-sheet"]')!;
    expect(besideAside.classList.contains('absolute')).toBe(false);
    expect(besideAside.classList.contains('shrink-0')).toBe(true);
  });

  it('draws a member head, its banner and a docked footer', () => {
    const el = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Tess"
        lead={<span data-testid="lead" />}
        sub="cursor · gpt-5 · QA"
        actions={<button type="button">More</button>}
        banner={<div data-testid="banner" />}
        footer={<div data-testid="footer" />}>
        <p>body</p>
      </SideSheet>,
    );
    const head = el.querySelector('[data-slot="side-sheet-head"]')!;
    expect(head.querySelector('[data-testid="lead"]')).not.toBeNull();
    expect(head.textContent).toContain('cursor · gpt-5 · QA');
    expect(head.textContent).toContain('More');
    expect(el.querySelector('[data-testid="banner"]')).not.toBeNull();
    expect(
      el
        .querySelector('[data-slot="side-sheet-footer"]')
        ?.querySelector('[data-testid="footer"]'),
    ).not.toBeNull();
  });

  it('puts the actions and × on a top bar over the title when given one', () => {
    const el = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Rate limit the webhook endpoint"
        sub="Dev Team · worked 42m"
        topBar={<span data-testid="mark">ATL-7</span>}
        actions={<button type="button">Open thread</button>}>
        <p>body</p>
      </SideSheet>,
    );
    const bar = el.querySelector('[data-slot="side-sheet-top-bar"]')!;
    expect(bar.querySelector('[data-testid="mark"]')).not.toBeNull();
    expect(bar.textContent).toContain('Open thread');
    expect(bar.querySelector('button[aria-label="Close"]')).not.toBeNull();
    expect(el.querySelectorAll('button[aria-label="Close"]').length).toBe(2);
    const head = el.querySelector('[data-slot="side-sheet-head"]')!;
    expect(head.textContent).toContain('Rate limit the webhook endpoint');
    expect(
      head.querySelector('.hidden button[aria-label="Close"]'),
    ).not.toBeNull();
  });

  it('mounts the actions once, on the top bar, at a desktop width', () => {
    const el = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Rate limit the webhook endpoint"
        topBar={<span>ATL-7</span>}
        phoneBar={{ title: 'ATL-7' }}
        actions={<button type="button">More actions</button>}>
        <p>body</p>
      </SideSheet>,
    );
    const mounted = [...el.querySelectorAll('button')].filter(
      (button) => button.textContent === 'More actions',
    );
    expect(mounted).toHaveLength(1);
    expect(
      mounted[0]!.closest('[data-slot="side-sheet-top-bar"]'),
    ).not.toBeNull();
  });

  it('mounts the actions once, on the phone bar, when the sheet is a page on a phone', () => {
    const matchMedia = vi.fn((query: string) => ({
      matches: query.includes('max-width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal('matchMedia', matchMedia);
    try {
      const el = render(
        <SideSheet
          open
          onClose={() => {}}
          title="Rate limit the webhook endpoint"
          topBar={<span>ATL-7</span>}
          phoneBar={{ title: 'ATL-7' }}
          actions={<button type="button">More actions</button>}>
          <p>body</p>
        </SideSheet>,
      );
      const mounted = [...el.querySelectorAll('button')].filter(
        (button) => button.textContent === 'More actions',
      );
      expect(mounted).toHaveLength(1);
      expect(
        mounted[0]!.closest('[data-slot="side-sheet-phone-bar"]'),
      ).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws the phone back bar only for a sheet that is a page on a phone', () => {
    const plain = render(
      <SideSheet open onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(
      plain.querySelector('[data-slot="side-sheet-phone-bar"]'),
    ).toBeNull();

    act(() => {
      root?.unmount();
    });
    container?.remove();

    const onClose = vi.fn();
    const page = render(
      <SideSheet
        open
        onClose={onClose}
        title="Tess"
        phoneBar={{ title: 'Dev Team' }}>
        <p>body</p>
      </SideSheet>,
    );
    const bar = page.querySelector('[data-slot="side-sheet-phone-bar"]')!;
    expect(bar.textContent).toContain('Dev Team');
    act(() => {
      bar
        .querySelector<HTMLButtonElement>('button[aria-label="Back"]')!
        .click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws a node subline beside the title, so a save state with its Retry fits there', () => {
    const page = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Tess"
        phoneBar={{
          title: 'Dev Team',
          sub: <span data-testid="held-save-state">Not saved — Retry</span>,
        }}>
        <p>body</p>
      </SideSheet>,
    );
    const sub = page.querySelector<HTMLElement>(
      '[data-slot="side-sheet-phone-bar"] [data-slot="side-sheet-phone-sub"]',
    )!;

    expect(sub.querySelector('[data-testid="held-save-state"]')).not.toBeNull();
    expect(sub.querySelector('.truncate')).toBeNull();
  });

  it('centres the back button and the actions on the title line, not on the title and its subline', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const page = render(
        <SideSheet
          open
          onClose={() => {}}
          title="Tess"
          phoneBar={{ title: 'ATL-41', sub: 'In progress' }}
          actions={<button type="button">More actions</button>}>
          <p>body</p>
        </SideSheet>,
      );
      const bar = page.querySelector('[data-slot="side-sheet-phone-bar"]')!;
      const title = [...bar.querySelectorAll('span')].find(
        (span) => span.textContent === 'ATL-41',
      )!;
      const lineOf = (el: Element | null | undefined): string =>
        el?.parentElement?.className ?? '';

      expect(bar.className).toContain('items-start');
      expect(title.className).toContain('leading-[22px]');
      expect(lineOf(bar.querySelector('button[aria-label="Back"]'))).toContain(
        'h-[22px]',
      );
      const more = [...bar.querySelectorAll('button')].find(
        (button) => button.textContent === 'More actions',
      );
      expect(lineOf(more)).toContain('h-[22px]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a bar with no subline 52px tall and centred', () => {
    const page = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Tess"
        phoneBar={{ title: 'Dev Team' }}>
        <p>body</p>
      </SideSheet>,
    );
    const bar = page.querySelector('[data-slot="side-sheet-phone-bar"]')!;

    expect(bar.className).toContain('h-[52px]');
    expect(bar.className).toContain('items-center');
  });

  it('names a sheet whose title is a node by its label', () => {
    const el = render(
      <SideSheet
        open
        onClose={() => {}}
        title={<span>Planner</span>}
        label="Task: Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(
      el.querySelector('[data-slot="side-sheet"]')?.getAttribute('aria-label'),
    ).toBe('Task: Planner');
  });

  it('names a sheet whose title is text by that text, whatever the label says', () => {
    const el = render(
      <SideSheet open onClose={() => {}} title="Planner" label="Task: Other">
        <p>body</p>
      </SideSheet>,
    );
    expect(
      el.querySelector('[data-slot="side-sheet"]')?.getAttribute('aria-label'),
    ).toBe('Planner');
  });
  it('stops a phone page above the tab bar while the keyboard is down', () => {
    const el = render(
      <SideSheet
        open
        onClose={() => {}}
        title="Lead"
        phoneBar={{ title: 'Team' }}>
        <p>body</p>
      </SideSheet>,
    );
    const sheet = el.querySelector('[data-slot="side-sheet"]')!;

    expect(sheet.classList).toContain('max-sm:bottom-tab-bar');
    expect(sheet.classList).not.toContain('max-sm:inset-0');
    expect(sheet.classList).not.toContain(
      'max-sm:top-[var(--visible-viewport-top,0px)]',
    );
  });

  it('lets a phone page reach the bottom edge while the keyboard is up', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      const el = render(
        <>
          <textarea data-slot="composer" />
          <SideSheet
            open
            onClose={() => {}}
            title="Lead"
            phoneBar={{ title: 'Team' }}>
            <p>body</p>
          </SideSheet>
        </>,
      );
      act(() => {
        el.querySelector<HTMLTextAreaElement>(
          '[data-slot="composer"]',
        )!.focus();
      });
      const sheet = el.querySelector('[data-slot="side-sheet"]')!;

      expect(sheet.classList).toContain('max-sm:bottom-0');
      expect(sheet.classList).not.toContain('max-sm:bottom-tab-bar');
      expect(sheet.classList).toContain(
        'max-sm:top-[var(--visible-viewport-top,0px)]',
      );
      expect(sheet.classList).toContain(
        'max-sm:h-[var(--visible-viewport-height,100%)]',
      );
      expect(sheet.hasAttribute('data-visible-viewport')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('SideSheet — a lost daemon', () => {
  it('shows the connection line on a phone page, which covers the strip, and not beside a desktop page', () => {
    const sheet = (
      <SideSheet
        open
        onClose={() => {}}
        title="ATL-7"
        phoneBar={{ title: 'ATL-7' }}>
        <p>body</p>
      </SideSheet>
    );
    shareCoveredConnection({
      connection: {
        reason: 'connect ECONNREFUSED 127.0.0.1:47625',
        retrying: false,
        onRetry: vi.fn(),
      },
      wrap: false,
    });
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('max-width'),
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      const phone = render(sheet);
      expect(
        phone.querySelector(
          '[data-slot="side-sheet"] [data-slot="alert-strip"]',
        )?.textContent,
      ).toContain('Not connected to the local engine.');
    } finally {
      vi.unstubAllGlobals();
    }

    try {
      const desktop = render(sheet);
      expect(desktop.querySelector('[data-slot="alert-strip"]')).toBeNull();
    } finally {
      shareCoveredConnection(null);
    }
  });
});
