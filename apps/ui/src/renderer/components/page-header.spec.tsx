// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { PageHeader } from './page-header';
import { SaveState } from './save-state';
import { PHONE_TOUCH_SUBLINE_CLASS } from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(
  props: Omit<Parameters<typeof PageHeader>[0], 'column'>,
  column = 'mx-auto max-w-[880px] px-4 sm:px-6',
): HTMLElement {
  ({ root, container } = openRoot());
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

  it('draws the phone band as a 52px row with no hairline and a phone-sized title', () => {
    const host = mount({ title: 'Teams' });
    const band = host.querySelector('header')!;
    const title = host.querySelector('h2')!;

    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['max-sm:h-[52px]', 'max-sm:border-b-0']),
    );
    expect(title.className.split(' ')).toContain('max-sm:type-phone-title');
  });

  it('draws a detail page on a phone as a 60px bar with its hairline and a 17px title over its line', () => {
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

      expect(bandClasses).toContain('h-[60px]');
      expect(bandClasses).not.toContain('max-sm:border-b-0');
      expect(title.className.split(' ')).toContain('text-[17px]');
      expect(title.className).not.toContain('type-phone-title');
      expect(title.parentElement!.nextElementSibling?.textContent).toBe(
        'ATLSaved',
      );
      expect(title.parentElement!.className.split(' ')).toContain('h-[22px]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws the whole of a long title on a phone that asks for it, and grows with it', () => {
    stubPhone();
    try {
      const host = mount({
        title: 'InternationalPaymentsReconciliationWorkspace',
        titleTail: 'Sample',
        phoneSub: '~/code/payments',
        phoneWraps: true,
        actions: <button type="button">More</button>,
      });
      const title = host.querySelector('h2')!;
      expect(title.classList).toContain('wrap-anywhere');
      expect(title.classList).not.toContain('truncate');
      const band = host.querySelector('header')!;
      expect(band.classList).toContain('min-h-[60px]');
      for (
        let box = title.parentElement!;
        box !== band.parentElement;
        box = box.parentElement!
      ) {
        expect(box.className).not.toMatch(/(^| )h-\[/);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a phone detail page’s Retry on its line, with nothing round it that clips the button', () => {
    stubPhone();
    try {
      const host = mount({
        title: 'Fork crew',
        parents: ['Teams'],
        onBack: () => {},
        phoneSub: '',
        saveState: <SaveState state="error" onRetry={() => {}} />,
      });
      const retry = [...host.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retry',
      )!;

      expect(retry.closest('.row-start-2')!.className.split(' ')).toEqual(
        expect.arrayContaining(PHONE_TOUCH_SUBLINE_CLASS.split(' ')),
      );
      for (
        let parent = retry.parentElement!;
        parent.tagName !== 'HEADER' && parent.tagName !== 'DIV';
        parent = parent.parentElement!
      ) {
        expect(parent.className).not.toMatch(
          /(^| )(truncate|overflow-hidden)( |$)/,
        );
      }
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
        expect.arrayContaining(['items-start', 'pt-[13px]']),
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
});
