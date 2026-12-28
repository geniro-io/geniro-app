// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { aCoveredStrip, aLowDiskAlert } from '../__fixtures__/covered-strip';
import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { shareCoveredStrip } from './alert-strip';
import { SideSheet, SideSheetHost } from './side-sheet';
import { pushEscapeLayer } from './ui/escape-layers';
import { VISIBLE_VIEWPORT_BOX } from './use-visible-viewport';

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

  it('starts the keyboard on Back when it opens as a phone page, and gives focus back when it closes', () => {
    stubPhoneViewport();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    function Harness({ open }: { open: boolean }): React.JSX.Element {
      return (
        <>
          <button type="button">Ada</button>
          <SideSheet
            open={open}
            onClose={() => {}}
            title="Ada"
            phoneBar={{ title: 'Board' }}>
            <p>body</p>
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
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Back');

    act(() => {
      root!.render(<Harness open={false} />);
    });
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus on what opened it beside a desktop page', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    onTestFinished(() => opener.remove());
    opener.focus();

    render(
      <SideSheet
        open
        onClose={() => {}}
        title="Ada"
        phoneBar={{ title: 'Board' }}>
        <p>body</p>
      </SideSheet>,
    );

    expect(document.activeElement).toBe(opener);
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

  it('keeps the tab bar’s room on a phone page at the tap on a field, giving it up only as the window shrinks', () => {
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
      for (const each of VISIBLE_VIEWPORT_BOX.split(' ')) {
        expect(sheet.classList).toContain(each);
      }
      expect(
        (sheet as HTMLElement).style.getPropertyValue('--keyboard-taken'),
      ).toBe('0px');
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
    shareCoveredStrip(
      aCoveredStrip({
        connection: {
          reason: 'connect ECONNREFUSED 127.0.0.1:47625',
          retrying: false,
          onRetry: vi.fn(),
        },
        alerts: [aLowDiskAlert()],
      }),
    );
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

      act(() => {
        shareCoveredStrip(aCoveredStrip({ alerts: [aLowDiskAlert()] }));
      });
      expect(
        phone.querySelector(
          '[data-slot="side-sheet"] [data-slot="alert-strip"]',
        )?.textContent,
      ).toContain('Only 1.5 GB free on the disk');
    } finally {
      vi.unstubAllGlobals();
    }

    try {
      const desktop = render(sheet);
      expect(desktop.querySelector('[data-slot="alert-strip"]')).toBeNull();
    } finally {
      shareCoveredStrip(null);
    }
  });
});

describe('SideSheetHost', () => {
  function Hosted({
    id,
    onClose,
  }: {
    id: string;
    onClose: () => void;
  }): React.JSX.Element {
    return (
      <SideSheetHost>
        <SideSheet key={id} open onClose={onClose} scrim title={id}>
          <p>{id}’s settings</p>
        </SideSheet>
      </SideSheetHost>
    );
  }

  it('keeps one outer element when the content inside is replaced, and closes what is inside by its scrim', () => {
    const closed: string[] = [];
    const host = render(<Hosted id="Ada" onClose={() => closed.push('Ada')} />);
    const frame = host.querySelector('aside')!;

    act(() => {
      root!.render(<Hosted id="Linus" onClose={() => closed.push('Linus')} />);
    });

    expect(host.querySelectorAll('aside')).toHaveLength(1);
    expect(host.querySelector('aside')).toBe(frame);
    expect(frame.textContent).toContain('Linus’s settings');
    expect(frame.textContent).not.toContain('Ada’s settings');
    act(() => {
      host
        .querySelector<HTMLElement>('[data-slot="side-sheet-scrim"]')!
        .click();
    });
    expect(closed).toEqual(['Linus']);
  });
});
