// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PAGE_BODY_SCROLL, PageHeader } from './page-header';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function mount(
  props: Omit<Parameters<typeof PageHeader>[0], 'column'>,
  column = 'mx-auto max-w-[880px] px-4 sm:px-6',
): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<PageHeader {...props} column={column} />);
  });
  return container;
}

function stubPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 639px)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('PageHeader', () => {
  it('draws its parents before the title, separated by a chevron', () => {
    const host = mount({ title: 'Memory', parents: ['Settings'] });
    expect(host.querySelector('h2')?.textContent).toBe('Memory');
    expect(host.textContent).toBe('Settings›Memory');
  });

  it('makes the first parent a press back, with a phone ‹ that goes back too', () => {
    const onBack = vi.fn();
    const host = mount({ title: 'Dev Team', parents: ['Teams'], onBack });
    const crumb = host.querySelector<HTMLButtonElement>(
      '[data-slot="page-header-parent"]',
    )!;
    expect(crumb.textContent).toBe('Teams');
    act(() => crumb.click());
    const phoneBack = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Teams"]',
    )!;
    expect(phoneBack.className).toContain('max-sm:inline-flex');
    act(() => phoneBack.click());
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('keeps a parent as plain text without onBack', () => {
    const host = mount({ title: 'Memory', parents: ['Settings'] });
    expect(host.querySelector('[data-slot="page-header-parent"]')).toBeNull();
    expect(host.querySelector('button')).toBeNull();
  });

  it('draws the count after the title and nothing while it is not read', () => {
    const counted = mount({ title: 'Teams', count: 3 });
    expect(counted.querySelector('h2')?.textContent).toBe('Teams');
    expect(counted.textContent).toBe('Teams3');
    act(() => root?.unmount());
    container?.remove();
    const pending = mount({ title: 'Teams', count: null });
    expect(pending.textContent).toBe('Teams');
  });

  it('puts a title tail after the title on a one-line row that drops the tail before it cuts the title', () => {
    const host = mount({
      title: 'Shop website (sample)',
      titleTail: <span data-testid="tail">Sample</span>,
    });
    const line = host.querySelector<HTMLElement>(
      '[data-slot="page-header-title-line"]',
    )!;
    expect(line.firstElementChild?.firstElementChild?.tagName).toBe('H2');
    expect(line.querySelector('[data-testid="tail"]')).not.toBeNull();
    expect(line.className.split(' ')).toEqual(
      expect.arrayContaining(['flex-wrap', 'overflow-hidden', 'h-[28px]']),
    );
  });

  it('draws no title line without a title tail', () => {
    const host = mount({ title: 'Teams' });
    expect(
      host.querySelector('[data-slot="page-header-title-line"]'),
    ).toBeNull();
  });

  it('draws the actions at the right of the row', () => {
    const host = mount({
      title: 'Teams',
      actions: <button type="button">New team</button>,
    });
    const actions = host.querySelector('button')!.parentElement!;
    expect(actions.className).toContain('ml-auto');
    expect(actions.className).toContain('items-center');
  });

  it("lays its row on the page's content column, inside a band that spans the page", () => {
    const host = mount(
      { title: 'Teams' },
      'mx-auto max-w-[880px] px-4 sm:px-6',
    );
    const band = host.querySelector('header')!;
    const row = band.firstElementChild as HTMLElement;
    expect(row.parentElement).toBe(band);
    expect(row.className.split(' ')).toEqual(
      expect.arrayContaining(['mx-auto', 'max-w-[880px]', 'px-4', 'sm:px-6']),
    );
    expect(band.className).not.toContain('max-w-');
  });

  it('draws the phone band as a 52px row with no hairline and a phone-sized title', () => {
    const host = mount({ title: 'Teams' });
    const band = host.querySelector('header')!;
    const title = host.querySelector('h2')!;

    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['max-sm:h-[52px]', 'max-sm:border-b-0']),
    );
    expect(title.className.split(' ')).toContain('max-sm:type-phone-title');
  });

  it('draws a detail page on a phone as a 54px bar with its hairline and a 15px title over its line', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 639px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const host = mount({
        title: 'Atlas',
        parents: ['Projects'],
        onBack: () => {},
        phoneSub: 'ATL',
        saveState: <span>Saved</span>,
      });
      const band = host.querySelector('header')!;
      const title = host.querySelector('h2')!;
      const bandClasses = band.className.split(' ');

      expect(bandClasses).toContain('h-[54px]');
      expect(bandClasses).not.toContain('max-sm:border-b-0');
      expect(title.className.split(' ')).toContain('text-[15px]');
      expect(title.className).not.toContain('type-phone-title');
      expect(title.parentElement!.nextElementSibling?.textContent).toBe(
        'ATLSaved',
      );
      expect(title.parentElement!.className.split(' ')).toContain('h-[22px]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('centres a phone bar’s ‹ and actions on the title line, the row starting at its top', () => {
    stubPhone();
    try {
      const host = mount({
        title: 'Atlas',
        parents: ['Projects'],
        onBack: () => {},
        phoneSub: 'ATL',
        actions: <button type="button">Change with chat</button>,
      });
      const row = host.querySelector('header')!
        .firstElementChild as HTMLElement;
      const back = host.querySelector<HTMLElement>(
        'button[aria-label="Back to Projects"]',
      )!;
      const action = [...host.querySelectorAll('button')].find(
        (button) => button.textContent === 'Change with chat',
      )!;
      const title = host.querySelector('h2')!;

      expect(row.className.split(' ')).toEqual(
        expect.arrayContaining(['items-start', 'pt-[10px]']),
      );
      expect(row.className.split(' ')).not.toContain('items-center');
      expect(back.parentElement!.dataset.slot).toBe('title-line');
      expect(back.parentElement!.className.split(' ')).toEqual(
        expect.arrayContaining(['h-[22px]', 'items-center']),
      );
      expect(action.parentElement!.dataset.slot).toBe('title-line');
      expect(action.parentElement!.className.split(' ')).toContain('ml-auto');
      expect(title.className.split(' ')).toContain('leading-[22px]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts the phone subline under the title’s text, not under a title lead beside it', () => {
    stubPhone();
    try {
      const host = mount({
        title: 'Atlas',
        titleLead: <span data-testid="lead" />,
        onBack: () => {},
        phoneSub: 'ATL',
      });
      const title = host.querySelector('h2')!;
      const sub = title.parentElement!.nextElementSibling as HTMLElement;

      expect(
        host
          .querySelector('[data-testid="lead"]')!
          .parentElement!.className.split(' '),
      ).toContain('col-start-1');
      expect(title.parentElement!.className.split(' ')).toContain(
        'col-start-2',
      );
      expect(sub.className.split(' ')).toContain('col-start-2');
      expect(sub.textContent).toBe('ATL');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reserves the same scrollbar gutter as the scroll pane under it', () => {
    const host = mount({ title: 'Teams' });
    const band = host.querySelector('header')!;
    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['overflow-hidden', '[scrollbar-gutter:stable]']),
    );
    expect(PAGE_BODY_SCROLL.split(' ')).toEqual(
      expect.arrayContaining(['overflow-y-auto', '[scrollbar-gutter:stable]']),
    );
  });
});
